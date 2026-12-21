-- El vínculo entre asistencia y Caja también debe validarse al insertar y
-- cuando cambia la fecha/alumno. Se permite conservar sin cambios los registros
-- históricos sin id de movimiento (p. ej. cobros anteriores al vínculo explícito).
CREATE OR REPLACE FUNCTION public.fn_validar_vinculo_pago_campo_asistencia()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_old_id text;
  v_new_id text;
  v_original_monto numeric;
  v_total_revertido numeric;
  v_base text;
  v_legacy_id text;
  v_fee numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_old_id := OLD.pago_campo_movimiento_id;
    IF v_old_id IS NOT NULL THEN
      SELECT c.monto INTO v_original_monto
        FROM public.caja_movimientos c
       WHERE c.id = v_old_id AND c.tipo = 'I' AND c.concepto = 'Pago de campo';

      SELECT COALESCE(SUM(r.monto), 0) INTO v_total_revertido
        FROM public.caja_movimientos r
       WHERE r.origen = 'reversion-campo:' || v_old_id AND r.tipo = 'E';

      IF v_original_monto IS NULL OR v_total_revertido + 0.009 < v_original_monto THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
          MESSAGE = 'No se puede eliminar una asistencia con un pago de campo que no se haya revertido por completo.';
      END IF;
    ELSE
      v_base := 'campo|' || OLD.fecha::text || '|' || OLD.alumno_id || '|' || OLD.horario_id;
      SELECT c.id INTO v_legacy_id
        FROM public.caja_movimientos c
       WHERE c.tipo = 'I' AND c.concepto = 'Pago de campo'
         AND c.detalle = OLD.alumno_id AND c.fecha = OLD.fecha
         AND (c.origen = v_base OR c.origen LIKE v_base || '|%')
         AND NOT EXISTS (
           SELECT 1 FROM public.caja_movimientos r
            WHERE r.origen = 'reversion-campo:' || c.id AND r.tipo = 'E'
           HAVING COALESCE(SUM(r.monto), 0) + 0.009 >= c.monto
         )
       LIMIT 1;

      IF v_legacy_id IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
          MESSAGE = 'No se puede eliminar una asistencia con un ingreso de campo histórico sin revertir.';
      END IF;
    END IF;
    RETURN NULL;
  END IF;

  -- Un UPSERT que no cambia el vínculo ni sus claves conserva filas históricas.
  IF TG_OP = 'UPDATE'
     AND NEW.pago_campo IS NOT DISTINCT FROM OLD.pago_campo
     AND NEW.pago_campo_movimiento_id IS NOT DISTINCT FROM OLD.pago_campo_movimiento_id
     AND NEW.fecha IS NOT DISTINCT FROM OLD.fecha
     AND NEW.alumno_id IS NOT DISTINCT FROM OLD.alumno_id THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old_id := OLD.pago_campo_movimiento_id;
  ELSE
    v_old_id := NULL;
  END IF;
  v_new_id := NEW.pago_campo_movimiento_id;

  IF v_old_id IS NOT NULL AND v_old_id IS DISTINCT FROM v_new_id THEN
    SELECT c.monto INTO v_original_monto
      FROM public.caja_movimientos c
     WHERE c.id = v_old_id AND c.tipo = 'I' AND c.concepto = 'Pago de campo';

    SELECT COALESCE(SUM(r.monto), 0) INTO v_total_revertido
      FROM public.caja_movimientos r
     WHERE r.origen = 'reversion-campo:' || v_old_id AND r.tipo = 'E';

    IF v_original_monto IS NULL OR v_total_revertido + 0.009 < v_original_monto THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Primero debes revertir por completo el ingreso de campo antes de cambiar su vínculo.';
    END IF;
  END IF;

  IF NEW.pago_campo IS TRUE AND v_new_id IS NULL THEN
    SELECT COALESCE((SELECT nullif(a.valor #>> '{}', '')::numeric FROM public.ajustes a WHERE a.id = 'fee'), 5)
      INTO v_fee;
    IF COALESCE(v_fee, 5) > 0 THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'La asistencia marcada como pagada debe estar vinculada a su ingreso de Caja.';
    END IF;
  END IF;

  IF v_new_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.caja_movimientos c
     WHERE c.id = v_new_id AND c.tipo = 'I' AND c.concepto = 'Pago de campo'
       AND c.detalle = NEW.alumno_id AND c.fecha = NEW.fecha
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El vínculo de pago de campo no corresponde a un ingreso válido de esta asistencia.';
  END IF;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_validar_vinculo_pago_campo_asistencia()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_vinculo_pago_campo_asistencia ON public.asistencias;
CREATE CONSTRAINT TRIGGER trg_validar_vinculo_pago_campo_asistencia
AFTER INSERT OR DELETE OR UPDATE OF pago_campo_movimiento_id, fecha, alumno_id, pago_campo
ON public.asistencias
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_vinculo_pago_campo_asistencia();
