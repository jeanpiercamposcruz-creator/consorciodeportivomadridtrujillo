-- Las asistencias nuevas deben coincidir con fecha, estado y horario vigente.
-- Los bloqueos compartidos serializan el alta frente a cambios concurrentes.
CREATE OR REPLACE FUNCTION public.fn_validar_integridad_asistencia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_alumno record;
BEGIN
  -- Los cambios operativos de asistencias históricas no deben volver a
  -- validar estados actuales ni reescribir el ledger asociado.
  IF TG_OP = 'UPDATE'
     AND NEW.tipo IS NOT DISTINCT FROM OLD.tipo
     AND NEW.alumno_id IS NOT DISTINCT FROM OLD.alumno_id
     AND NEW.personal_id IS NOT DISTINCT FROM OLD.personal_id
     AND NEW.horario_id IS NOT DISTINCT FROM OLD.horario_id
     AND NEW.fecha IS NOT DISTINCT FROM OLD.fecha THEN
    RETURN NEW;
  END IF;

  IF NEW.tipo = 'A' THEN
    IF NEW.alumno_id IS NULL OR NEW.personal_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia de alumno requiere alumno_id y no admite personal_id.';
    END IF;
    IF NEW.horario_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia requiere un horario activo válido.';
    END IF;

    SELECT a.estado AS alumno_estado, a.sede_id, a.deporte_id, a.fecha_nacimiento,
           h.estado AS horario_estado, h.sede_id AS horario_sede,
           h.deporte_id AS horario_deporte, h.categoria AS horario_categoria,
           h.dia_semana AS horario_dia
      INTO v_alumno
      FROM public.alumnos a
      JOIN public.horarios h ON h.id = NEW.horario_id
     WHERE a.id = NEW.alumno_id
     FOR SHARE OF a, h;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El alumno o el horario asociado a la asistencia no existe.';
    END IF;
    IF v_alumno.alumno_estado IS DISTINCT FROM 'Activo' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No se puede tomar asistencia a un alumno inactivo.';
    END IF;
    IF v_alumno.horario_estado IS DISTINCT FROM 'Activo' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia requiere un horario activo válido.';
    END IF;
    IF v_alumno.horario_dia IS DISTINCT FROM extract(isodow FROM NEW.fecha)::int::text THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La fecha de asistencia no coincide con el día del horario.';
    END IF;
    IF v_alumno.sede_id IS DISTINCT FROM v_alumno.horario_sede
       OR v_alumno.deporte_id IS DISTINCT FROM v_alumno.horario_deporte
       OR v_alumno.fecha_nacimiento IS NULL
       OR v_alumno.horario_categoria IS DISTINCT FROM extract(year FROM v_alumno.fecha_nacimiento)::int THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El horario de asistencia no corresponde a la sede, deporte y categoría del alumno.';
    END IF;
  ELSIF NEW.tipo = 'P' THEN
    IF NEW.personal_id IS NULL OR NEW.alumno_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia de personal requiere personal_id y no admite alumno_id.';
    END IF;
    IF NEW.horario_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El personal debe estar asignado a un horario activo.';
    END IF;
    PERFORM 1
      FROM public.horarios h
      JOIN public.horario_profesores hp ON hp.horario_id = h.id
      JOIN public.personal p ON p.id = hp.personal_id
     WHERE h.id = NEW.horario_id AND h.estado = 'Activo'
       AND hp.personal_id = NEW.personal_id AND p.activo = 1 AND p.rol = 'ENT'
       AND h.dia_semana = extract(isodow FROM NEW.fecha)::int::text
     FOR SHARE OF h, hp, p;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El personal activo debe estar asignado a un horario activo que coincida con la fecha.';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El tipo de asistencia debe ser A (alumno) o P (personal).';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_integridad_asistencia() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_integridad_asistencia ON public.asistencias;

CREATE TRIGGER trg_validar_integridad_asistencia
BEFORE INSERT OR UPDATE OF tipo, alumno_id, personal_id, horario_id, pago_campo, fecha
ON public.asistencias
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_integridad_asistencia();
