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
  IF NEW.tipo NOT IN ('I','E') THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='El tipo de movimiento de Caja debe ser ingreso o egreso.';
  END IF;
  IF NEW.concepto IN ('Matrícula / mensualidad','Indumentaria','Pago de campo')
     AND NEW.tipo IS DISTINCT FROM 'I' THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='Este concepto solo puede registrarse como ingreso.';
  END IF;
  IF NEW.concepto IN ('Pago de alquiler','Planilla de entrenadores','Compras',
      'Reversión de pago de matrícula','Reversión de pago de campo','Reversión de indumentaria')
     AND NEW.tipo IS DISTINCT FROM 'E' THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='Este concepto solo puede registrarse como egreso.';
  END IF;
  IF NEW.concepto NOT IN ('Matrícula / mensualidad','Indumentaria','Pago de campo',
      'Pago de alquiler','Planilla de entrenadores','Compras','Otros',
      'Reversión de pago de matrícula','Reversión de pago de campo','Reversión de indumentaria') THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='El concepto de Caja no está permitido.';
  END IF;
  RETURN NEW;
END;
$function$;