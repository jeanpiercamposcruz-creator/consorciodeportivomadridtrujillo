-- Impide solapes en todo el historial nuevo o editado, sin revalidar contratos
-- legacy cuyos campos de vigencia permanecen intactos durante UPSERT del ERP.
CREATE OR REPLACE FUNCTION public.fn_validar_solapamiento_contrato_alquiler()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sede text;
  v_inicio date;
  v_fin date;
  v_monto numeric;
  v_vigente boolean;
  v_existente boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT c.sede_id, c.fecha_inicio, c.fecha_fin, c.monto_mensual, c.vigente
      INTO v_sede, v_inicio, v_fin, v_monto, v_vigente
      FROM public.contratos_alquiler c
     WHERE c.id = NEW.id;
    v_existente := FOUND;
  ELSE
    v_sede := OLD.sede_id;
    v_inicio := OLD.fecha_inicio;
    v_fin := OLD.fecha_fin;
    v_monto := OLD.monto_mensual;
    v_vigente := OLD.vigente;
    v_existente := true;
  END IF;

  -- Un UPSERT completo sobre una fila histórica no debe convertirla en una
  -- validación retroactiva si los campos contractuales no cambiaron.
  IF v_existente
     AND v_sede IS NOT DISTINCT FROM NEW.sede_id
     AND v_inicio IS NOT DISTINCT FROM NEW.fecha_inicio
     AND v_fin IS NOT DISTINCT FROM NEW.fecha_fin
     AND v_monto IS NOT DISTINCT FROM NEW.monto_mensual
     AND v_vigente IS NOT DISTINCT FROM NEW.vigente THEN
    RETURN NEW;
  END IF;

  -- La activación de un contrato nuevo puede finalizar el anterior; ese
  -- cambio de estado no modifica las fechas ni reescribe el historial.
  IF TG_OP = 'UPDATE'
     AND v_sede IS NOT DISTINCT FROM NEW.sede_id
     AND v_inicio IS NOT DISTINCT FROM NEW.fecha_inicio
     AND v_fin IS NOT DISTINCT FROM NEW.fecha_fin
     AND v_monto IS NOT DISTINCT FROM NEW.monto_mensual
     AND v_vigente IS TRUE AND NEW.vigente IS FALSE THEN
    RETURN NEW;
  END IF;

  -- Dejar que los CHECK existentes informen rangos nulos, iguales o invertidos.
  IF NEW.fecha_inicio IS NULL
     OR NEW.fecha_fin IS NULL
     OR NEW.fecha_fin <= NEW.fecha_inicio THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('contrato-alquiler:' || NEW.sede_id, 0)
  );

  IF EXISTS (
    SELECT 1
      FROM public.contratos_alquiler c
     WHERE c.sede_id = NEW.sede_id
       AND c.id <> NEW.id
       AND daterange(c.fecha_inicio, c.fecha_fin, '[]')
           && daterange(NEW.fecha_inicio, NEW.fecha_fin, '[]')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23P01',
      MESSAGE = 'Ya existe otro contrato de alquiler que se cruza con esas fechas para esta sede.';
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.fn_validar_solapamiento_contrato_alquiler() IS
  'Evita solapes de fechas contractuales también en el historial; preserva UPSERTs legacy sin cambios contractuales.';
