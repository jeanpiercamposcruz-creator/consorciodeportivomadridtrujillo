-- Read model for the planillas workspace and managerial reconciliation.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_dashboard_planillas(p_mes date)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v_inicio date; v_fin date; v_result jsonb;
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Consultar planillas requiere el rol ADM.';
  END IF;
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='El periodo debe ser el primer día del mes.';
  END IF;
  v_inicio := p_mes;
  v_fin := (p_mes + interval '1 month')::date;
  SELECT jsonb_build_object(
    'periodo', v_inicio,
    'devengo', coalesce((SELECT sum(p.total) FROM private.planillas p
      WHERE p.estado='EMITIDA' AND p.periodo >= v_inicio AND p.periodo < v_fin),0),
    'efectivo_egresos_transaccionales', coalesce((SELECT sum(pg.monto) FROM private.planilla_pagos pg
      WHERE pg.fecha >= v_inicio AND pg.fecha < v_fin),0),
    'efectivo_egresos_legacy', coalesce((SELECT sum(c.monto) FROM public.caja_movimientos c
      WHERE c.fecha >= v_inicio AND c.fecha < v_fin AND c.tipo='E'
        AND c.concepto='Planilla de entrenadores' AND coalesce(c.origen,'manual')='manual'),0),
    'efectivo_egresos', coalesce((SELECT sum(pg.monto) FROM private.planilla_pagos pg
      WHERE pg.fecha >= v_inicio AND pg.fecha < v_fin),0)
      + coalesce((SELECT sum(c.monto) FROM public.caja_movimientos c
      WHERE c.fecha >= v_inicio AND c.fecha < v_fin AND c.tipo='E'
        AND c.concepto='Planilla de entrenadores' AND coalesce(c.origen,'manual')='manual'),0),
    'efectivo_recuperaciones', coalesce((SELECT sum(rv.monto) FROM private.planilla_pago_reversiones rv
      WHERE rv.fecha >= v_inicio AND rv.fecha < v_fin),0),
    'efectivo_recuperaciones_legacy', coalesce((SELECT sum(c.monto) FROM public.caja_movimientos c
      JOIN public.caja_movimientos original
        ON original.id=substring(c.origen FROM length('reversion-manual:') + 1)
      WHERE c.fecha >= v_inicio AND c.fecha < v_fin AND c.tipo='I'
        AND c.origen LIKE 'reversion-manual:%' AND original.tipo='E'
        AND original.concepto='Planilla de entrenadores'
        AND coalesce(original.origen,'manual')='manual'),0),
    'saldo_periodo', coalesce((SELECT sum(p.total - coalesce(x.neto,0))
      FROM private.planillas p LEFT JOIN LATERAL (
        SELECT sum(pg.monto-coalesce(rv.monto,0)) AS neto FROM private.planilla_pagos pg
        LEFT JOIN private.planilla_pago_reversiones rv ON rv.pago_id=pg.id
        WHERE pg.planilla_id=p.id
      ) x ON true
      WHERE p.estado='EMITIDA' AND p.periodo >= v_inicio AND p.periodo < v_fin),0),
    'planillas', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',p.id,'personal_id',p.personal_id,'nombre',pe.nombres,'periodo',p.periodo,
      'estado',p.estado,'moneda',p.moneda,'devengo',p.total,'emitido_en',p.emitido_en,
      'pagado_neto',coalesce(x.neto,0),'saldo',p.total-coalesce(x.neto,0),
      'sedes',coalesce(x.sedes,'[]'::jsonb)
    ) ORDER BY pe.nombres,p.id) FROM private.planillas p
      JOIN public.personal pe ON pe.id=p.personal_id
      LEFT JOIN LATERAL (
        SELECT (SELECT sum(pg.monto-coalesce(rv.monto,0)) FROM private.planilla_pagos pg
          LEFT JOIN private.planilla_pago_reversiones rv ON rv.pago_id=pg.id
          WHERE pg.planilla_id=p.id) AS neto,
          (SELECT jsonb_agg(DISTINCT jsonb_build_object('id',l.sede_imputacion_id,'nombre',s.nombre))
            FROM private.planilla_lineas l LEFT JOIN public.sedes s ON s.id=l.sede_imputacion_id
            WHERE l.planilla_id=p.id) AS sedes
      ) x ON true
      WHERE p.periodo >= v_inicio AND p.periodo < v_fin), '[]'::jsonb),
    'movimientos', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'tipo','E','fecha',pg.fecha,'monto',pg.monto,'planilla_id',pg.planilla_id,
      'caja_id',pg.caja_movimiento_id,'pago_id',pg.id,'referencia',pg.referencia) ORDER BY pg.fecha,pg.id)
      FROM private.planilla_pagos pg WHERE pg.fecha >= v_inicio AND pg.fecha < v_fin), '[]'::jsonb)
      || coalesce((SELECT jsonb_agg(jsonb_build_object(
      'tipo','I','fecha',rv.fecha,'monto',rv.monto,'planilla_id',pg.planilla_id,
      'caja_id',rv.caja_movimiento_id,'referencia',rv.motivo) ORDER BY rv.fecha,rv.id)
      FROM private.planilla_pago_reversiones rv JOIN private.planilla_pagos pg ON pg.id=rv.pago_id
      WHERE rv.fecha >= v_inicio AND rv.fecha < v_fin), '[]'::jsonb)
      || coalesce((SELECT jsonb_agg(jsonb_build_object(
      'tipo','E','legacy',true,'fecha',c.fecha,'monto',c.monto,'planilla_id',NULL,
      'caja_id',c.id,'pago_id',NULL,'referencia',c.detalle) ORDER BY c.fecha,c.id)
      FROM public.caja_movimientos c WHERE c.fecha >= v_inicio AND c.fecha < v_fin
        AND c.tipo='E' AND c.concepto='Planilla de entrenadores'
        AND coalesce(c.origen,'manual')='manual'), '[]'::jsonb)
      || coalesce((SELECT jsonb_agg(jsonb_build_object(
      'tipo','I','legacy',true,'fecha',c.fecha,'monto',c.monto,'planilla_id',NULL,
      'caja_id',c.id,'pago_id',NULL,'referencia',c.detalle) ORDER BY c.fecha,c.id)
      FROM public.caja_movimientos c JOIN public.caja_movimientos original
        ON original.id=substring(c.origen FROM length('reversion-manual:') + 1)
      WHERE c.fecha >= v_inicio AND c.fecha < v_fin AND c.tipo='I'
        AND c.origen LIKE 'reversion-manual:%' AND original.tipo='E'
        AND original.concepto='Planilla de entrenadores'
        AND coalesce(original.origen,'manual')='manual'), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.erp_dashboard_planillas(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_dashboard_planillas(date) TO authenticated;
COMMENT ON FUNCTION public.erp_dashboard_planillas(date) IS 'Conciliación ADM: devengo por periodo de servicio, caja por fecha efectiva y saldo neto, con enlaces a planillas y movimientos.';
COMMIT;
