-- El fallback de conciliación solo corresponde a filas que ya existían al
-- aplicar esta migración. Un número vacío, por sí solo, no identifica legacy.
CREATE TABLE IF NOT EXISTS public.kits_ventas_legacy_compat (
  kit_id text PRIMARY KEY
);
INSERT INTO public.kits_ventas_legacy_compat (kit_id)
SELECT id FROM public.kits_ventas
ON CONFLICT (kit_id) DO NOTHING;
REVOKE ALL ON public.kits_ventas_legacy_compat FROM PUBLIC, anon, authenticated;
ALTER TABLE public.kits_ventas_legacy_compat ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.kits_ventas_legacy_compat TO authenticated;
CREATE POLICY kits_ventas_legacy_compat_admin_read
  ON public.kits_ventas_legacy_compat FOR SELECT TO authenticated
  USING (public.rol_actual() = 'ADM');

-- Las escrituras pasan por INSERT .. ON CONFLICT DO UPDATE. No revalidar
-- atributos legacy cuando el UPSERT solo cambia estado u otro campo operativo;
-- las altas y cambios efectivos de prenda/talla/fechas sí se validan.
CREATE OR REPLACE FUNCTION public.fn_validar_venta_indumentaria()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.prenda IS NOT DISTINCT FROM OLD.prenda
     AND NEW.talla IS NOT DISTINCT FROM OLD.talla
     AND NEW.fecha_pedido IS NOT DISTINCT FROM OLD.fecha_pedido
     AND NEW.fecha_entrega IS NOT DISTINCT FROM OLD.fecha_entrega THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT'
     AND EXISTS (SELECT 1 FROM public.kits_ventas existing_kit WHERE existing_kit.id = NEW.id) THEN
    RETURN NEW;
  END IF;
  IF NEW.prenda NOT IN ('Kit completo', 'Polo', 'Short', 'Calcetines')
     OR NEW.talla NOT IN ('6', '8', '10', '12', '14', 'S', 'M', 'L', 'XL')
     OR NEW.fecha_pedido IS NULL
     OR (NEW.fecha_entrega IS NOT NULL AND NEW.fecha_entrega < NEW.fecha_pedido) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Prenda, talla y fechas de venta de indumentaria no son válidas.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_auditar_anulacion_kit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_count integer;
  v_legacy boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.kits_ventas_legacy_compat h WHERE h.kit_id = OLD.id)
    INTO v_legacy;
  IF TG_OP = 'DELETE' THEN
    IF OLD.id ~ '^QA-KIT-[0-9]{13}$' AND public.rol_actual() = 'ADM'
       AND OLD.estado = 'Anulada' AND NOT EXISTS (
         SELECT 1 FROM public.caja_movimientos c
         WHERE c.origen IN ('kit|' || OLD.id, 'reversion-kit|' || OLD.id)
       ) THEN RETURN OLD; END IF;
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='No se puede borrar una venta de indumentaria; debe anularse y conservarse su auditoría de Caja.';
  END IF;
  IF OLD.estado = 'Anulada' THEN
    IF NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Una venta anulada no se puede modificar ni reactivar.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.alumno_id IS DISTINCT FROM OLD.alumno_id OR NEW.sede_id IS DISTINCT FROM OLD.sede_id
     OR NEW.fecha_pedido IS DISTINCT FROM OLD.fecha_pedido OR NEW.precio_publico IS DISTINCT FROM OLD.precio_publico
     OR NEW.costo_confeccion IS DISTINCT FROM OLD.costo_confeccion THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Los datos financieros de una venta son inmutables. Anula la venta y registra una nueva para corregirlos.';
  END IF;
  IF NEW.estado = 'Anulada' AND OLD.estado IS DISTINCT FROM NEW.estado THEN
    SELECT count(*) INTO v_count FROM public.caja_movimientos c
    WHERE c.origen = 'kit|' || OLD.id AND c.tipo = 'I' AND c.concepto = 'Indumentaria'
      AND c.sede_id = OLD.sede_id AND c.detalle = OLD.alumno_id AND abs(c.monto - OLD.precio_publico) < 0.01;
    IF v_count = 0 AND v_legacy THEN
      SELECT count(*) INTO v_count FROM public.caja_movimientos c
      WHERE c.origen = 'kit|' || OLD.id AND c.tipo = 'I' AND c.concepto = 'Indumentaria'
        AND c.sede_id = OLD.sede_id AND abs(c.monto - OLD.precio_publico) < 0.01;
    END IF;
    IF v_count <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='No se puede anular la venta: no existe un ingreso único y conciliado en Caja.';
    END IF;
    INSERT INTO public.caja_movimientos (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
    VALUES ('REV-KIT-' || OLD.id, current_date, OLD.sede_id, 'E', 'Reversión de indumentaria', OLD.alumno_id, OLD.precio_publico, 'reversion-kit|' || OLD.id)
    ON CONFLICT (origen) WHERE origen LIKE 'reversion-kit|%' DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_validar_venta_indumentaria() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_auditar_anulacion_kit() FROM PUBLIC, anon, authenticated;
