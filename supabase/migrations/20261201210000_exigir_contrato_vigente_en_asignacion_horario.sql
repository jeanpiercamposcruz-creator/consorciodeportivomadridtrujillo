-- No se deben asignar horarios nuevos a personal inactivo, con rol distinto
-- de entrenador o sin contrato vigente. Los vínculos históricos idénticos se
-- preservan durante UPSERT para no invalidar datos legados.
CREATE OR REPLACE FUNCTION public.fn_validar_asignacion_profesor_horario()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sede_id text;
  v_permite_varias boolean;
  v_rol text;
  v_activo smallint;
  v_tipo_contrato text;
  v_fecha_inicio date;
  v_fecha_fin date;
  v_estado text;
  v_dia text;
  v_inicio time;
  v_fin time;
  v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
  -- La RPC usa INSERT ... ON CONFLICT. El BEFORE INSERT debe preservar un
  -- vínculo histórico idéntico; la fase UPDATE también es no-op en ese caso.
  IF TG_OP = 'INSERT'
     AND EXISTS (
       SELECT 1 FROM public.horario_profesores hp
        WHERE hp.id = NEW.id
          AND hp.horario_id IS NOT DISTINCT FROM NEW.horario_id
          AND hp.personal_id IS NOT DISTINCT FROM NEW.personal_id
     ) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.horario_id IS NOT DISTINCT FROM OLD.horario_id
     AND NEW.personal_id IS NOT DISTINCT FROM OLD.personal_id THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.personal_id, 0));

  SELECT p.rol, p.activo, p.tipo_contrato, p.fecha_inicio, p.fecha_fin,
         coalesce(p.permite_varias_sedes, false)
    INTO v_rol, v_activo, v_tipo_contrato, v_fecha_inicio, v_fecha_fin,
         v_permite_varias
    FROM public.personal p
   WHERE p.id = NEW.personal_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503',
      MESSAGE = 'El profesor seleccionado no existe.';
  END IF;

  IF v_rol IS DISTINCT FROM 'ENT' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Solo se puede asignar horarios a personal con cargo de entrenador.';
  END IF;

  IF coalesce(v_activo, 0) <> 1 THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'No se puede asignar un horario a personal inactivo.';
  END IF;

  IF v_tipo_contrato NOT IN ('Planilla', 'Locación de servicios', 'Por horas')
     OR v_fecha_inicio IS NULL
     OR v_fecha_inicio > v_hoy
     OR (v_fecha_fin IS NOT NULL AND v_fecha_fin < v_hoy) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El entrenador debe tener un contrato vigente para recibir horarios.';
  END IF;

  SELECT h.sede_id, coalesce(h.estado, 'Activo'), h.dia_semana,
         nullif(h.hora_inicio, '')::time, nullif(h.hora_fin, '')::time
    INTO v_sede_id, v_estado, v_dia, v_inicio, v_fin
    FROM public.horarios h
   WHERE h.id = NEW.horario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503',
      MESSAGE = 'El horario seleccionado no existe.';
  END IF;
  IF v_estado <> 'Activo' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'No se puede asignar un profesor a un horario inactivo.';
  END IF;
  IF v_dia IS NULL OR v_dia !~ '^[1-7]$' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El horario debe tener un día numérico válido (1=lunes, 7=domingo).';
  END IF;
  IF v_inicio IS NULL OR v_fin IS NULL OR v_fin <= v_inicio THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El horario debe tener un rango de horas válido.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.personal_sedes ps
     WHERE ps.personal_id = NEW.personal_id AND ps.sede_id = v_sede_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El profesor no está vinculado a la sede del horario.';
  END IF;

  IF NOT v_permite_varias AND EXISTS (
    SELECT 1 FROM public.horario_profesores hp
    JOIN public.horarios h ON h.id = hp.horario_id
    WHERE hp.personal_id = NEW.personal_id AND hp.id <> NEW.id
      AND h.estado IS DISTINCT FROM 'Inactivo' AND h.sede_id <> v_sede_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El profesor no tiene permitido dictar en varias sedes.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.horario_profesores hp
    JOIN public.horarios h ON h.id = hp.horario_id
    WHERE hp.personal_id = NEW.personal_id AND hp.id <> NEW.id
      AND h.estado IS DISTINCT FROM 'Inactivo' AND h.dia_semana = v_dia
      AND nullif(h.hora_inicio, '')::time < v_fin
      AND v_inicio < nullif(h.hora_fin, '')::time
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'El profesor ya tiene otro horario activo que se cruza con este horario.';
  END IF;

  RETURN NEW;
END;
$function$;
