-- Registra el instante de contabilización de cada movimiento.
-- Para filas históricas solo se conoce la fecha, por lo que se conserva como medianoche local;
-- no se inventa un orden horario que el ledger antiguo nunca almacenó.
ALTER TABLE public.caja_movimientos
  ADD COLUMN IF NOT EXISTS registrado_en timestamptz;

UPDATE public.caja_movimientos
   SET registrado_en = CASE
     WHEN fecha IS NOT NULL THEN fecha::timestamp AT TIME ZONE 'America/Lima'
     ELSE now()
   END
 WHERE registrado_en IS NULL;

ALTER TABLE public.caja_movimientos
  ALTER COLUMN registrado_en SET DEFAULT now(),
  ALTER COLUMN registrado_en SET NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_marcar_registro_caja()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.registrado_en := COALESCE(NEW.registrado_en, now());
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_marcar_registro_caja ON public.caja_movimientos;
CREATE TRIGGER trg_marcar_registro_caja
BEFORE INSERT ON public.caja_movimientos
FOR EACH ROW
EXECUTE FUNCTION public.fn_marcar_registro_caja();

REVOKE ALL ON FUNCTION public.fn_marcar_registro_caja() FROM PUBLIC, anon, authenticated;

-- El snapshot debe entregar Caja en orden cronológico de contabilización.
CREATE OR REPLACE FUNCTION public.erp_obtener_lote()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_rol text := public.rol_actual();
  v_nombre text;
  v_filas jsonb;
  v_resultado jsonb := '{}'::jsonb;
  v_tablas text[] := ARRAY[
    'centros_costo','sedes','deportes','contratos_alquiler','personal',
    'personal_sedes','personal_certificaciones','horarios','horario_profesores',
    'alumnos','cronograma_cuotas','asistencias','kits_ventas','caja_movimientos','ajustes'
  ];
BEGIN
  IF v_rol IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'La sesión no tiene permiso para cargar el estado del ERP.';
  END IF;

  FOREACH v_nombre IN ARRAY v_tablas LOOP
    IF to_regclass(format('public.%I', v_nombre)) IS NULL THEN
      v_filas := '[]'::jsonb;
    ELSIF v_nombre = 'caja_movimientos' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.registrado_en, t.id), '[]'::jsonb)
        INTO v_filas
        FROM public.caja_movimientos AS t;
    ELSIF v_nombre = 'personal' AND v_rol <> 'ADM' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id), '[]'::jsonb)
        INTO v_filas
        FROM public.personal_directorio() AS p;
    ELSE
      EXECUTE format(
        'SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), ''[]''::jsonb) FROM public.%I AS t',
        v_nombre
      ) INTO v_filas;
    END IF;
    v_resultado := v_resultado || jsonb_build_object(v_nombre, coalesce(v_filas, '[]'::jsonb));
  END LOOP;

  RETURN v_resultado;
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_obtener_lote() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_obtener_lote() TO authenticated;
