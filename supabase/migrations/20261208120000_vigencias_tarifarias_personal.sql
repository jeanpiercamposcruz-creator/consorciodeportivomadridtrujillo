-- Vigencias individuales de condiciones tarifarias. No se infieren contratos
-- desde los campos legacy de public.personal ni se recalculan datos históricos.
BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE private.personal_vigencias_tarifarias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_id text NOT NULL REFERENCES public.personal(id) ON DELETE RESTRICT,
  modalidad text NOT NULL CHECK (modalidad IN ('POR_HORAS', 'SUELDO_FIJO', 'MIXTA')),
  vigente_desde date NOT NULL,
  vigente_hasta date,
  moneda text NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  tarifa_hora numeric(12,2),
  sueldo_fijo numeric(12,2),
  periodo_sueldo text,
  horas_incluidas_fijo numeric(8,2),
  unidad_horas_incluidas text,
  registrado_por uuid NOT NULL DEFAULT auth.uid(),
  registrado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_vigencias_rango CHECK (vigente_hasta IS NULL OR vigente_hasta > vigente_desde),
  CONSTRAINT personal_vigencias_montos CHECK (
    (tarifa_hora IS NULL OR (tarifa_hora > 0 AND tarifa_hora <= 99999)) AND
    (sueldo_fijo IS NULL OR (sueldo_fijo > 0 AND sueldo_fijo <= 99999)) AND
    (horas_incluidas_fijo IS NULL OR (horas_incluidas_fijo >= 0 AND horas_incluidas_fijo <= 9999))
  ),
  CONSTRAINT personal_vigencias_parametros_modalidad CHECK (
    (modalidad = 'POR_HORAS' AND tarifa_hora IS NOT NULL AND sueldo_fijo IS NULL
      AND periodo_sueldo IS NULL AND horas_incluidas_fijo IS NULL AND unidad_horas_incluidas IS NULL)
    OR (modalidad = 'SUELDO_FIJO' AND sueldo_fijo IS NOT NULL AND periodo_sueldo IS NOT NULL
      AND btrim(periodo_sueldo) <> '' AND tarifa_hora IS NULL
      AND horas_incluidas_fijo IS NULL AND unidad_horas_incluidas IS NULL)
    OR (modalidad = 'MIXTA' AND tarifa_hora IS NOT NULL AND sueldo_fijo IS NOT NULL
      AND periodo_sueldo IS NOT NULL AND btrim(periodo_sueldo) <> ''
      AND horas_incluidas_fijo IS NOT NULL AND unidad_horas_incluidas IS NOT NULL
      AND btrim(unidad_horas_incluidas) <> '')
  )
);

CREATE INDEX personal_vigencias_persona_inicio_idx
  ON private.personal_vigencias_tarifarias (personal_id, vigente_desde);

CREATE OR REPLACE FUNCTION private.validar_personal_vigencia_tarifaria()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Una versión efectiva no se edita. Solo se permite cerrar una vez el
    -- extremo abierto para encadenar una nueva versión desde hoy/futuro.
    IF (to_jsonb(NEW) - 'vigente_hasta' - 'registrado_en')
       IS DISTINCT FROM (to_jsonb(OLD) - 'vigente_hasta' - 'registrado_en')
       OR OLD.vigente_hasta IS NOT NULL
       OR NEW.vigente_hasta IS NULL
       OR NEW.vigente_hasta < v_hoy THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'Las condiciones tarifarias son históricas e inmutables.';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'No se permite eliminar vigencias tarifarias; registre una nueva vigencia.';
  END IF;

  IF NEW.vigente_desde < v_hoy THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La nueva vigencia no puede tener efecto retroactivo.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('personal-tarifa:' || NEW.personal_id, 0));
  IF EXISTS (
    SELECT 1 FROM private.personal_vigencias_tarifarias v
     WHERE v.personal_id = NEW.personal_id
       AND daterange(v.vigente_desde, v.vigente_hasta, '[)')
           && daterange(NEW.vigente_desde, NEW.vigente_hasta, '[)')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'La vigencia tarifaria se solapa con otra versión de esta persona.';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER personal_vigencias_validar
BEFORE INSERT OR UPDATE OR DELETE ON private.personal_vigencias_tarifarias
FOR EACH ROW EXECUTE FUNCTION private.validar_personal_vigencia_tarifaria();

ALTER TABLE private.personal_vigencias_tarifarias ENABLE ROW LEVEL SECURITY;
CREATE POLICY personal_vigencias_solo_adm ON private.personal_vigencias_tarifarias
  FOR ALL TO authenticated USING (public.rol_actual() = 'ADM')
  WITH CHECK (public.rol_actual() = 'ADM');
REVOKE ALL ON private.personal_vigencias_tarifarias FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validar_personal_vigencia_tarifaria() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.erp_registrar_vigencia_tarifaria_personal(
  p_personal_id text,
  p_modalidad text,
  p_vigente_desde date,
  p_moneda text,
  p_tarifa_hora numeric DEFAULT NULL,
  p_sueldo_fijo numeric DEFAULT NULL,
  p_periodo_sueldo text DEFAULT NULL,
  p_horas_incluidas_fijo numeric DEFAULT NULL,
  p_unidad_horas_incluidas text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_id uuid;
  v_abierta private.personal_vigencias_tarifarias%ROWTYPE;
  v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'La configuración tarifaria requiere el rol ADM.';
  END IF;
  IF p_personal_id IS NULL OR p_modalidad IS NULL OR p_vigente_desde IS NULL OR p_moneda IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Faltan parámetros indispensables de la vigencia tarifaria.';
  END IF;
  IF p_vigente_desde < v_hoy THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La nueva vigencia no puede tener efecto retroactivo.';
  END IF;
  IF (p_tarifa_hora IS NOT NULL AND (p_tarifa_hora <= 0 OR p_tarifa_hora > 99999 OR p_tarifa_hora <> round(p_tarifa_hora, 2)))
     OR (p_sueldo_fijo IS NOT NULL AND (p_sueldo_fijo <= 0 OR p_sueldo_fijo > 99999 OR p_sueldo_fijo <> round(p_sueldo_fijo, 2)))
     OR (p_horas_incluidas_fijo IS NOT NULL AND (p_horas_incluidas_fijo < 0 OR p_horas_incluidas_fijo > 9999 OR p_horas_incluidas_fijo <> round(p_horas_incluidas_fijo, 2))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Los parámetros tarifarios deben ser positivos, explícitos y tener hasta dos decimales.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('personal-tarifa:' || p_personal_id, 0));
  PERFORM 1 FROM public.personal WHERE id = p_personal_id FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'La persona indicada no existe.';
  END IF;

  SELECT * INTO v_abierta
    FROM private.personal_vigencias_tarifarias
   WHERE personal_id = p_personal_id AND vigente_hasta IS NULL
   FOR UPDATE;
  IF FOUND THEN
    IF p_vigente_desde <= v_abierta.vigente_desde THEN
      RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'La nueva vigencia debe iniciar después de la versión abierta.';
    END IF;
    UPDATE private.personal_vigencias_tarifarias
       SET vigente_hasta = p_vigente_desde
     WHERE id = v_abierta.id;
  END IF;

  INSERT INTO private.personal_vigencias_tarifarias
    (personal_id, modalidad, vigente_desde, moneda, tarifa_hora, sueldo_fijo,
     periodo_sueldo, horas_incluidas_fijo, unidad_horas_incluidas)
  VALUES
    (p_personal_id, p_modalidad, p_vigente_desde, p_moneda, p_tarifa_hora, p_sueldo_fijo,
     p_periodo_sueldo, p_horas_incluidas_fijo, p_unidad_horas_incluidas)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_exigir_vigencia_tarifaria_personal(
  p_personal_id text,
  p_fecha_servicio date
)
RETURNS TABLE (vigencia_id uuid, modalidad text, moneda text, tarifa_hora numeric,
  sueldo_fijo numeric, periodo_sueldo text, horas_incluidas_fijo numeric,
  unidad_horas_incluidas text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'La consulta tarifaria requiere el rol ADM.';
  END IF;
  IF p_personal_id IS NULL OR p_fecha_servicio IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Falta la persona o fecha de servicio.';
  END IF;
  RETURN QUERY
    SELECT v.id, v.modalidad, v.moneda, v.tarifa_hora, v.sueldo_fijo,
           v.periodo_sueldo, v.horas_incluidas_fijo, v.unidad_horas_incluidas
      FROM private.personal_vigencias_tarifarias v
     WHERE v.personal_id = p_personal_id
       AND daterange(v.vigente_desde, v.vigente_hasta, '[)') @> p_fecha_servicio;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'No existe una única configuración tarifaria completa para la fecha de servicio; la operación queda bloqueada.';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_registrar_vigencia_tarifaria_personal(text,text,date,text,numeric,numeric,text,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_registrar_vigencia_tarifaria_personal(text,text,date,text,numeric,numeric,text,numeric,text) TO authenticated;
REVOKE ALL ON FUNCTION public.erp_exigir_vigencia_tarifaria_personal(text,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_exigir_vigencia_tarifaria_personal(text,date) TO authenticated;

COMMENT ON TABLE private.personal_vigencias_tarifarias IS
  'Condiciones tarifarias individuales versionadas; no se completa desde campos legacy y no habilita planilla sin parámetros explícitos.';
COMMENT ON FUNCTION public.erp_exigir_vigencia_tarifaria_personal(text,date) IS
  'Bloquea operaciones de cálculo/emisión si no hay exactamente una vigencia explícita que cubra la fecha del servicio.';

COMMIT;
