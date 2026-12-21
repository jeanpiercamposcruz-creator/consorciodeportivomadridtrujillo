-- Validar la integridad de nuevos horarios también al escribir por REST/RPC.
-- Los horarios históricos se mantienen intactos: los UPDATE sin cambios en
-- campos de calendario pasan sin revalidación.
CREATE OR REPLACE FUNCTION public.fn_validar_integridad_horario()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_inicio time;
  v_fin time;
  v_anio integer := extract(year FROM (now() AT TIME ZONE 'America/Lima'))::integer;
  v_estado_sede text;
  v_clave text;
BEGIN
  -- PostgreSQL ejecuta los triggers BEFORE antes de evaluar WITH CHECK RLS.
  -- Mantener el resultado de la política ADM y evitar filtrar validaciones a
  -- anon/autenticados no administradores mediante errores de dominio.
  IF current_user IN ('anon', 'authenticated')
     AND (current_user <> 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM') THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Solo un administrador puede modificar horarios.';
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.sede_id IS NOT DISTINCT FROM OLD.sede_id
     AND NEW.deporte_id IS NOT DISTINCT FROM OLD.deporte_id
     AND NEW.categoria IS NOT DISTINCT FROM OLD.categoria
     AND NEW.hora_inicio IS NOT DISTINCT FROM OLD.hora_inicio
     AND NEW.hora_fin IS NOT DISTINCT FROM OLD.hora_fin
     AND NEW.dia_semana IS NOT DISTINCT FROM OLD.dia_semana
     AND NEW.estado IS NOT DISTINCT FROM OLD.estado THEN
    RETURN NEW;
  END IF;

  -- Desactivar un horario no depende de que sus datos históricos sigan
  -- cumpliendo las reglas vigentes.
  IF TG_OP = 'UPDATE'
     AND coalesce(NEW.estado, 'Activo') = 'Inactivo'
     AND coalesce(OLD.estado, 'Activo') <> 'Inactivo' THEN
    RETURN NEW;
  END IF;

  IF NEW.dia_semana IS NULL OR NEW.dia_semana !~ '^[1-7]$' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El día del horario debe ser un valor entre 1 y 7.';
  END IF;
  IF NEW.hora_inicio IS NULL OR NEW.hora_inicio !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
     OR NEW.hora_fin IS NULL OR NEW.hora_fin !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Las horas del horario deben usar el formato HH:MM.';
  END IF;
  v_inicio := NEW.hora_inicio::time;
  v_fin := NEW.hora_fin::time;
  IF v_fin <= v_inicio THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La hora de fin debe ser posterior al inicio.';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.categoria IS DISTINCT FROM OLD.categoria)
     AND (NEW.categoria < v_anio - 17 OR NEW.categoria > v_anio - 5) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La categoría debe estar entre 5 y 17 años por año de nacimiento.';
  END IF;

  SELECT s.estado INTO v_estado_sede
    FROM public.sedes s WHERE s.id = NEW.sede_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'La sede del horario no existe.';
  END IF;
  IF v_estado_sede IN ('Inactivo', 'Inactiva') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No se puede asignar un horario a una sede inactiva.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.deportes d WHERE d.id = NEW.deporte_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'El deporte del horario no existe.';
  END IF;

  IF coalesce(NEW.estado, 'Activo') <> 'Inactivo' THEN
    -- Serializa las altas/cambios del mismo grupo, sede y día. La segunda
    -- transacción reevalúa la superposición después de obtener el bloqueo.
    v_clave := NEW.sede_id || chr(31) || NEW.categoria::text || chr(31) || NEW.dia_semana;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_clave, 0));

    IF EXISTS (
      SELECT 1 FROM public.horarios h
       WHERE h.id <> NEW.id
         AND h.sede_id = NEW.sede_id
         AND h.categoria = NEW.categoria
         AND h.dia_semana = NEW.dia_semana
         AND coalesce(h.estado, 'Activo') <> 'Inactivo'
         AND nullif(h.hora_inicio, '')::time < v_fin
         AND v_inicio < nullif(h.hora_fin, '')::time
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'La categoría ya tiene un horario que se superpone en esta sede y día.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_validar_integridad_horario() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_integridad_horario ON public.horarios;
CREATE TRIGGER trg_validar_integridad_horario
BEFORE INSERT OR UPDATE OF sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado
ON public.horarios
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_integridad_horario();
