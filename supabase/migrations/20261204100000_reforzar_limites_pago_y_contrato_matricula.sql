-- Evita que un cliente ADM pueda desincronizar matrícula, cuotas y Caja
-- escribiendo directamente en cualquiera de las tres tablas.
CREATE OR REPLACE FUNCTION public.fn_validar_integridad_financiera_matricula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_alumno_id text;
  v_pagado numeric(12,2);
  v_matricula numeric(12,2);
  v_mensualidad numeric(12,2);
  v_meses integer;
  v_cantidad integer;
  v_caja_neta numeric(12,2);
  v_pagado_cuotas numeric(12,2);
  v_abonado_esperado numeric(12,2);
  v_saldo_esperado numeric(12,2);
  v_cuota record;
  v_estado_esperado text;
BEGIN
  IF TG_TABLE_NAME = 'alumnos' THEN
    IF TG_OP = 'UPDATE'
       AND OLD.monto_pagado IS NOT DISTINCT FROM NEW.monto_pagado
       AND OLD.costo_matricula IS NOT DISTINCT FROM NEW.costo_matricula
       AND OLD.costo_mensualidad IS NOT DISTINCT FROM NEW.costo_mensualidad
       AND OLD.meses IS NOT DISTINCT FROM NEW.meses THEN
      RETURN NULL;
    END IF;
    v_alumno_id := NEW.id;
  ELSIF TG_TABLE_NAME = 'cronograma_cuotas' THEN
    v_alumno_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.alumno_id ELSE NEW.alumno_id END;
  ELSIF TG_TABLE_NAME = 'caja_movimientos' THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.concepto NOT IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula') THEN
        RETURN NULL;
      END IF;
      v_alumno_id := OLD.detalle;
    ELSE
      IF NEW.concepto NOT IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')
         AND (TG_OP <> 'UPDATE' OR OLD.concepto NOT IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')) THEN
        RETURN NULL;
      END IF;
      v_alumno_id := NEW.detalle;
    END IF;
  ELSE
    RETURN NULL;
  END IF;

  SELECT COALESCE(a.monto_pagado, 0)::numeric(12,2),
         COALESCE(a.costo_matricula, 0)::numeric(12,2),
         COALESCE(a.costo_mensualidad, 0)::numeric(12,2),
         COALESCE(a.meses, 0)::integer
    INTO v_pagado, v_matricula, v_mensualidad, v_meses
    FROM public.alumnos a
   WHERE a.id = v_alumno_id
   FOR UPDATE;

  -- Durante la eliminación controlada de un fixture, el alumno puede haberse
  -- eliminado en la misma transacción; no hay un agregado que conciliar.
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_pagado < -0.009
     OR v_pagado > ROUND(v_matricula + (v_mensualidad * v_meses), 2) + 0.009 THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'El monto pagado no puede ser negativo ni superar el total contratado de matrícula y mensualidades.';
  END IF;

  -- La UI impide cambiar las condiciones del contrato mientras haya saldo
  -- efectivamente pagado. Reforzarlo aquí evita que un cliente REST lo omita.
  -- Si todos los pagos fueron revertidos y las cuotas quedaron en cero, el
  -- contrato puede modificarse conservando el historial de Caja.
  IF TG_TABLE_NAME = 'alumnos' AND TG_OP = 'UPDATE' THEN
    IF (
         OLD.costo_matricula IS DISTINCT FROM NEW.costo_matricula
         OR OLD.costo_mensualidad IS DISTINCT FROM NEW.costo_mensualidad
         OR OLD.meses IS DISTINCT FROM NEW.meses
       )
       AND (
         v_pagado > 0.009
         OR EXISTS (
           SELECT 1 FROM public.cronograma_cuotas q
            WHERE q.alumno_id = v_alumno_id
              AND q.monto_abonado > 0.009
         )
         OR EXISTS (
           SELECT 1
             FROM public.caja_movimientos c
            WHERE c.detalle = v_alumno_id
              AND c.concepto IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')
            GROUP BY c.detalle
           HAVING ROUND(SUM(CASE WHEN c.tipo = 'I' THEN c.monto WHEN c.tipo = 'E' THEN -c.monto ELSE 0 END), 2) > 0.009
         )
       ) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'No se puede modificar el contrato mientras existan pagos netos registrados; primero revierte todos los pagos.';
    END IF;
  END IF;

  SELECT count(*)::integer
    INTO v_cantidad
    FROM public.cronograma_cuotas q
   WHERE q.alumno_id = v_alumno_id
     AND q.estado <> 'Anulada';

  IF v_cantidad <> v_meses THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'El cronograma de cuotas no coincide con los meses contratados.';
  END IF;

  v_pagado_cuotas := LEAST(
    GREATEST(0, ROUND(v_pagado - v_matricula, 2)),
    ROUND(v_mensualidad * v_meses, 2)
  );

  FOR v_cuota IN
    SELECT q.numero_cuota, q.monto, q.monto_abonado, q.saldo_pendiente, q.estado
      FROM public.cronograma_cuotas q
     WHERE q.alumno_id = v_alumno_id
       AND q.estado <> 'Anulada'
     ORDER BY q.numero_cuota
  LOOP
    IF v_cuota.numero_cuota < 1 OR v_cuota.numero_cuota > v_meses
       OR ROUND(v_cuota.monto, 2) <> ROUND(v_mensualidad, 2) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'El cronograma contiene una cuota fuera del contrato de matrícula.';
    END IF;

    v_abonado_esperado := LEAST(
      v_mensualidad,
      GREATEST(0, ROUND(v_pagado_cuotas - (v_mensualidad * (v_cuota.numero_cuota - 1)), 2))
    );
    v_saldo_esperado := ROUND(v_mensualidad - v_abonado_esperado, 2);
    v_estado_esperado := CASE
      WHEN v_saldo_esperado <= 0.009 THEN 'Pagada'
      WHEN v_abonado_esperado > 0.009 THEN 'Parcial'
      ELSE 'Pendiente'
    END;

    IF ROUND(v_cuota.monto_abonado, 2) <> v_abonado_esperado
       OR ROUND(v_cuota.saldo_pendiente, 2) <> v_saldo_esperado
       OR v_cuota.estado <> v_estado_esperado THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Los abonos y saldos de las cuotas no coinciden con el pago acumulado de matrícula.';
    END IF;
  END LOOP;

  SELECT COALESCE(SUM(
           CASE
             WHEN c.tipo = 'I' THEN c.monto
             WHEN c.tipo = 'E' THEN -c.monto
             ELSE 0
           END
         ), 0)::numeric(12,2)
    INTO v_caja_neta
    FROM public.caja_movimientos c
   WHERE c.detalle = v_alumno_id
     AND c.concepto IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula');

  IF ROUND(v_caja_neta, 2) <> ROUND(v_pagado, 2) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'El saldo neto de Caja no coincide con el monto pagado de la matrícula.';
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_integridad_financiera_alumno ON public.alumnos;
CREATE CONSTRAINT TRIGGER trg_validar_integridad_financiera_alumno
AFTER INSERT OR UPDATE OF monto_pagado, costo_matricula, costo_mensualidad, meses
ON public.alumnos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_integridad_financiera_matricula();

DROP TRIGGER IF EXISTS trg_validar_integridad_financiera_cuota ON public.cronograma_cuotas;
CREATE CONSTRAINT TRIGGER trg_validar_integridad_financiera_cuota
AFTER INSERT OR UPDATE OR DELETE
ON public.cronograma_cuotas
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_integridad_financiera_matricula();

DROP TRIGGER IF EXISTS trg_validar_integridad_financiera_caja ON public.caja_movimientos;
CREATE CONSTRAINT TRIGGER trg_validar_integridad_financiera_caja
AFTER INSERT OR UPDATE OR DELETE
ON public.caja_movimientos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_integridad_financiera_matricula();
