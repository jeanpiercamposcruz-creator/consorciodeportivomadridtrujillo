-- Los ingresos y reversiones de matrícula son movimientos contables append-only.
-- Las correcciones deben registrarse como un nuevo movimiento (reversión/ajuste),
-- nunca reasignando o alterando el importe/tipo del movimiento histórico.
CREATE OR REPLACE FUNCTION public.fn_proteger_movimiento_financiero_matricula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF (
       OLD.concepto IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')
       OR NEW.concepto IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')
     )
     AND (
       OLD.id IS DISTINCT FROM NEW.id
       OR OLD.fecha IS DISTINCT FROM NEW.fecha
       OR OLD.sede_id IS DISTINCT FROM NEW.sede_id
       OR OLD.detalle IS DISTINCT FROM NEW.detalle
       OR OLD.concepto IS DISTINCT FROM NEW.concepto
       OR OLD.tipo IS DISTINCT FROM NEW.tipo
       OR OLD.monto IS DISTINCT FROM NEW.monto
       OR OLD.origen IS DISTINCT FROM NEW.origen
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Los movimientos financieros de matrícula son inmutables; registra una reversión o un nuevo ajuste para corregirlos.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_proteger_movimiento_financiero_matricula ON public.caja_movimientos;
CREATE TRIGGER trg_proteger_movimiento_financiero_matricula
BEFORE UPDATE OF id, fecha, sede_id, detalle, concepto, tipo, monto, origen
ON public.caja_movimientos
FOR EACH ROW
EXECUTE FUNCTION public.fn_proteger_movimiento_financiero_matricula();
