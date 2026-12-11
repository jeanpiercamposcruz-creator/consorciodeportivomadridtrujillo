-- La interfaz ya limita a una sede el personal sin permiso multisede.
-- Repetir la regla en PostgreSQL para RPC/REST y altas concurrentes.
CREATE OR REPLACE FUNCTION public.fn_validar_sedes_asignadas_personal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_permite_varias boolean;
BEGIN
  IF TG_OP = 'INSERT'
     AND EXISTS (
       SELECT 1
         FROM public.personal_sedes ps
        WHERE ps.id = NEW.id
          AND ps.personal_id IS NOT DISTINCT FROM NEW.personal_id
          AND ps.sede_id IS NOT DISTINCT FROM NEW.sede_id
     ) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.personal_id IS NOT DISTINCT FROM OLD.personal_id
     AND NEW.sede_id IS NOT DISTINCT FROM OLD.sede_id THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.personal_id, 0));

  SELECT coalesce(p.permite_varias_sedes, false)
    INTO v_permite_varias
    FROM public.personal p
   WHERE p.id = NEW.personal_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503',
      MESSAGE = 'El personal seleccionado no existe.';
  END IF;

  IF NOT v_permite_varias AND EXISTS (
    SELECT 1
      FROM public.personal_sedes ps
     WHERE ps.personal_id = NEW.personal_id
       AND ps.sede_id <> NEW.sede_id
       AND ps.id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Esta persona no permite dictar en varias sedes.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_sedes_asignadas_personal ON public.personal_sedes;
CREATE TRIGGER trg_validar_sedes_asignadas_personal
BEFORE INSERT OR UPDATE OF personal_id, sede_id ON public.personal_sedes
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_sedes_asignadas_personal();

REVOKE ALL ON FUNCTION public.fn_validar_sedes_asignadas_personal() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.fn_validar_sedes_asignadas_personal() IS
  'Impide asignar más de una sede al personal sin permiso multisede; serializa cambios por persona.';
