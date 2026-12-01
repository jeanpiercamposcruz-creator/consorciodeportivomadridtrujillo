-- La generación de IDs de matrícula está restringida a ADM.
-- Alinea el mensaje de error con la regla efectiva de rol_actual().

CREATE OR REPLACE FUNCTION public.siguiente_id_matricula(p_anio smallint)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_prefijo text;
  v_actual integer;
  v_ultimo integer;
BEGIN
  IF p_anio IS NULL OR p_anio < 0 OR p_anio > 99 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Año de matrícula inválido.';
  END IF;

  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Solo administración puede generar IDs de matrícula.';
  END IF;

  v_prefijo := lpad(p_anio::text, 2, '0');
  PERFORM pg_advisory_xact_lock(hashtextextended('matricula:' || v_prefijo, 0));

  SELECT coalesce(max(substring(a.id FROM 3 FOR 4)::integer), 0)
    INTO v_actual
    FROM public.alumnos a
   WHERE a.id ~ ('^' || v_prefijo || '[0-9]{4}$');

  SELECT c.ultimo
    INTO v_ultimo
    FROM public.matricula_contadores c
   WHERE c.anio = p_anio
   FOR UPDATE;

  v_ultimo := greatest(coalesce(v_ultimo, 0), coalesce(v_actual, 0));
  IF v_ultimo >= 9999 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22003',
      MESSAGE = 'Se agotaron los IDs disponibles para este año.';
  END IF;

  v_ultimo := v_ultimo + 1;
  INSERT INTO public.matricula_contadores(anio, ultimo, updated_at)
  VALUES (p_anio, v_ultimo, now())
  ON CONFLICT (anio)
  DO UPDATE SET ultimo = excluded.ultimo, updated_at = now();

  RETURN v_prefijo || lpad(v_ultimo::text, 4, '0');
END;
$function$;

REVOKE ALL ON FUNCTION public.siguiente_id_matricula(smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.siguiente_id_matricula(smallint) TO authenticated;

COMMENT ON FUNCTION public.siguiente_id_matricula(smallint) IS
  'Genera IDs de matrícula de forma atómica. Solo ADM puede ejecutarla.';
