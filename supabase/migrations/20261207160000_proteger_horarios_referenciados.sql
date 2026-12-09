-- Conserva la identidad académica de horarios ya usados por matrículas y
-- asistencias. Los registros históricos quedan vinculados y no se reescriben.
CREATE OR REPLACE FUNCTION public.fn_proteger_horario_referenciado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_tiene_alumnos boolean;
  v_tiene_asistencias boolean;
  v_tiene_profesores boolean;
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND (current_user <> 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM') THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Solo un administrador puede modificar horarios.';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.alumnos a WHERE a.horario_id = OLD.id)
    INTO v_tiene_alumnos;
  SELECT EXISTS (SELECT 1 FROM public.asistencias a WHERE a.horario_id = OLD.id)
    INTO v_tiene_asistencias;
  SELECT EXISTS (SELECT 1 FROM public.horario_profesores hp WHERE hp.horario_id = OLD.id)
    INTO v_tiene_profesores;

  IF TG_OP = 'DELETE' THEN
    IF v_tiene_alumnos OR v_tiene_asistencias OR v_tiene_profesores THEN
      RAISE EXCEPTION USING ERRCODE = '23503',
        MESSAGE = 'No se puede borrar un horario vinculado a matrículas, personal o asistencias; desactívelo para conservar sus referencias.';
    END IF;
    RETURN OLD;
  END IF;

  IF (v_tiene_alumnos OR v_tiene_asistencias) AND NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'No se puede cambiar el identificador de un horario con referencias académicas.';
  END IF;

  IF v_tiene_alumnos AND (
       NEW.sede_id IS DISTINCT FROM OLD.sede_id
    OR NEW.deporte_id IS DISTINCT FROM OLD.deporte_id
    OR NEW.categoria IS DISTINCT FROM OLD.categoria
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'No se puede cambiar sede, disciplina o categoría de un horario vinculado a matrículas.';
  END IF;

  IF v_tiene_asistencias AND (
       NEW.sede_id IS DISTINCT FROM OLD.sede_id
    OR NEW.deporte_id IS DISTINCT FROM OLD.deporte_id
    OR NEW.categoria IS DISTINCT FROM OLD.categoria
    OR NEW.hora_inicio IS DISTINCT FROM OLD.hora_inicio
    OR NEW.hora_fin IS DISTINCT FROM OLD.hora_fin
    OR NEW.dia_semana IS DISTINCT FROM OLD.dia_semana
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'No se puede alterar la identidad académica de un horario con asistencias históricas.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_proteger_horario_referenciado() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_00_proteger_horario_referenciado ON public.horarios;
CREATE TRIGGER trg_00_proteger_horario_referenciado
BEFORE UPDATE OR DELETE ON public.horarios
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_horario_referenciado();

-- Serializa altas/cambios de matrícula o asistencia con una modificación del
-- horario. FOR SHARE es compatible con la comprobación FK KEY SHARE, pero
-- bloquea cambios de contenido de la fila hasta que termine la validación.
CREATE OR REPLACE FUNCTION public.fn_bloquear_cambio_con_referencias_horario()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND (current_user <> 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM') THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Solo un administrador puede modificar matrículas y asistencias vinculadas a horarios.';
  END IF;

  IF NEW.horario_id IS NOT NULL THEN
    PERFORM 1 FROM public.horarios h WHERE h.id = NEW.horario_id FOR SHARE;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_bloquear_cambio_con_referencias_horario() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_00_bloquear_matricula_horario ON public.alumnos;
CREATE TRIGGER trg_00_bloquear_matricula_horario
BEFORE INSERT OR UPDATE OF horario_id, sede_id, deporte_id, fecha_nacimiento ON public.alumnos
FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_cambio_con_referencias_horario();

DROP TRIGGER IF EXISTS trg_00_bloquear_asistencia_horario ON public.asistencias;
CREATE TRIGGER trg_00_bloquear_asistencia_horario
BEFORE INSERT OR UPDATE OF tipo, alumno_id, personal_id, horario_id, fecha ON public.asistencias
FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_cambio_con_referencias_horario();
