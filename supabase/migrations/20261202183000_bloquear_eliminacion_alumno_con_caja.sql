-- Evita dejar movimientos de matrícula huérfanos al borrar un alumno
-- mediante una escritura directa fuera de la limpieza transaccional del ERP.
CREATE OR REPLACE FUNCTION public.fn_bloquear_eliminacion_alumno_con_caja()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.caja_movimientos c
     WHERE c.detalle = OLD.id
       AND c.concepto IN ('Matrícula / mensualidad', 'Reversión de pago de matrícula')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'No se puede eliminar un alumno que conserva movimientos de matrícula en Caja. Usa la limpieza transaccional auditada y conserva la trazabilidad financiera.';
  END IF;
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS trg_bloquear_eliminacion_alumno_con_caja ON public.alumnos;
CREATE TRIGGER trg_bloquear_eliminacion_alumno_con_caja
BEFORE DELETE ON public.alumnos
FOR EACH ROW
EXECUTE FUNCTION public.fn_bloquear_eliminacion_alumno_con_caja();
