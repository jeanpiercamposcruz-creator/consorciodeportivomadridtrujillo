-- Evita que un movimiento nuevo se registre como ingreso/egreso con un
-- concepto incompatible. Las filas históricas sin cambios se preservan.
CREATE OR REPLACE FUNCTION public.fn_validar_tipo_concepto_caja()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.tipo IS NOT DISTINCT FROM OLD.tipo
     AND NEW.concepto IS NOT DISTINCT FROM OLD.concepto THEN
    RETURN NEW;
  END IF;

  IF NEW.tipo NOT IN ('I', 'E') THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El tipo de movimiento de Caja debe ser ingreso o egreso.';
  END IF;

  IF NEW.concepto IN (
    'Matrícula / mensualidad',
    'Indumentaria',
    'Pago de campo'
  ) AND NEW.tipo IS DISTINCT FROM 'I' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Este concepto solo puede registrarse como ingreso.';
  END IF;

  IF NEW.concepto IN (
    'Pago de alquiler',
    'Planilla de entrenadores',
    'Compras',
    'Reversión de pago de matrícula',
    'Reversión de pago de campo',
    'Reversión de indumentaria'
  ) AND NEW.tipo IS DISTINCT FROM 'E' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Este concepto solo puede registrarse como egreso.';
  END IF;

  IF NEW.concepto NOT IN (
    'Matrícula / mensualidad',
    'Indumentaria',
    'Pago de campo',
    'Pago de alquiler',
    'Planilla de entrenadores',
    'Compras',
    'Otros',
    'Reversión de pago de matrícula',
    'Reversión de pago de campo',
    'Reversión de indumentaria'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El concepto de Caja no está permitido.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_validar_tipo_concepto_caja()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_tipo_concepto_caja ON public.caja_movimientos;
CREATE TRIGGER trg_validar_tipo_concepto_caja
BEFORE INSERT OR UPDATE OF tipo, concepto
ON public.caja_movimientos
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_tipo_concepto_caja();
