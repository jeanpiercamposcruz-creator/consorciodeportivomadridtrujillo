-- Los administradores editan snapshots completos de personal. Un token por fila
-- evita que una sesión antigua sobrescriba cambios ya confirmados por otra.
ALTER TABLE public.personal
  ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 1;

ALTER TABLE public.personal
  ADD CONSTRAINT personal_version_positiva_check CHECK (version > 0) NOT VALID;

ALTER TABLE public.personal
  VALIDATE CONSTRAINT personal_version_positiva_check;

CREATE OR REPLACE FUNCTION public.fn_controlar_version_personal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := coalesce(NEW.version, 1);
    RETURN NEW;
  END IF;

  IF NEW.version IS DISTINCT FROM OLD.version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PT409',
      MESSAGE = 'El registro de personal cambió en otra sesión. Recarga los datos antes de guardar.';
  END IF;

  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_controlar_version_personal ON public.personal;
CREATE TRIGGER trg_controlar_version_personal
BEFORE INSERT OR UPDATE ON public.personal
FOR EACH ROW EXECUTE FUNCTION public.fn_controlar_version_personal();

REVOKE ALL ON FUNCTION public.fn_controlar_version_personal() FROM PUBLIC, anon, authenticated;
COMMENT ON COLUMN public.personal.version IS
  'Versión optimista del snapshot ERP; una edición basada en una versión antigua se rechaza con PT409.';
