-- El versionado optimista requiere que cada actualización envíe el token
-- siguiente. Si REST omite `version`, NEW conserva el valor anterior y falla.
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

  IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'PT409',
      MESSAGE = 'El registro de personal cambió en otra sesión. Recarga los datos antes de guardar.';
  END IF;

  RETURN NEW;
END;
$function$;

-- La asignación de sedes y la revocación comparten el mismo advisory lock.
-- Así no puede entrar una sede nueva mientras se valida el permiso.
CREATE OR REPLACE FUNCTION public.fn_validar_revocacion_multisede_personal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF OLD.permite_varias_sedes IS DISTINCT FROM false
     AND NEW.permite_varias_sedes IS FALSE THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id, 0));

    IF (SELECT count(*) FROM public.personal_sedes ps WHERE ps.personal_id = NEW.id) > 1 THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Retira las sedes adicionales antes de revocar el permiso multisede.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_revocacion_multisede_personal ON public.personal;
CREATE TRIGGER trg_validar_revocacion_multisede_personal
BEFORE UPDATE OF permite_varias_sedes ON public.personal
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_revocacion_multisede_personal();

REVOKE ALL ON FUNCTION public.fn_validar_revocacion_multisede_personal() FROM PUBLIC, anon, authenticated;

-- Los triggers diferidos vuelven a comprobar el estado final de la transacción.
-- Esto cubre carreras donde un trigger inmediato empezó antes de que el cambio
-- concurrente de permiso/asignación confirmara su fila.
CREATE OR REPLACE FUNCTION public.fn_comprobar_consistencia_multisede_personal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_personal_id text;
BEGIN
  IF TG_TABLE_NAME = 'personal'
     AND OLD.permite_varias_sedes IS NOT DISTINCT FROM NEW.permite_varias_sedes THEN
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'personal' THEN
    v_personal_id := NEW.id;
  ELSE
    v_personal_id := NEW.personal_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.personal p
     WHERE p.id = v_personal_id
       AND coalesce(p.permite_varias_sedes, false) = false
  ) AND (SELECT count(*) FROM public.personal_sedes ps WHERE ps.personal_id = v_personal_id) > 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Retira las sedes adicionales antes de revocar el permiso multisede.';
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_personal_multisede_consistente ON public.personal;
CREATE CONSTRAINT TRIGGER trg_personal_multisede_consistente
AFTER UPDATE ON public.personal
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_comprobar_consistencia_multisede_personal();

DROP TRIGGER IF EXISTS trg_personal_sedes_multisede_consistente ON public.personal_sedes;
CREATE CONSTRAINT TRIGGER trg_personal_sedes_multisede_consistente
AFTER INSERT OR UPDATE ON public.personal_sedes
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_comprobar_consistencia_multisede_personal();

REVOKE ALL ON FUNCTION public.fn_comprobar_consistencia_multisede_personal() FROM PUBLIC, anon, authenticated;
