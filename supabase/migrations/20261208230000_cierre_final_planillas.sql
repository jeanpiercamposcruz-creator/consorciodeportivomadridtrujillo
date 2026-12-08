-- Cierre mensual: una vigencia o un borrador no sustituyen la estimación legacy.
-- La emisión congela su fecha contable; el servicio y el instante de emisión se
-- mantienen en periodo y emitido_en, respectivamente.
BEGIN;

ALTER TABLE private.planillas ADD COLUMN fecha_contable date;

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
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Emitir planilla requiere el rol ADM.';
  END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='No existe el borrador de planilla.'; END IF;
  IF v_planilla.estado <> 'BORRADOR' THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La planilla ya fue emitida; no se permite una segunda emisión.';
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
    emitido_por=auth.uid(),emitido_en=now(),
    fecha_contable=(now() AT TIME ZONE 'America/Lima')::date
    WHERE id=p_planilla_id;
  RETURN v_calculo || jsonb_build_object('planilla_id',p_planilla_id,'estado','EMITIDA',
    'emitido_en',now(),'fecha_contable',(now() AT TIME ZONE 'America/Lima')::date);
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_dashboard_planillas(p_mes date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v date; v_fin date; d jsonb; cierre numeric; actual numeric; saldo_periodo numeric; ajuste_mes numeric;
  devengo_pen numeric; egresos_pen numeric; recuperaciones_pen numeric;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Consultar planillas requiere el rol ADM.';
  END IF;
  IF p_mes IS NULL OR extract(day FROM p_mes)<>1 THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='El periodo debe ser el primer día de mes.';
  END IF;
  v:=p_mes; v_fin:=(v+interval '1 month')::date;
  d:=public.erp_dashboard_planillas_legacy(v);
  SELECT coalesce(sum(a.monto),0) INTO ajuste_mes FROM private.planilla_ajustes a
    JOIN private.planillas p ON p.id=a.planilla_id WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin;
  SELECT coalesce(sum(p.total),0)+ajuste_mes INTO devengo_pen FROM private.planillas p
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  SELECT coalesce(sum(pg.monto),0) INTO egresos_pen FROM private.planilla_pagos pg JOIN private.planillas p ON p.id=pg.planilla_id
    WHERE p.moneda='PEN' AND pg.fecha>=v AND pg.fecha<v_fin;
  SELECT coalesce(sum(rv.monto),0) INTO recuperaciones_pen FROM private.planilla_pago_reversiones rv
    JOIN private.planilla_pagos pg ON pg.id=rv.pago_id JOIN private.planillas p ON p.id=pg.planilla_id
    WHERE p.moneda='PEN' AND rv.fecha>=v AND rv.fecha<v_fin;
  SELECT coalesce(sum(p.total+coalesce(a.ajuste,0)-coalesce(pg.neto,0)),0) INTO actual
    FROM private.planillas p
    LEFT JOIN LATERAL (SELECT sum(x.monto) ajuste FROM private.planilla_ajustes x WHERE x.planilla_id=p.id) a ON true
    LEFT JOIN LATERAL (SELECT sum(x.monto-coalesce(r.monto,0)) neto FROM private.planilla_pagos x
      LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id WHERE x.planilla_id=p.id) pg ON true
    WHERE p.moneda='PEN' AND p.estado='EMITIDA';
  SELECT coalesce(sum(p.total+coalesce(a.ajuste,0)-coalesce(pg.neto,0)),0) INTO saldo_periodo
    FROM private.planillas p
    LEFT JOIN LATERAL (SELECT sum(x.monto) ajuste FROM private.planilla_ajustes x WHERE x.planilla_id=p.id) a ON true
    LEFT JOIN LATERAL (SELECT sum(x.monto-coalesce(r.monto,0)) neto FROM private.planilla_pagos x
      LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id WHERE x.planilla_id=p.id) pg ON true
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;

  -- El cierre acumula obligaciones ya contabilizadas al corte. La fecha de
  -- servicio no permite incorporar una emisión realizada después del cierre.
  SELECT coalesce(sum(p.total
      +coalesce((SELECT sum(a.monto) FROM private.planilla_ajustes a
        WHERE a.planilla_id=p.id AND a.fecha_contable<v_fin),0)
      -coalesce((SELECT sum(x.monto-coalesce(r.monto,0)) FROM private.planilla_pagos x
        LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id AND r.fecha<v_fin
        WHERE x.planilla_id=p.id AND x.fecha<v_fin),0)),0)
    INTO cierre
    FROM private.planillas p
    WHERE p.moneda='PEN' AND p.estado='EMITIDA'
      AND coalesce(p.fecha_contable,(p.emitido_en AT TIME ZONE 'America/Lima')::date)<v_fin;

  d:=jsonb_set(d,'{devengo}',to_jsonb(devengo_pen));
  d:=jsonb_set(d,'{ajustes_contables}',to_jsonb(ajuste_mes));
  d:=jsonb_set(d,'{saldo_al_cierre}',to_jsonb(cierre));
  d:=jsonb_set(d,'{saldo_actual}',to_jsonb(actual));
  d:=jsonb_set(d,'{saldo_periodo}',to_jsonb(saldo_periodo));
  d:=jsonb_set(d,'{formalizado}',to_jsonb(EXISTS(SELECT 1 FROM private.planillas p
    WHERE p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin)));
  d:=jsonb_set(d,'{vigencia_configurada}',to_jsonb(EXISTS(SELECT 1 FROM private.personal_vigencias_tarifarias t
    WHERE t.vigente_desde<v_fin AND coalesce(t.vigente_hasta,'infinity'::date)>v)));
  d:=jsonb_set(d,'{asistencias_formalizadas}',coalesce((
    SELECT jsonb_agg(DISTINCT fuentes.id ORDER BY fuentes.id) FROM (
      SELECT l.asistencia_id AS id FROM private.planilla_lineas l
        JOIN private.planillas p ON p.id=l.planilla_id
        WHERE p.estado='EMITIDA' AND p.moneda='PEN' AND p.periodo>=v AND p.periodo<v_fin
          AND l.tipo='HORA' AND l.asistencia_id IS NOT NULL
      UNION
      SELECT a.id FROM private.planilla_lineas l
        JOIN private.planillas p ON p.id=l.planilla_id
        JOIN private.personal_vigencias_tarifarias t ON t.id=l.vigencia_id
        JOIN public.asistencias a ON a.personal_id=p.personal_id AND a.tipo='P'
          AND a.asistio IS TRUE AND a.fecha>=v AND a.fecha<v_fin
          AND a.fecha>=t.vigente_desde AND (t.vigente_hasta IS NULL OR a.fecha<t.vigente_hasta)
        WHERE p.estado='EMITIDA' AND p.moneda='PEN' AND p.periodo>=v AND p.periodo<v_fin AND l.tipo='FIJO'
    ) fuentes
  ),'[]'::jsonb));
  d:=jsonb_set(d,'{periodo_parcialmente_formalizado}',to_jsonb(
    EXISTS(SELECT 1 FROM private.planillas p WHERE p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin)
    AND EXISTS(SELECT 1 FROM public.asistencias a
      WHERE a.tipo='P' AND a.asistio IS TRUE AND a.fecha>=v AND a.fecha<v_fin
        AND a.fecha<=(now() AT TIME ZONE 'America/Lima')::date
        AND NOT EXISTS(SELECT 1 FROM private.planilla_lineas l JOIN private.planillas p ON p.id=l.planilla_id
          WHERE p.estado='EMITIDA' AND p.moneda='PEN' AND p.periodo>=v AND p.periodo<v_fin
            AND l.asistencia_id=a.id)
        AND NOT EXISTS(SELECT 1 FROM private.planilla_lineas l JOIN private.planillas p ON p.id=l.planilla_id
          JOIN private.personal_vigencias_tarifarias t ON t.id=l.vigencia_id
          WHERE p.estado='EMITIDA' AND p.moneda='PEN' AND p.periodo>=v AND p.periodo<v_fin AND l.tipo='FIJO'
            AND p.personal_id=a.personal_id AND a.fecha>=t.vigente_desde
            AND (t.vigente_hasta IS NULL OR a.fecha<t.vigente_hasta)))));
  d:=jsonb_set(d,'{fecha_corte_contable}',to_jsonb(v_fin-1));
  d:=jsonb_set(d,'{ajustes}',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id',a.id,'planilla_id',a.planilla_id,'fecha_contable',a.fecha_contable,'monto',a.monto,'motivo',a.motivo)
    ORDER BY a.fecha_contable,a.id) FROM private.planilla_ajustes a JOIN private.planillas p ON p.id=a.planilla_id
    WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin),'[]'::jsonb));
  d:=jsonb_set(d,'{efectivo_egresos_transaccionales}',to_jsonb(egresos_pen));
  d:=jsonb_set(d,'{efectivo_egresos}',to_jsonb(egresos_pen+coalesce((d->>'efectivo_egresos_legacy')::numeric,0)));
  d:=jsonb_set(d,'{efectivo_recuperaciones}',to_jsonb(recuperaciones_pen));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'planillas') x
    WHERE x->>'moneda'='PEN' OR x->>'estado'='BORRADOR'),'[]'::jsonb));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(jsonb_set(x,'{fecha_contable}',
    coalesce(to_jsonb(coalesce(p.fecha_contable,(p.emitido_en AT TIME ZONE 'America/Lima')::date)),'null'::jsonb)))
    FROM jsonb_array_elements(d->'planillas') x JOIN private.planillas p ON p.id=(x->>'id')::uuid),'[]'::jsonb));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(CASE WHEN EXISTS(SELECT 1 FROM private.planilla_ajustes a
    WHERE a.planilla_id=(x->>'id')::uuid AND a.tipo='ANULACION')
    THEN jsonb_set(jsonb_set(x,'{estado}',to_jsonb('ANULADA'::text)),'{saldo}',to_jsonb(0::numeric)) ELSE x END)
    FROM jsonb_array_elements(d->'planillas') x),'[]'::jsonb));
  d:=jsonb_set(d,'{movimientos}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'movimientos') x
    WHERE x->>'legacy'='true' OR EXISTS(SELECT 1 FROM private.planillas p
      WHERE p.id=(x->>'planilla_id')::uuid AND p.moneda='PEN')),'[]'::jsonb));
  RETURN d;
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_emitir_planilla(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_emitir_planilla(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.erp_dashboard_planillas(date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_dashboard_planillas(date) TO authenticated;
COMMENT ON COLUMN private.planillas.fecha_contable IS 'Fecha contable asignada al emitir; distinta del periodo de servicio y del instante emitido_en.';
COMMIT;
