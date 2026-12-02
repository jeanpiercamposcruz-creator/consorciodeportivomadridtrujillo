-- Las matrículas nuevas y los cambios de contrato deben persistir su cronograma
-- en la misma transacción. Los registros legacy sin cuotas se preservan si no
-- se modifican los importes/plazo contractuales.
CREATE OR REPLACE FUNCTION public.fn_validar_cronograma_matricula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_meses integer := COALESCE(NEW.meses, 0);
  v_cantidad integer;
  v_total numeric(12,2);
  v_incorrectas integer;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.meses IS NOT DISTINCT FROM OLD.meses
     AND NEW.costo_mensualidad IS NOT DISTINCT FROM OLD.costo_mensualidad THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::integer,
         COALESCE(sum(c.monto), 0)::numeric(12,2),
         count(*) FILTER (
           WHERE c.numero_cuota < 1
              OR c.numero_cuota > v_meses
              OR round(c.monto, 2) <> round(COALESCE(NEW.costo_mensualidad, 0), 2)
         )::integer
    INTO v_cantidad, v_total, v_incorrectas
    FROM public.cronograma_cuotas c
   WHERE c.alumno_id = NEW.id
     AND c.estado <> 'Anulada';

  IF v_cantidad <> v_meses
     OR v_incorrectas > 0
     OR round(v_total, 2) <> round(COALESCE(NEW.costo_mensualidad, 0) * v_meses, 2) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'La matrícula requiere un cronograma completo y coherente con su mensualidad y número de meses.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_cronograma_matricula ON public.alumnos;
CREATE CONSTRAINT TRIGGER trg_validar_cronograma_matricula
AFTER INSERT OR UPDATE ON public.alumnos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_cronograma_matricula();

REVOKE ALL ON FUNCTION public.fn_validar_cronograma_matricula() FROM PUBLIC, anon, authenticated;
