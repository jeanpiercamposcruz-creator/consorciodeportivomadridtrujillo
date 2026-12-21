-- Pagos y devoluciones nuevas de planilla. Las emisiones y movimientos legacy
-- permanecen intactos; este ledger solo se usa por las RPC dedicadas.
BEGIN;

CREATE TABLE private.planilla_pagos (
  id uuid PRIMARY KEY,
  planilla_id uuid NOT NULL REFERENCES private.planillas(id) ON DELETE RESTRICT,
  monto numeric(14,2) NOT NULL CHECK (monto > 0 AND monto = round(monto, 2)),
  fecha date NOT NULL,
  sede_caja_id text NOT NULL,
  referencia text NOT NULL CHECK (length(btrim(referencia)) BETWEEN 1 AND 120),
  solicitud jsonb NOT NULL,
  caja_movimiento_id text NOT NULL UNIQUE REFERENCES public.caja_movimientos(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  creado_por uuid NOT NULL DEFAULT auth.uid(),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX planilla_pagos_planilla_idx ON private.planilla_pagos(planilla_id);

CREATE TABLE private.planilla_pago_reversiones (
  id uuid PRIMARY KEY,
  pago_id uuid NOT NULL UNIQUE REFERENCES private.planilla_pagos(id) ON DELETE RESTRICT,
  monto numeric(14,2) NOT NULL CHECK (monto > 0 AND monto = round(monto, 2)),
  fecha date NOT NULL,
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 1 AND 120),
  solicitud jsonb NOT NULL,
  caja_movimiento_id text NOT NULL UNIQUE REFERENCES public.caja_movimientos(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  creado_por uuid NOT NULL DEFAULT auth.uid(),
  creado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.planilla_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.planilla_pago_reversiones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.planilla_pagos, private.planilla_pago_reversiones FROM PUBLIC, anon, authenticated;

-- Caja solo permite una escritura de planilla cuando el evento correspondiente
-- ya existe en el ledger privado; las llamadas manuales no pueden falsificarlo.
CREATE OR REPLACE FUNCTION public.fn_validar_caja_manual()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  original public.caja_movimientos%ROWTYPE;
  revertido numeric;
BEGIN
  IF NEW.tipo IS NULL OR NEW.concepto IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Caja requiere tipo y concepto.';
  END IF;
  IF NEW.concepto = 'Planilla de entrenadores' AND NEW.origen LIKE 'planilla-pago:%' THEN
    IF NEW.tipo <> 'E' OR NOT EXISTS (
      SELECT 1 FROM private.planilla_pagos p WHERE p.id::text = substring(NEW.origen FROM 15)
        AND p.caja_movimiento_id = NEW.id AND p.monto = NEW.monto
        AND p.sede_caja_id = NEW.sede_id AND p.fecha = NEW.fecha
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El egreso de planilla debe corresponder a un pago transaccional pendiente.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.concepto = 'Otros' AND NEW.origen LIKE 'planilla-reversion:%' THEN
    IF NEW.tipo <> 'I' OR NOT EXISTS (
      SELECT 1 FROM private.planilla_pago_reversiones r
      JOIN private.planilla_pagos p ON p.id = r.pago_id
      WHERE r.id::text = substring(NEW.origen FROM 20) AND r.caja_movimiento_id = NEW.id
        AND r.monto = NEW.monto AND r.fecha = NEW.fecha AND p.sede_caja_id = NEW.sede_id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La recuperación debe corresponder a una reversión transaccional pendiente.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.concepto IN ('Otros', 'Pago de alquiler', 'Planilla de entrenadores', 'Compras')
     OR coalesce(NEW.origen, '') LIKE 'reversion-manual:%' OR NEW.origen = 'manual' THEN
    IF NEW.id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       OR NEW.fecha IS NULL OR NEW.fecha NOT BETWEEN DATE '1900-01-01' AND (now() AT TIME ZONE 'America/Lima')::date
       OR NEW.sede_id IS NULL OR NEW.tipo NOT IN ('I','E')
       OR NEW.monto IS NULL OR NEW.monto <= 0 OR NEW.monto > 99999
       OR NEW.monto <> round(NEW.monto, 2) OR length(coalesce(NEW.detalle,'')) > 120 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Importe, fecha, sede o datos inválidos para el movimiento manual.';
    END IF;
    IF NEW.origen = 'manual' AND (NEW.concepto = 'Otros' OR (NEW.tipo = 'E' AND NEW.concepto IN ('Pago de alquiler','Planilla de entrenadores','Compras'))) THEN
      RETURN NEW;
    END IF;
    IF NEW.origen IS NULL OR NEW.origen NOT LIKE 'reversion-manual:%' OR NEW.concepto <> 'Otros' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El movimiento manual requiere un origen y concepto válidos.';
    END IF;
    SELECT * INTO original FROM public.caja_movimientos WHERE id = substring(NEW.origen FROM length('reversion-manual:') + 1) FOR UPDATE;
    IF NOT FOUND OR original.tipo NOT IN ('I','E') OR original.monto <= 0 OR NEW.fecha < original.fecha
       OR NEW.sede_id IS DISTINCT FROM original.sede_id OR NEW.tipo = original.tipo
       OR NEW.detalle IS DISTINCT FROM original.detalle OR coalesce(original.origen,'manual') <> 'manual'
       OR original.concepto NOT IN ('Otros','Pago de alquiler','Planilla de entrenadores','Compras') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La reversión debe corresponder al movimiento manual original de la misma sede.';
    END IF;
    SELECT coalesce(sum(monto),0) INTO revertido FROM public.caja_movimientos WHERE origen = NEW.origen;
    IF revertido + NEW.monto > original.monto THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La reversión supera el saldo del movimiento manual.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_pagar_planilla(
  p_planilla_id uuid, p_operacion_id uuid, p_monto numeric, p_fecha date,
  p_sede_caja_id text, p_referencia text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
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
  SELECT * INTO v_planilla FROM private.planillas WHERE id=p_planilla_id FOR UPDATE;
  IF NOT FOUND OR v_planilla.estado <> 'EMITIDA' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='Solo se pagan planillas emitidas.'; END IF;
  SELECT coalesce(sum(p.monto - coalesce(r.monto,0)),0) INTO v_pagado
  FROM private.planilla_pagos p LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=p.id WHERE p.planilla_id=p_planilla_id;
  v_saldo := v_planilla.total - v_pagado;
  IF p_monto > v_saldo THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='El pago supera el saldo pendiente de la planilla.'; END IF;
  v_caja := p_operacion_id::text;
  INSERT INTO private.planilla_pagos(id,planilla_id,monto,fecha,sede_caja_id,referencia,solicitud,caja_movimiento_id)
    VALUES(p_operacion_id,p_planilla_id,p_monto,p_fecha,p_sede_caja_id,btrim(p_referencia),v_solicitud,v_caja);
  INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
    VALUES(v_caja,p_fecha,p_sede_caja_id,'E','Planilla de entrenadores',left('Planilla '||p_planilla_id||' / '||btrim(p_referencia),120),p_monto,'planilla-pago:'||p_operacion_id);
  RETURN jsonb_build_object('pago_id',p_operacion_id,'planilla_id',p_planilla_id,'monto',p_monto,'caja_id',v_caja,'saldo',v_saldo-p_monto,'repetido',false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.erp_revertir_pago_planilla(
  p_pago_id uuid, p_operacion_id uuid, p_fecha date, p_motivo text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v_pago private.planilla_pagos%ROWTYPE; v_reversion private.planilla_pago_reversiones%ROWTYPE;
  v_planilla private.planillas%ROWTYPE; v_solicitud jsonb; v_caja text; v_pagado numeric; v_saldo numeric;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Revertir pago de planilla requiere ADM.'; END IF;
  IF p_pago_id IS NULL OR p_operacion_id IS NULL OR p_fecha IS NULL OR p_fecha < DATE '1900-01-01'
     OR p_fecha > (now() AT TIME ZONE 'America/Lima')::date OR p_motivo IS NULL
     OR length(btrim(p_motivo)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Pago original, clave idempotente, fecha efectiva y motivo explícitos son obligatorios.';
  END IF;
  v_solicitud := jsonb_build_object('pago_id',p_pago_id,'fecha',p_fecha,'motivo',btrim(p_motivo));
  PERFORM pg_advisory_xact_lock(hashtextextended('planilla-reversion:'||p_operacion_id::text,0));
  SELECT * INTO v_reversion FROM private.planilla_pago_reversiones WHERE id=p_operacion_id;
  IF FOUND THEN
    IF v_reversion.solicitud IS DISTINCT FROM v_solicitud THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='La clave idempotente ya se usó con otro contenido.'; END IF;
    RETURN jsonb_build_object('reversion_id',v_reversion.id,'pago_id',v_reversion.pago_id,'monto',v_reversion.monto,'caja_id',v_reversion.caja_movimiento_id,'repetido',true);
  END IF;
  SELECT * INTO v_pago FROM private.planilla_pagos WHERE id=p_pago_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='No existe el pago de planilla original.'; END IF;
  SELECT * INTO v_planilla FROM private.planillas WHERE id=v_pago.planilla_id FOR UPDATE;
  IF p_fecha < v_pago.fecha THEN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='La devolución no puede preceder al pago original.'; END IF;
  v_caja := p_operacion_id::text;
  INSERT INTO private.planilla_pago_reversiones(id,pago_id,monto,fecha,motivo,solicitud,caja_movimiento_id)
    VALUES(p_operacion_id,p_pago_id,v_pago.monto,p_fecha,btrim(p_motivo),v_solicitud,v_caja);
  INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
    VALUES(v_caja,p_fecha,v_pago.sede_caja_id,'I','Otros',left('Devolución planilla '||v_pago.planilla_id||' / pago '||p_pago_id||' / '||btrim(p_motivo),120),v_pago.monto,'planilla-reversion:'||p_operacion_id);
  SELECT coalesce(sum(p.monto-coalesce(r.monto,0)),0) INTO v_pagado FROM private.planilla_pagos p
    LEFT JOIN private.planilla_pago_reversiones r ON r.pago_id=p.id WHERE p.planilla_id=v_pago.planilla_id;
  v_saldo := v_planilla.total-v_pagado;
  RETURN jsonb_build_object('reversion_id',p_operacion_id,'pago_id',p_pago_id,'planilla_id',v_pago.planilla_id,'monto',v_pago.monto,'caja_id',v_caja,'saldo',v_saldo,'repetido',false);
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text) TO authenticated;
COMMENT ON FUNCTION public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text) IS 'Confirma un pago parcial o total de planilla con idempotencia por operación, límite de saldo y egreso de Caja atómico.';
COMMENT ON FUNCTION public.erp_revertir_pago_planilla(uuid,uuid,date,text) IS 'Registra la devolución íntegra de un pago de planilla y su ingreso de Caja enlazado, de forma atómica.';
COMMIT;
