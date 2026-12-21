-- Solo ADM puede asignarse como rol de autenticación.
-- Los perfiles históricos REC/ENT, si existen en otro entorno, se conservan
-- sin permitir que se creen nuevos ni que se reasignen a otro rol no admin.

CREATE OR REPLACE FUNCTION private.validar_rol_perfil_admin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.rol IS DISTINCT FROM 'ADM' THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'perfiles_solo_admin',
        MESSAGE = 'Solo se permite crear perfiles con rol ADM.';
    END IF;
  ELSIF NEW.rol IS DISTINCT FROM OLD.rol
        AND NEW.rol IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      CONSTRAINT = 'perfiles_solo_admin',
      MESSAGE = 'Solo se permite asignar el rol ADM.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.validar_rol_perfil_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_perfiles_solo_admin ON public.perfiles;
CREATE TRIGGER trg_perfiles_solo_admin
BEFORE INSERT OR UPDATE OF rol ON public.perfiles
FOR EACH ROW
EXECUTE FUNCTION private.validar_rol_perfil_admin();

COMMENT ON FUNCTION private.validar_rol_perfil_admin() IS
  'Impide crear o asignar roles de autenticación distintos de ADM; conserva perfiles históricos sin cambios de rol.';
