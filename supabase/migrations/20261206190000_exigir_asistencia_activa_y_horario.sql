-- Las asistencias nuevas deben pertenecer a un alumno activo y horario activo.
-- El bloqueo compartido evita que estado/sede/categoría cambien durante el alta.
CREATE OR REPLACE FUNCTION public.fn_validar_integridad_asistencia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_alumno record;
BEGIN
  IF NEW.tipo = 'A' THEN
    IF NEW.alumno_id IS NULL OR NEW.personal_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia de alumno requiere alumno_id y no admite personal_id.';
    END IF;
    IF NEW.horario_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La asistencia requiere un horario activo válido.';
    END IF;

    SELECT a.estado AS alumno_estado, a.sede_id, a.deporte_id, a.fecha_nacimiento,
           h.estado AS horario_estado, h.sede_id AS horario_sede,
           h.deporte_id AS horario_deporte, h.categoria AS horario_categoria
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
    IF NEW.horario_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.horarios h JOIN public.horario_profesores hp ON hp.horario_id = h.id
       WHERE h.id = NEW.horario_id AND h.estado = 'Activo' AND hp.personal_id = NEW.personal_id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El personal debe estar asignado a un horario activo.';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El tipo de asistencia debe ser A (alumno) o P (personal).';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_integridad_asistencia() FROM PUBLIC, anon, authenticated;
