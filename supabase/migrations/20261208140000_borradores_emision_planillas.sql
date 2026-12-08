-- Borradores, cálculo transaccional y emisión con fuentes e importes congelados.
-- No se completa ninguna condición desde campos legacy.
BEGIN;

CREATE TABLE private.planillas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_id text NOT NULL REFERENCES public.personal(id) ON DELETE RESTRICT,
  periodo date NOT NULL CHECK (extract(day FROM periodo) = 1),
  estado text NOT NULL DEFAULT 'BORRADOR' CHECK (estado IN ('BORRADOR','EMITIDA')),
  parametros jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parametros) = 'object'),
  moneda text,
  total numeric(14,2),
  calculo_congelado jsonb,
  creado_por uuid NOT NULL DEFAULT auth.uid(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  emitido_por uuid,
  emitido_en timestamptz,
  CONSTRAINT planillas_emision_coherente CHECK (
    (estado = 'BORRADOR' AND moneda IS NULL AND total IS NULL AND calculo_congelado IS NULL AND emitido_en IS NULL)
    OR (estado = 'EMITIDA' AND moneda IS NOT NULL AND total IS NOT NULL AND total >= 0
      AND calculo_congelado IS NOT NULL AND emitido_por IS NOT NULL AND emitido_en IS NOT NULL)
  ),
  CONSTRAINT planillas_una_por_persona_periodo UNIQUE (personal_id, periodo)
);

CREATE TABLE private.planilla_lineas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  planilla_id uuid NOT NULL REFERENCES private.planillas(id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('HORA','FIJO')),
  asistencia_id text REFERENCES public.asistencias(id) ON DELETE RESTRICT,
  vigencia_id uuid NOT NULL REFERENCES private.personal_vigencias_tarifarias(id) ON DELETE RESTRICT,
  fecha_servicio date,
  sede_servicio_id text,
  sede_imputacion_id text NOT NULL,
  minutos integer NOT NULL DEFAULT 0 CHECK (minutos >= 0),
  tarifa_hora numeric(12,2),
  monto numeric(14,2) NOT NULL CHECK (monto >= 0),
  detalle jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT planilla_linea_fuente CHECK (
    (tipo = 'HORA' AND asistencia_id IS NOT NULL AND fecha_servicio IS NOT NULL
      AND sede_servicio_id IS NOT NULL AND tarifa_hora IS NOT NULL AND minutos > 0)
    OR (tipo = 'FIJO' AND asistencia_id IS NULL AND fecha_servicio IS NULL
      AND sede_servicio_id IS NULL AND tarifa_hora IS NULL AND minutos = 0)
  )
);
CREATE UNIQUE INDEX planilla_linea_asistencia_unica
  ON private.planilla_lineas(asistencia_id) WHERE asistencia_id IS NOT NULL;
CREATE INDEX planilla_lineas_planilla_idx ON private.planilla_lineas(planilla_id);
ALTER TABLE private.planillas ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.planilla_lineas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.planillas, private.planilla_lineas FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.proteger_planilla_emitida()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
DECLARE v_planilla_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'planillas' THEN
    v_planilla_id := OLD.id;
  ELSE
    v_planilla_id := OLD.planilla_id;
  END IF;
  IF EXISTS (SELECT 1 FROM private.planillas p WHERE p.id = v_planilla_id AND p.estado = 'EMITIDA') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'Una planilla emitida y sus líneas son inmutables.';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER planillas_inmutables BEFORE UPDATE OR DELETE ON private.planillas
  FOR EACH ROW EXECUTE FUNCTION private.proteger_planilla_emitida();
CREATE TRIGGER planilla_lineas_inmutables BEFORE UPDATE OR DELETE ON private.planilla_lineas
  FOR EACH ROW EXECUTE FUNCTION private.proteger_planilla_emitida();
REVOKE ALL ON FUNCTION private.proteger_planilla_emitida() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.calcular_planilla(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_planilla private.planillas%ROWTYPE;
  v_inicio date;
  v_fin date;
  v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
  v_modalidad text;
  v_moneda text;
  v_vigencia private.personal_vigencias_tarifarias%ROWTYPE;
  v_inicio_vigencia date;
  v_fin_vigencia date;
  v_prorratear boolean;
  v_asignaciones jsonb;
  v_variables jsonb;
  v_variable jsonb;
  v_asistencia record;
  v_tarifa record;
  v_minutos_variables integer;
  v_minutos_fijos integer := 0;
  v_horas_incluidas integer;
  v_cantidad integer := 0;
  v_base numeric(14,2);
  v_dias integer;
  v_dias_mes integer;
  v_total numeric(14,2) := 0;
  v_json_lineas jsonb := '[]'::jsonb;
  v_monto numeric(14,2);
  v_fijo_centimos bigint;
  v_asignacion jsonb;
  v_pct numeric;
  v_repartido bigint := 0;
  v_resto bigint;
  v_asig_count integer;
  v_asig_pos integer := 0;
  v_sede text;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'El cálculo de planillas requiere el rol ADM.';
  END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'No existe el borrador de planilla.'; END IF;
  IF v_planilla.estado <> 'BORRADOR' THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'La planilla ya fue emitida y no se vuelve a calcular.';
  END IF;
  v_inicio := v_planilla.periodo;
  v_fin := (v_inicio + interval '1 month')::date;
  v_prorratear := coalesce((v_planilla.parametros->>'prorratear_dias_calendario')::boolean, false);
  v_asignaciones := v_planilla.parametros->'asignaciones';
  v_variables := v_planilla.parametros->'minutos_variables';

  -- Las vigencias fijas deben cubrir el mes completo o un único tramo con
  -- prorrateo diario expresamente activado. No se reconstruyen periodos legacy.
  SELECT count(*) INTO v_cantidad FROM private.personal_vigencias_tarifarias v
   WHERE v.personal_id = v_planilla.personal_id
     AND daterange(v.vigente_desde, v.vigente_hasta, '[)') && daterange(v_inicio, v_fin, '[)');
  IF v_cantidad = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Falta una vigencia tarifaria explícita para el periodo.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.personal_vigencias_tarifarias v
     WHERE v.personal_id = v_planilla.personal_id
       AND daterange(v.vigente_desde, v.vigente_hasta, '[)') && daterange(v_inicio, v_fin, '[)')
       AND (v.modalidad IN ('SUELDO_FIJO','MIXTA') OR (v.modalidad = 'MIXTA'))
  ) THEN
    IF v_cantidad <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Una vigencia fija o mixta debe cubrir un único tramo mensual; configure una vigencia y prorrateo explícitos.';
    END IF;
  END IF;
  SELECT v.* INTO v_vigencia FROM private.personal_vigencias_tarifarias v
   WHERE v.personal_id = v_planilla.personal_id
     AND daterange(v.vigente_desde, v.vigente_hasta, '[)') && daterange(v_inicio, v_fin, '[)')
   ORDER BY v.vigente_desde LIMIT 1;
  v_modalidad := v_vigencia.modalidad;
  v_moneda := v_vigencia.moneda;

  FOR v_asistencia IN
    SELECT a.id, a.fecha, a.horario_id, h.sede_id,
      extract(epoch FROM (h.hora_fin::time - h.hora_inicio::time))::integer AS segundos,
      (extract(epoch FROM (h.hora_fin::time - h.hora_inicio::time)) / 60)::integer AS minutos
    FROM public.asistencias a
    JOIN public.horarios h ON h.id = a.horario_id
    WHERE a.personal_id = v_planilla.personal_id AND a.asistio IS TRUE
      AND a.fecha >= v_inicio AND a.fecha < v_fin AND a.fecha <= v_hoy
    ORDER BY a.fecha, a.id
  LOOP
    IF v_asistencia.minutos IS NULL OR v_asistencia.segundos IS NULL
      OR v_asistencia.minutos <= 0 OR mod(v_asistencia.segundos, 60) <> 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La duración del horario no produce minutos enteros positivos.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.personal_sedes ps WHERE ps.personal_id = v_planilla.personal_id AND ps.sede_id = v_asistencia.sede_id) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La sede del servicio no está asignada explícitamente a la persona.';
    END IF;
    IF EXISTS (SELECT 1 FROM private.planilla_lineas l WHERE l.asistencia_id = v_asistencia.id) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Una asistencia ya está congelada en otra planilla.';
    END IF;
    SELECT * INTO v_tarifa FROM public.erp_exigir_vigencia_tarifaria_personal(v_planilla.personal_id, v_asistencia.fecha);
    IF v_tarifa.modalidad <> v_modalidad OR v_tarifa.moneda <> v_moneda THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La modalidad o moneda cambió dentro del periodo; se requiere una regla explícita de liquidación.';
    END IF;
    v_cantidad := v_cantidad + 1;
    v_json_lineas := v_json_lineas || jsonb_build_array(jsonb_build_object(
      'tipo','HORA','asistencia_id',v_asistencia.id,'fecha_servicio',v_asistencia.fecha,
      'horario_id',v_asistencia.horario_id,'sede_servicio_id',v_asistencia.sede_id,
      'minutos',v_asistencia.minutos,'vigencia_id',v_tarifa.vigencia_id,
      'tarifa_hora',v_tarifa.tarifa_hora,'monto',round(v_tarifa.tarifa_hora * v_asistencia.minutos / 60, 2),
      'moneda',v_moneda));
    v_total := v_total + round(v_tarifa.tarifa_hora * v_asistencia.minutos / 60, 2);
  END LOOP;

  IF v_modalidad IN ('SUELDO_FIJO','MIXTA') THEN
    IF v_vigencia.periodo_sueldo <> 'MES' THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Solo se liquida periodo_sueldo=MES; otra base temporal requiere configuración aprobada.';
    END IF;
    v_inicio_vigencia := greatest(v_vigencia.vigente_desde, v_inicio);
    v_fin_vigencia := least(coalesce(v_vigencia.vigente_hasta, v_fin), v_fin);
    v_dias := v_fin_vigencia - v_inicio_vigencia;
    v_dias_mes := v_fin - v_inicio;
    IF (v_inicio_vigencia <> v_inicio OR v_fin_vigencia <> v_fin) AND NOT v_prorratear THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La vigencia cubre parte del mes; active explícitamente el prorrateo por días calendario.';
    END IF;
    IF v_dias <= 0 THEN RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'No hay días contractuales en el periodo.'; END IF;
    v_base := CASE WHEN v_prorratear THEN round(v_vigencia.sueldo_fijo * v_dias / v_dias_mes, 2) ELSE v_vigencia.sueldo_fijo END;

    IF jsonb_typeof(v_asignaciones) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'El componente fijo requiere asignaciones explícitas por sede.';
    END IF;
    IF jsonb_array_length(v_asignaciones) = 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'El componente fijo requiere asignaciones explícitas por sede.';
    END IF;
    SELECT count(*), coalesce(sum((x->>'porcentaje')::numeric),0)
      INTO v_asig_count, v_pct FROM jsonb_array_elements(v_asignaciones) AS t(x);
    IF v_asig_count = 0 OR v_pct <> 100 OR v_asig_count <> (SELECT count(DISTINCT x->>'sede_id') FROM jsonb_array_elements(v_asignaciones) AS t(x))
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_asignaciones) AS t(x) WHERE coalesce(x->>'sede_id','') = '' OR coalesce((x->>'porcentaje')::numeric,0) <= 0) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Las asignaciones fijas deben tener sedes únicas y porcentajes positivos que sumen 100.';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_asignaciones) AS t(x)
      WHERE NOT EXISTS (SELECT 1 FROM public.personal_sedes ps WHERE ps.personal_id=v_planilla.personal_id AND ps.sede_id=x->>'sede_id')) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Una asignación fija apunta a una sede no asignada explícitamente.';
    END IF;

    IF v_modalidad = 'MIXTA' THEN
      IF v_vigencia.unidad_horas_incluidas <> 'MES' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La modalidad mixta requiere unidad_horas_incluidas=MES explícita.';
      END IF;
      IF mod(v_vigencia.horas_incluidas_fijo * 60, 1) <> 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Las horas incluidas deben representar minutos enteros.';
      END IF;
      IF jsonb_typeof(v_variables) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La modalidad mixta requiere minutos_variables aprobados explícitamente (use [] si no aplica).';
      END IF;
      v_horas_incluidas := (v_vigencia.horas_incluidas_fijo * 60)::integer;
      SELECT coalesce(sum((x->>'minutos')::integer),0) INTO v_minutos_variables FROM jsonb_array_elements(v_variables) AS t(x);
      SELECT coalesce(sum((x->>'minutos')::integer),0) INTO v_minutos_fijos FROM jsonb_array_elements(v_json_lineas) AS t(x);
      IF v_minutos_variables < 0 OR v_minutos_fijos - v_minutos_variables > v_horas_incluidas THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Las horas no variables exceden la base fija o la aprobación variable es inválida.';
      END IF;
      IF v_minutos_variables > 0 AND v_vigencia.tarifa_hora IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Falta tarifa por hora para los minutos variables aprobados.';
      END IF;
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_variables) AS t(x)
         WHERE coalesce((x->>'minutos')::integer,0) < 0
            OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_json_lineas) AS t(l)
              WHERE l->>'asistencia_id'=x->>'asistencia_id' AND (l->>'minutos')::integer >= (x->>'minutos')::integer)
      ) OR (SELECT count(*) FROM jsonb_array_elements(v_variables) AS t(x))
         <> (SELECT count(DISTINCT x->>'asistencia_id') FROM jsonb_array_elements(v_variables) AS t(x)) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'Los minutos variables deben referir asistencias del periodo, sin duplicados y dentro de los minutos registrados.';
      END IF;
      -- Sustituye líneas brutas mixtas por solo minutos variables aprobados.
      v_json_lineas := '[]'::jsonb;
      v_total := 0;
      FOR v_asistencia IN SELECT x->>'asistencia_id' AS id, (x->>'minutos')::integer AS minutos
        FROM jsonb_array_elements(v_variables) AS t(x) WHERE (x->>'minutos')::integer > 0
      LOOP
        SELECT jsonb_build_object('fecha',a.fecha,'horario_id',a.horario_id,'sede_id',h.sede_id)
          INTO v_variable FROM public.asistencias a JOIN public.horarios h ON h.id=a.horario_id
         WHERE a.id=v_asistencia.id AND a.personal_id=v_planilla.personal_id
           AND a.fecha>=v_inicio AND a.fecha<v_fin AND a.fecha<=v_hoy AND a.asistio IS TRUE;
        IF v_variable IS NULL THEN
          RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La aprobación variable apunta a una asistencia ausente, futura o fuera del periodo.';
        END IF;
        SELECT * INTO v_tarifa FROM public.erp_exigir_vigencia_tarifaria_personal(v_planilla.personal_id, (v_variable->>'fecha')::date);
        IF v_tarifa.modalidad <> 'MIXTA' OR v_tarifa.moneda <> v_moneda THEN
          RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'La fuente variable no tiene modalidad y moneda mixtas vigentes.';
        END IF;
        v_monto := round(v_tarifa.tarifa_hora * v_asistencia.minutos / 60, 2);
        v_json_lineas := v_json_lineas || jsonb_build_array(jsonb_build_object(
          'tipo','HORA','asistencia_id',v_asistencia.id,'fecha_servicio',v_variable->>'fecha',
          'horario_id',v_variable->>'horario_id','sede_servicio_id',v_variable->>'sede_id',
          'minutos',v_asistencia.minutos,'vigencia_id',v_tarifa.vigencia_id,
          'tarifa_hora',v_tarifa.tarifa_hora,'monto',v_monto,'moneda',v_moneda,
          'criterio','minutos variables aprobados en parametros'));
        v_total := v_total + v_monto;
      END LOOP;
    END IF;

    v_fijo_centimos := round(v_base * 100)::bigint;
    v_repartido := 0;
    v_asig_pos := 0;
    FOR v_asignacion IN SELECT x FROM jsonb_array_elements(v_asignaciones) AS t(x) ORDER BY x->>'sede_id'
    LOOP
      v_asig_pos := v_asig_pos + 1;
      v_sede := v_asignacion->>'sede_id';
      IF v_asig_pos = v_asig_count THEN
        v_resto := v_fijo_centimos - v_repartido;
      ELSE
        v_resto := trunc(v_fijo_centimos * (v_asignacion->>'porcentaje')::numeric / 100)::bigint;
        v_repartido := v_repartido + v_resto;
      END IF;
      v_monto := v_resto / 100.0;
      v_json_lineas := v_json_lineas || jsonb_build_array(jsonb_build_object(
        'tipo','FIJO','vigencia_id',v_vigencia.id,'sede_imputacion_id',v_sede,
        'monto',v_monto,'moneda',v_moneda,'base_mensual',v_vigencia.sueldo_fijo,
        'dias_prorrateados',CASE WHEN v_prorratear THEN v_dias ELSE v_dias_mes END,
        'dias_periodo',v_dias_mes,'porcentaje_asignado',(v_asignacion->>'porcentaje')::numeric));
      v_total := v_total + v_monto;
    END LOOP;
  END IF;

  -- Imputación de horas: sede real del servicio; las horas futuras ya se excluyeron.
  IF v_modalidad <> 'MIXTA' THEN
    SELECT coalesce(sum((x->>'monto')::numeric),0) INTO v_total FROM jsonb_array_elements(v_json_lineas) AS t(x);
  ELSE
    -- En mixta, las líneas horarias y fijas se suman explícitamente.
    SELECT coalesce(sum((x->>'monto')::numeric),0) INTO v_total FROM jsonb_array_elements(v_json_lineas) AS t(x);
  END IF;
  IF v_total IS NULL OR v_total <= 0 OR jsonb_array_length(v_json_lineas) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'PT422', MESSAGE = 'No hay conceptos positivos y verificables para calcular la planilla.';
  END IF;
  RETURN jsonb_build_object('personal_id',v_planilla.personal_id,'periodo',v_inicio,
    'periodo_fin_exclusivo',v_fin,'corte_zona','America/Lima','modalidad',v_modalidad,
    'moneda',v_moneda,'total',round(v_total,2),'lineas',v_json_lineas,
    'parametros',v_planilla.parametros,'calculado_en',now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_crear_borrador_planilla(
  p_personal_id text, p_periodo date, p_parametros jsonb DEFAULT '{}'::jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v_id uuid;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Crear borradores requiere el rol ADM.';
  END IF;
  IF p_personal_id IS NULL OR p_periodo IS NULL OR extract(day FROM p_periodo) <> 1
    OR p_parametros IS NULL OR jsonb_typeof(p_parametros) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Persona, primer día del mes y parámetros válidos son indispensables.';
  END IF;
  INSERT INTO private.planillas(personal_id,periodo,parametros)
  VALUES (p_personal_id,p_periodo,p_parametros) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_actualizar_borrador_planilla(
  p_planilla_id uuid, p_parametros jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v_planilla private.planillas%ROWTYPE;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Actualizar borradores requiere el rol ADM.';
  END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'No existe el borrador de planilla.'; END IF;
  IF v_planilla.estado <> 'BORRADOR' THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Una planilla emitida no admite cambios.';
  END IF;
  IF p_parametros IS NULL OR jsonb_typeof(p_parametros) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Los parámetros del borrador deben ser un objeto JSON.';
  END IF;
  UPDATE private.planillas SET parametros=p_parametros WHERE id=p_planilla_id;
  RETURN p_planilla_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_calcular_borrador_planilla(p_planilla_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
BEGIN
  RETURN private.calcular_planilla(p_planilla_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_emitir_planilla(p_planilla_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_planilla private.planillas%ROWTYPE;
  v_calculo jsonb;
  v_linea jsonb;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Emitir planilla requiere el rol ADM.';
  END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'No existe el borrador de planilla.'; END IF;
  IF v_planilla.estado <> 'BORRADOR' THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'La planilla ya fue emitida; no se permite una segunda emisión.';
  END IF;
  v_calculo := private.calcular_planilla(p_planilla_id);
  FOR v_linea IN SELECT x FROM jsonb_array_elements(v_calculo->'lineas') AS t(x) LOOP
    IF v_linea->>'tipo' = 'HORA' THEN
      INSERT INTO private.planilla_lineas(planilla_id,tipo,asistencia_id,vigencia_id,fecha_servicio,
        sede_servicio_id,sede_imputacion_id,minutos,tarifa_hora,monto,detalle)
      VALUES (p_planilla_id,'HORA',v_linea->>'asistencia_id',(v_linea->>'vigencia_id')::uuid,
        (v_linea->>'fecha_servicio')::date,v_linea->>'sede_servicio_id',v_linea->>'sede_servicio_id',
        (v_linea->>'minutos')::integer,(v_linea->>'tarifa_hora')::numeric,
        (v_linea->>'monto')::numeric,v_linea);
    ELSE
      INSERT INTO private.planilla_lineas(planilla_id,tipo,vigencia_id,sede_imputacion_id,monto,detalle)
      VALUES (p_planilla_id,'FIJO',(v_linea->>'vigencia_id')::uuid,
        v_linea->>'sede_imputacion_id',(v_linea->>'monto')::numeric,v_linea);
    END IF;
  END LOOP;
  UPDATE private.planillas SET estado='EMITIDA',moneda=v_calculo->>'moneda',
    total=(v_calculo->>'total')::numeric,calculo_congelado=v_calculo,
    emitido_por=auth.uid(),emitido_en=now() WHERE id=p_planilla_id;
  RETURN v_calculo || jsonb_build_object('planilla_id',p_planilla_id,'estado','EMITIDA');
END;
$function$;

REVOKE ALL ON FUNCTION private.calcular_planilla(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_crear_borrador_planilla(text,date,jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_calcular_borrador_planilla(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_actualizar_borrador_planilla(uuid,jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_emitir_planilla(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_crear_borrador_planilla(text,date,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_calcular_borrador_planilla(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_actualizar_borrador_planilla(uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_emitir_planilla(uuid) TO authenticated;

COMMENT ON TABLE private.planillas IS 'Borradores ADM y emisiones mensuales; una emisión por persona/periodo, con cálculo y términos congelados.';
COMMENT ON FUNCTION public.erp_emitir_planilla(uuid) IS 'Emite atómicamente, reserva asistencias, congela tarifa/minutos/importes y rechaza doble emisión con PT409/23505.';
COMMIT;
