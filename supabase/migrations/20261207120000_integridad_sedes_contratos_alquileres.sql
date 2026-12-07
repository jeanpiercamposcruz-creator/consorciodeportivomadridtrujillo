-- Los códigos cortos son la clave visible que usa el formulario para construir
-- el identificador SED-XXX. La unicidad vive en PostgreSQL para cubrir RPC y
-- altas simultáneas, normalizando espacios y mayúsculas.
CREATE UNIQUE INDEX IF NOT EXISTS sedes_codigo_corto_normalizado_uidx
  ON public.sedes (upper(btrim(codigo_corto)))
  WHERE codigo_corto IS NOT NULL AND btrim(codigo_corto) <> '';

CREATE OR REPLACE FUNCTION public.fn_validar_codigo_corto_sede()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_codigo_existente text;
  v_es_nueva boolean := true;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- El ERP usa UPSERT. Al actualizar una sede legacy, PostgreSQL ejecuta
    -- primero el trigger BEFORE INSERT; conserva códigos históricos vacíos o
    -- con formato antiguo si no se está cambiando su valor.
    SELECT s.codigo_corto INTO v_codigo_existente
      FROM public.sedes s
     WHERE s.id = NEW.id;
    v_es_nueva := NOT FOUND;
  END IF;

  IF (TG_OP = 'INSERT' AND (v_es_nueva OR NEW.codigo_corto IS DISTINCT FROM v_codigo_existente))
     OR (TG_OP = 'UPDATE' AND NEW.codigo_corto IS DISTINCT FROM OLD.codigo_corto) THEN
    IF NEW.codigo_corto IS NULL OR NEW.codigo_corto !~ '^[A-Z]{3}$' THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'sedes_codigo_corto_formato_check',
        MESSAGE = 'El código corto de la sede debe contener exactamente tres letras mayúsculas.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_codigo_corto_sede ON public.sedes;
CREATE TRIGGER trg_validar_codigo_corto_sede
BEFORE INSERT OR UPDATE OF codigo_corto
ON public.sedes
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_codigo_corto_sede();

REVOKE ALL ON FUNCTION public.fn_validar_codigo_corto_sede() FROM PUBLIC, anon, authenticated;
