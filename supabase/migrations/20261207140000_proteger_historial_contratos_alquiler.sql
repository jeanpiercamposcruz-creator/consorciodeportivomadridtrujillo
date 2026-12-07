-- Los contratos ya terminados son evidencia histórica: no se editan ni eliminan.
-- Los UPSERT sin cambios siguen permitidos para no romper la persistencia por lotes.
CREATE OR REPLACE FUNCTION public.fn_proteger_historial_contrato_alquiler()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF OLD.fecha_fin < current_date THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Los contratos de alquiler históricos no se pueden modificar ni eliminar.';
    END IF;
    IF OLD IS DISTINCT FROM NEW THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Los contratos de alquiler históricos no se pueden modificar ni eliminar.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_proteger_historial_contrato_alquiler ON public.contratos_alquiler;
CREATE TRIGGER trg_proteger_historial_contrato_alquiler
BEFORE UPDATE OR DELETE ON public.contratos_alquiler
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_historial_contrato_alquiler();

COMMENT ON FUNCTION public.fn_proteger_historial_contrato_alquiler() IS
  'Impide reescribir o borrar contratos de alquiler cuya fecha de fin ya pasó.';

-- `vigente` habilita un contrato, mientras las fechas determinan cuándo aplica.
-- Se admiten contratos vigentes programados en rangos futuros no solapados.
CREATE OR REPLACE FUNCTION public.fn_unico_contrato_vigente_por_sede()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

DROP INDEX IF EXISTS public.contratos_alquiler_unico_vigente_por_sede_uidx;

COMMENT ON FUNCTION public.fn_unico_contrato_vigente_por_sede() IS
  'La vigencia contractual es efectiva solo dentro de las fechas del contrato; el trigger de solapamiento impide rangos concurrentes.';
