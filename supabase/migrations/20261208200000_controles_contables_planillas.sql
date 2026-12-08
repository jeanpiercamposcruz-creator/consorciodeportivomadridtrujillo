-- Controles contables de planillas. Los registros emitidos y Caja permanecen
-- inmutables; anulaciones y recuperaciones se agregan como eventos enlazados.
BEGIN;

ALTER TABLE private.planillas
  ADD CONSTRAINT planillas_emitidas_solo_pen CHECK (moneda IS NULL OR moneda = 'PEN') NOT VALID;

CREATE OR REPLACE FUNCTION private.exigir_pen_nueva_vigencia()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $function$
BEGIN
  IF NEW.moneda <> 'PEN' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Las nuevas vigencias de planilla solo admiten PEN.';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER personal_vigencias_solo_pen BEFORE INSERT ON private.personal_vigencias_tarifarias
  FOR EACH ROW EXECUTE FUNCTION private.exigir_pen_nueva_vigencia();
REVOKE ALL ON FUNCTION private.exigir_pen_nueva_vigencia() FROM PUBLIC,anon,authenticated;

ALTER TABLE private.planilla_pago_reversiones
  ADD COLUMN referencia_recuperacion text
    CHECK (referencia_recuperacion IS NULL OR length(btrim(referencia_recuperacion)) BETWEEN 1 AND 120);

CREATE TABLE private.planilla_ajustes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  planilla_id uuid NOT NULL REFERENCES private.planillas(id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo = 'ANULACION'),
  fecha_contable date NOT NULL,
  monto numeric(14,2) NOT NULL CHECK (monto < 0 AND monto = round(monto,2)),
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 1 AND 240),
  creado_por uuid NOT NULL DEFAULT auth.uid(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (planilla_id, tipo)
);
ALTER TABLE private.planilla_ajustes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.planilla_ajustes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.proteger_planilla_ajuste()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Los ajustes contables son inmutables; registre un nuevo evento compensatorio.';
END;
$function$;
CREATE TRIGGER planilla_ajustes_inmutables BEFORE UPDATE OR DELETE ON private.planilla_ajustes
  FOR EACH ROW EXECUTE FUNCTION private.proteger_planilla_ajuste();
REVOKE ALL ON FUNCTION private.proteger_planilla_ajuste() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.serializar_referencia_manual_planilla()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $function$
BEGIN
  IF NEW.concepto='Planilla de entrenadores' AND NEW.tipo='E' AND coalesce(NEW.origen,'manual')='manual' AND NEW.detalle IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('planilla-referencia:'||lower(btrim(NEW.detalle)),0));
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER caja_manual_planilla_referencia_lock BEFORE INSERT ON public.caja_movimientos
  FOR EACH ROW EXECUTE FUNCTION private.serializar_referencia_manual_planilla();
REVOKE ALL ON FUNCTION private.serializar_referencia_manual_planilla() FROM PUBLIC,anon,authenticated;

-- Conserva la consulta original y extiende su contrato con los ajustes
-- contables, el saldo al cierre y el saldo actual por separado.
ALTER FUNCTION public.erp_dashboard_planillas(date) RENAME TO erp_dashboard_planillas_legacy;
CREATE FUNCTION public.erp_dashboard_planillas(p_mes date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private AS $function$
DECLARE v date; v_fin date; d jsonb; cierre numeric; actual numeric; ajuste_mes numeric;
  devengo_pen numeric; egresos_pen numeric; recuperaciones_pen numeric;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Consultar planillas requiere el rol ADM.'; END IF;
  IF p_mes IS NULL OR extract(day FROM p_mes)<>1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='El periodo debe ser el primer día del mes.'; END IF;
  v:=p_mes; v_fin:=(v+interval '1 month')::date;
  d:=public.erp_dashboard_planillas_legacy(v);
  SELECT coalesce(sum(a.monto),0) INTO ajuste_mes FROM private.planilla_ajustes a
    JOIN private.planillas p ON p.id=a.planilla_id WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin;
  SELECT coalesce(sum(p.total),0)+ajuste_mes INTO devengo_pen FROM private.planillas p
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  SELECT coalesce(sum(pg.monto),0) INTO egresos_pen FROM private.planilla_pagos pg
    JOIN private.planillas p ON p.id=pg.planilla_id WHERE p.moneda='PEN' AND pg.fecha>=v AND pg.fecha<v_fin;
  SELECT coalesce(sum(rv.monto),0) INTO recuperaciones_pen FROM private.planilla_pago_reversiones rv
    JOIN private.planilla_pagos pg ON pg.id=rv.pago_id JOIN private.planillas p ON p.id=pg.planilla_id
    WHERE p.moneda='PEN' AND rv.fecha>=v AND rv.fecha<v_fin;
  SELECT coalesce(sum(p.total + coalesce(a.ajuste,0) - coalesce(pg.neto,0)),0) INTO actual
    FROM private.planillas p
    LEFT JOIN LATERAL (SELECT sum(x.monto) ajuste FROM private.planilla_ajustes x WHERE x.planilla_id=p.id) a ON true
    LEFT JOIN LATERAL (SELECT sum(x.monto-coalesce(r.monto,0)) neto FROM private.planilla_pagos x LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id WHERE x.planilla_id=p.id) pg ON true
    WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  SELECT coalesce(sum(p.total
       + coalesce((SELECT sum(a.monto) FROM private.planilla_ajustes a WHERE a.planilla_id=p.id AND a.fecha_contable<v_fin),0)
       - coalesce((SELECT sum(x.monto-coalesce(r.monto,0)) FROM private.planilla_pagos x LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=x.id AND r.fecha<v_fin WHERE x.planilla_id=p.id AND x.fecha<v_fin),0)),0)
    INTO cierre FROM private.planillas p WHERE p.moneda='PEN' AND p.estado='EMITIDA' AND p.periodo>=v AND p.periodo<v_fin;
  d:=jsonb_set(d,'{devengo}',to_jsonb(devengo_pen));
  d:=jsonb_set(d,'{ajustes_contables}',to_jsonb(ajuste_mes));
  d:=jsonb_set(d,'{saldo_al_cierre}',to_jsonb(cierre));
  d:=jsonb_set(d,'{saldo_actual}',to_jsonb(actual));
  d:=jsonb_set(d,'{saldo_periodo}',to_jsonb(actual));
  d:=jsonb_set(d,'{formalizado}',to_jsonb(EXISTS (SELECT 1 FROM private.personal_vigencias_tarifarias t
    WHERE t.vigente_desde<v_fin AND coalesce(t.vigente_hasta,'infinity'::date)>v)));
  d:=jsonb_set(d,'{ajustes}',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id',a.id,'planilla_id',a.planilla_id,'fecha_contable',a.fecha_contable,
    'monto',a.monto,'motivo',a.motivo) ORDER BY a.fecha_contable,a.id)
    FROM private.planilla_ajustes a JOIN private.planillas p ON p.id=a.planilla_id
    WHERE p.moneda='PEN' AND a.fecha_contable>=v AND a.fecha_contable<v_fin),'[]'::jsonb));
  d:=jsonb_set(d,'{efectivo_egresos_transaccionales}',to_jsonb(egresos_pen));
  d:=jsonb_set(d,'{efectivo_egresos}',to_jsonb(egresos_pen+coalesce((d->>'efectivo_egresos_legacy')::numeric,0)));
  d:=jsonb_set(d,'{efectivo_recuperaciones}',to_jsonb(recuperaciones_pen));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'planillas') x
    WHERE x->>'moneda'='PEN' OR x->>'estado'='BORRADOR'),'[]'::jsonb));
  d:=jsonb_set(d,'{planillas}',coalesce((SELECT jsonb_agg(CASE WHEN EXISTS (SELECT 1 FROM private.planilla_ajustes a WHERE a.planilla_id=(x->>'id')::uuid AND a.tipo='ANULACION') THEN jsonb_set(jsonb_set(x,'{estado}',to_jsonb('ANULADA'::text)),'{saldo}',to_jsonb(0::numeric)) ELSE x END) FROM jsonb_array_elements(d->'planillas') x),'[]'::jsonb));
  d:=jsonb_set(d,'{movimientos}',coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(d->'movimientos') x
    WHERE x->>'legacy'='true' OR EXISTS (SELECT 1 FROM private.planillas p WHERE p.id=(x->>'planilla_id')::uuid AND p.moneda='PEN')),'[]'::jsonb));
  RETURN d;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_pagar_planilla(
  p_planilla_id uuid, p_operacion_id uuid, p_monto numeric, p_fecha date,
  p_sede_caja_id text, p_referencia text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private AS $function$
DECLARE v_planilla private.planillas%ROWTYPE; v_pago private.planilla_pagos%ROWTYPE;
  v_solicitud jsonb; v_pagado numeric; v_saldo numeric; v_caja text;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Pagar planilla requiere ADM.'; END IF;
  IF p_operacion_id IS NULL OR p_planilla_id IS NULL OR p_fecha IS NULL OR p_sede_caja_id IS NULL
     OR p_monto IS NULL OR p_monto <= 0 OR p_monto <> round(p_monto,2)
     OR p_fecha < DATE '1900-01-01' OR p_fecha > (now() AT TIME ZONE 'America/Lima')::date
     OR p_referencia IS NULL OR length(btrim(p_referencia)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Identificador, importe, fecha, sede de Caja y referencia explícitos son obligatorios.';
  END IF;
  v_solicitud := jsonb_build_object('planilla_id',p_planilla_id,'monto',p_monto,'fecha',p_fecha,'sede_caja_id',p_sede_caja_id,'referencia',btrim(p_referencia));
  PERFORM pg_advisory_xact_lock(hashtextextended('planilla-pago:'||p_operacion_id::text,0));
  SELECT * INTO v_pago FROM private.planilla_pagos WHERE id=p_operacion_id;
  IF FOUND THEN
    IF v_pago.solicitud IS DISTINCT FROM v_solicitud THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La clave idempotente ya se usó con otro contenido.'; END IF;
    RETURN jsonb_build_object('pago_id',v_pago.id,'planilla_id',v_pago.planilla_id,'monto',v_pago.monto,'caja_id',v_pago.caja_movimiento_id,'repetido',true);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('planilla-referencia:'||lower(btrim(p_referencia)),0));
  IF EXISTS (SELECT 1 FROM private.planilla_pagos p WHERE lower(btrim(p.referencia))=lower(btrim(p_referencia))) THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La referencia de desembolso ya fue utilizada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caja_movimientos c WHERE c.concepto='Planilla de entrenadores'
      AND c.tipo='E' AND coalesce(c.origen,'manual')='manual' AND lower(btrim(c.detalle))=lower(btrim(p_referencia))) THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La referencia ya está protegida por un pago manual legado de Caja.';
  END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND OR v_planilla.estado <> 'EMITIDA' OR v_planilla.moneda <> 'PEN' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='Solo se pagan planillas emitidas en PEN.'; END IF;
  IF p_fecha < (v_planilla.emitido_en AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='La fecha efectiva de pago no puede preceder a la emisión.';
  END IF;
  IF EXISTS (SELECT 1 FROM private.planilla_ajustes a WHERE a.planilla_id=p_planilla_id AND a.tipo='ANULACION') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='No se puede pagar una planilla anulada.';
  END IF;
  SELECT coalesce(sum(p.monto-coalesce(r.monto,0)),0) INTO v_pagado FROM private.planilla_pagos p LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=p.id WHERE p.planilla_id=p_planilla_id;
  v_saldo := v_planilla.total-v_pagado;
  IF p_monto > v_saldo THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='El pago supera el saldo pendiente de la planilla.'; END IF;
  v_caja := p_operacion_id::text;
  INSERT INTO private.planilla_pagos(id,planilla_id,monto,fecha,sede_caja_id,referencia,solicitud,caja_movimiento_id)
    VALUES(p_operacion_id,p_planilla_id,p_monto,p_fecha,p_sede_caja_id,btrim(p_referencia),v_solicitud,v_caja);
  INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
    VALUES(v_caja,p_fecha,p_sede_caja_id,'E','Planilla de entrenadores',left('Planilla '||p_planilla_id||' / '||btrim(p_referencia),120),p_monto,'planilla-pago:'||p_operacion_id);
  RETURN jsonb_build_object('pago_id',p_operacion_id,'planilla_id',p_planilla_id,'monto',p_monto,'caja_id',v_caja,'saldo',v_saldo-p_monto,'repetido',false);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La referencia de desembolso ya fue utilizada.';
END;
$function$;

-- Nueva firma obligatoria: registra la evidencia de recuperación efectiva.
DROP FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text);
CREATE FUNCTION public.erp_revertir_pago_planilla(
  p_pago_id uuid, p_operacion_id uuid, p_fecha date, p_motivo text,
  p_referencia_recuperacion text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private AS $function$
DECLARE v_pago private.planilla_pagos%ROWTYPE; v_rev private.planilla_pago_reversiones%ROWTYPE;
  v_planilla private.planillas%ROWTYPE; v_solicitud jsonb; v_caja text; v_pagado numeric;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Revertir pago de planilla requiere ADM.'; END IF;
  IF p_pago_id IS NULL OR p_operacion_id IS NULL OR p_fecha IS NULL OR p_motivo IS NULL
     OR length(btrim(p_motivo)) NOT BETWEEN 1 AND 120 OR p_referencia_recuperacion IS NULL
     OR length(btrim(p_referencia_recuperacion)) NOT BETWEEN 1 AND 120
     OR p_fecha < DATE '1900-01-01' OR p_fecha > (now() AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='La devolución exige pago original, fecha efectiva, motivo y referencia de recuperación.';
  END IF;
  v_solicitud := jsonb_build_object('pago_id',p_pago_id,'fecha',p_fecha,'motivo',btrim(p_motivo),'referencia_recuperacion',btrim(p_referencia_recuperacion));
  PERFORM pg_advisory_xact_lock(hashtextextended('planilla-reversion:'||p_operacion_id::text,0));
  SELECT * INTO v_rev FROM private.planilla_pago_reversiones WHERE id=p_operacion_id;
  IF FOUND THEN
    IF v_rev.solicitud IS DISTINCT FROM v_solicitud THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La clave idempotente ya se usó con otro contenido.'; END IF;
    RETURN jsonb_build_object('reversion_id',v_rev.id,'pago_id',v_rev.pago_id,'monto',v_rev.monto,'caja_id',v_rev.caja_movimiento_id,'repetido',true);
  END IF;
  SELECT * INTO v_pago FROM private.planilla_pagos WHERE id=p_pago_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='No existe el pago de planilla original.'; END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=v_pago.planilla_id FOR UPDATE;
  IF v_planilla.moneda <> 'PEN' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Solo se revierten pagos de planillas en PEN.'; END IF;
  IF p_fecha < v_pago.fecha THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='La devolución no puede preceder al pago original.'; END IF;
  v_caja:=p_operacion_id::text;
  INSERT INTO private.planilla_pago_reversiones(id,pago_id,monto,fecha,motivo,solicitud,caja_movimiento_id,referencia_recuperacion)
    VALUES(p_operacion_id,p_pago_id,v_pago.monto,p_fecha,btrim(p_motivo),v_solicitud,v_caja,btrim(p_referencia_recuperacion));
  INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
    VALUES(v_caja,p_fecha,v_pago.sede_caja_id,'I','Otros',left('Recuperación planilla '||v_pago.planilla_id||' / '||btrim(p_referencia_recuperacion),120),v_pago.monto,'planilla-reversion:'||p_operacion_id);
  SELECT coalesce(sum(p.monto-coalesce(r.monto,0)),0) INTO v_pagado FROM private.planilla_pagos p LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=p.id WHERE p.planilla_id=v_pago.planilla_id;
  RETURN jsonb_build_object('reversion_id',p_operacion_id,'pago_id',p_pago_id,'planilla_id',v_pago.planilla_id,'monto',v_pago.monto,'caja_id',v_caja,'saldo',v_planilla.total-v_pagado,'repetido',false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_anular_planilla(p_planilla_id uuid,p_fecha_contable date,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $function$
DECLARE p private.planillas%ROWTYPE; v_pagado numeric; v_ajuste uuid;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Anular planilla requiere ADM.'; END IF;
  IF p_fecha_contable IS NULL OR p_fecha_contable < DATE '1900-01-01' OR p_motivo IS NULL OR length(btrim(p_motivo)) NOT BETWEEN 1 AND 240
    OR p_fecha_contable > (now() AT TIME ZONE 'America/Lima')::date THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Fecha contable y motivo explícitos son obligatorios.'; END IF;
  SELECT * INTO p FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND OR p.estado <> 'EMITIDA' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Solo se anulan planillas emitidas.'; END IF;
  IF p.moneda <> 'PEN' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Solo se anulan planillas nuevas en PEN.'; END IF;
  IF p_fecha_contable < (p.emitido_en AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='El ajuste contable no puede preceder a la emisión original.';
  END IF;
  SELECT coalesce(sum(pg.monto-coalesce(rv.monto,0)),0) INTO v_pagado FROM private.planilla_pagos pg LEFT JOIN private.planilla_pago_reversiones rv ON rv.pago_id=pg.id WHERE pg.planilla_id=p.id;
  IF v_pagado <> 0 THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La anulación requiere que todos los pagos estén recuperados mediante devoluciones efectivas con evidencia.'; END IF;
  INSERT INTO private.planilla_ajustes(planilla_id,tipo,fecha_contable,monto,motivo) VALUES(p.id,'ANULACION',p_fecha_contable,-p.total,btrim(p_motivo)) RETURNING id INTO v_ajuste;
  RETURN jsonb_build_object('ajuste_id',v_ajuste,'planilla_id',p.id,'monto',-p.total,'fecha_contable',p_fecha_contable,'estado','ANULADA');
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.erp_anular_planilla(uuid,date,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_anular_planilla(uuid,date,text) TO authenticated;
REVOKE ALL ON FUNCTION public.erp_dashboard_planillas(date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_dashboard_planillas(date) TO authenticated;
REVOKE ALL ON FUNCTION public.erp_dashboard_planillas_legacy(date) FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE private.planilla_ajustes IS 'Ajustes contables compensatorios; no modifica ni elimina emisiones o movimientos históricos.';
COMMENT ON FUNCTION public.erp_anular_planilla(uuid,date,text) IS 'Anula planillas mediante ajuste compensatorio en fecha contable y exige recuperar íntegramente los pagos.';
COMMIT;
