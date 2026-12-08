-- Ronda 5C-1: referencias entre Caja manual/transaccional, saldos acumulados,
-- transición legacy por entrenador y anulaciones con fecha efectiva.
BEGIN;

CREATE OR REPLACE FUNCTION private.serializar_referencia_manual_planilla()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $function$
BEGIN
  IF NEW.concepto='Planilla de entrenadores' AND NEW.tipo='E'
     AND coalesce(NEW.origen,'manual')='manual' AND NEW.detalle IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('planilla-referencia:'||lower(btrim(NEW.detalle)),0));
    IF EXISTS (SELECT 1 FROM private.planilla_pagos p
      WHERE lower(btrim(p.referencia))=lower(btrim(NEW.detalle))) THEN
      RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La referencia ya está protegida por un pago transaccional de planilla.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.serializar_referencia_manual_planilla() FROM PUBLIC,anon,authenticated;

ALTER TABLE private.planilla_ajustes DROP CONSTRAINT planilla_ajustes_monto_check;
ALTER TABLE private.planilla_ajustes ADD CONSTRAINT planilla_ajustes_monto_check
  CHECK (monto <= 0 AND monto = round(monto,2));

CREATE OR REPLACE FUNCTION public.erp_anular_planilla(p_planilla_id uuid,p_fecha_contable date,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $function$
DECLARE p private.planillas%ROWTYPE; v_pagado numeric; v_ultima_recuperacion date; v_ajuste uuid;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Anular planilla requiere ADM.'; END IF;
  IF p_fecha_contable IS NULL OR p_fecha_contable < DATE '1900-01-01' OR p_motivo IS NULL OR length(btrim(p_motivo)) NOT BETWEEN 1 AND 240
    OR p_fecha_contable > (now() AT TIME ZONE 'America/Lima')::date THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Fecha contable y motivo explícitos son obligatorios.'; END IF;
  SELECT * INTO p FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND OR p.estado <> 'EMITIDA' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Solo se anulan planillas emitidas.'; END IF;
  IF p.moneda <> 'PEN' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Solo se anulan planillas nuevas en PEN.'; END IF;
  SELECT coalesce(sum(pg.monto-coalesce(rv.monto,0)),0),max(rv.fecha)
    INTO v_pagado,v_ultima_recuperacion
    FROM private.planilla_pagos pg LEFT JOIN private.planilla_pago_reversiones rv ON rv.pago_id=pg.id
    WHERE pg.planilla_id=p.id;
  IF v_pagado <> 0 THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La anulación requiere que todos los pagos estén recuperados mediante devoluciones efectivas con evidencia.'; END IF;
  IF v_ultima_recuperacion IS NOT NULL AND p_fecha_contable < v_ultima_recuperacion THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='La fecha contable no puede preceder a la recuperación efectiva del último pago.';
  END IF;
  IF EXISTS (SELECT 1 FROM private.planilla_ajustes WHERE planilla_id=p.id AND tipo='ANULACION') THEN
    RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La planilla ya fue anulada; no se duplica el ajuste contable.';
  END IF;
  IF p_fecha_contable < (p.emitido_en AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='El ajuste contable no puede preceder a la emisión original.';
  END IF;
  INSERT INTO private.planilla_ajustes(planilla_id,tipo,fecha_contable,monto,motivo)
    VALUES(p.id,'ANULACION',p_fecha_contable,-p.total,btrim(p_motivo)) RETURNING id INTO v_ajuste;
  RETURN jsonb_build_object('ajuste_id',v_ajuste,'planilla_id',p.id,'monto',-p.total,'fecha_contable',p_fecha_contable,'estado','ANULADA');
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_dashboard_planillas(p_mes date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $function$
DECLARE v date; v_fin date; d jsonb; cierre numeric; actual numeric; saldo_periodo numeric; ajuste_mes numeric;
  devengo_pen numeric; egresos_pen numeric; recuperaciones_pen numeric;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Consultar planillas requiere el rol ADM.'; END IF;
  IF p_mes IS NULL OR extract(day FROM p_mes)<>1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='El periodo debe ser el primer día de mes.'; END IF;
  v:=p_mes; v_fin:=(v+interval '1 month')::date;
  d:=public.erp_dashboard_planillas_legacy(v);
  SELECT coalesce(sum(a.monto),0) INTO ajuste_mes FROM private.planilla_ajustes a JOIN private.planillas p ON p.id=a.planilla_id
    WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin;
  SELECT coalesce(sum(p.total),0)+ajuste_mes INTO devengo_pen FROM private.planillas p
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  SELECT coalesce(sum(pg.monto),0) INTO egresos_pen FROM private.planilla_pagos pg JOIN private.planillas p ON p.id=pg.planilla_id
    WHERE p.moneda='PEN' AND pg.fecha>=v AND pg.fecha<v_fin;
  SELECT coalesce(sum(rv.monto),0) INTO recuperaciones_pen FROM private.planilla_pago_reversiones rv JOIN private.planilla_pagos pg ON pg.id=rv.pago_id
    JOIN private.planillas p ON p.id=pg.planilla_id WHERE p.moneda='PEN' AND rv.fecha>=v AND rv.fecha<v_fin;
  SELECT coalesce(sum(p.total+coalesce(a.ajuste,0)-coalesce(pg.neto,0)),0) INTO saldo_periodo FROM private.planillas p
    LEFT JOIN LATERAL (SELECT sum(x.monto) ajuste FROM private.planilla_ajustes x WHERE x.planilla_id=p.id) a ON true
    LEFT JOIN LATERAL (SELECT sum(x.monto-coalesce(r.monto,0)) neto FROM private.planilla_pagos x LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id WHERE x.planilla_id=p.id) pg ON true
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  SELECT coalesce(sum(p.total
    +coalesce((SELECT sum(a.monto) FROM private.planilla_ajustes a WHERE a.planilla_id=p.id AND a.fecha_contable<v_fin),0)
    -coalesce((SELECT sum(x.monto-coalesce(r.monto,0)) FROM private.planilla_pagos x LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id AND r.fecha<v_fin WHERE x.planilla_id=p.id AND x.fecha<v_fin),0)),0)
    INTO cierre FROM private.planillas p WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo<v_fin;
  SELECT coalesce(sum(p.total+coalesce(a.ajuste,0)-coalesce(pg.neto,0)),0) INTO actual FROM private.planillas p
    LEFT JOIN LATERAL (SELECT sum(x.monto) ajuste FROM private.planilla_ajustes x WHERE x.planilla_id=p.id) a ON true
    LEFT JOIN LATERAL (SELECT sum(x.monto-coalesce(r.monto,0)) neto FROM private.planilla_pagos x LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id WHERE x.planilla_id=p.id) pg ON true
    WHERE p.moneda='PEN' AND p.estado='EMITIDA';
  d:=jsonb_set(d,'{devengo}',to_jsonb(devengo_pen));
  d:=jsonb_set(d,'{ajustes_contables}',to_jsonb(ajuste_mes));
  d:=jsonb_set(d,'{saldo_periodo}',to_jsonb(saldo_periodo));
  d:=jsonb_set(d,'{saldo_al_cierre}',to_jsonb(cierre));
  d:=jsonb_set(d,'{saldo_actual}',to_jsonb(actual));
  d:=jsonb_set(d,'{entrenadores_formalizados}',coalesce((SELECT jsonb_agg(DISTINCT t.personal_id ORDER BY t.personal_id)
    FROM private.personal_vigencias_tarifarias t WHERE t.vigente_desde<v_fin AND coalesce(t.vigente_hasta,'infinity'::date)>v),'[]'::jsonb));
  d:=jsonb_set(d,'{formalizado}',to_jsonb(EXISTS(SELECT 1 FROM private.personal_vigencias_tarifarias t WHERE t.vigente_desde<v_fin AND coalesce(t.vigente_hasta,'infinity'::date)>v)));
  d:=jsonb_set(d,'{ajustes}',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'planilla_id',a.planilla_id,'fecha_contable',a.fecha_contable,'monto',a.monto,'motivo',a.motivo) ORDER BY a.fecha_contable,a.id)
    FROM private.planilla_ajustes a JOIN private.planillas p ON p.id=a.planilla_id WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin),'[]'::jsonb));
  d:=jsonb_set(d,'{efectivo_egresos_transaccionales}',to_jsonb(egresos_pen));
  d:=jsonb_set(d,'{efectivo_egresos}',to_jsonb(egresos_pen+coalesce((d->>'efectivo_egresos_legacy')::numeric,0)));
  d:=jsonb_set(d,'{efectivo_recuperaciones}',to_jsonb(recuperaciones_pen));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'planillas') x WHERE x->>'moneda'='PEN' OR x->>'estado'='BORRADOR'),'[]'::jsonb));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(CASE WHEN EXISTS(SELECT 1 FROM private.planilla_ajustes a WHERE a.planilla_id=(x->>'id')::uuid) THEN jsonb_set(jsonb_set(x,'{estado}',to_jsonb('ANULADA'::text)),'{saldo}',to_jsonb(0::numeric)) ELSE x END) FROM jsonb_array_elements(d->'planillas') x),'[]'::jsonb));
  d:=jsonb_set(d,'{movimientos}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'movimientos') x WHERE x->>'legacy'='true' OR EXISTS(SELECT 1 FROM private.planillas p WHERE p.id=(x->>'planilla_id')::uuid AND p.moneda='PEN')),'[]'::jsonb));
  RETURN d;
END;
$function$;
REVOKE ALL ON FUNCTION public.erp_anular_planilla(uuid,date,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_anular_planilla(uuid,date,text) TO authenticated;
REVOKE ALL ON FUNCTION public.erp_dashboard_planillas(date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_dashboard_planillas(date) TO authenticated;
COMMIT;
