-- Las ventas de indumentaria tienen un ingreso de Caja inmutable.
-- Sus datos financieros/de conciliación tampoco pueden cambiarse después del
-- registro; para corregirlos se anula la venta (reversión automática) y se crea
-- una nueva. Los campos operativos de entrega/talla/camiseta siguen editables.
CREATE OR REPLACE FUNCTION public.fn_auditar_anulacion_kit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.id ~ '^QA-KIT-[0-9]{13}$'
       AND public.rol_actual() = 'ADM'
       AND OLD.estado = 'Anulada'
       AND NOT EXISTS (
         SELECT 1 FROM public.caja_movimientos c
         WHERE c.origen IN ('kit|' || OLD.id, 'reversion-kit|' || OLD.id)
       ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='No se puede borrar una venta de indumentaria; debe anularse y conservarse su auditoría de Caja.';
  END IF;

  IF OLD.estado = 'Anulada' THEN
    IF NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION USING ERRCODE='23514',
        MESSAGE='Una venta anulada no se puede modificar ni reactivar.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
     OR NEW.sede_id IS DISTINCT FROM OLD.sede_id
     OR NEW.fecha_pedido IS DISTINCT FROM OLD.fecha_pedido
     OR NEW.precio_publico IS DISTINCT FROM OLD.precio_publico
     OR NEW.costo_confeccion IS DISTINCT FROM OLD.costo_confeccion THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      MESSAGE='Los datos financieros de una venta son inmutables. Anula la venta y registra una nueva para corregirlos.';
  END IF;

  IF NEW.estado = 'Anulada' AND OLD.estado IS DISTINCT FROM NEW.estado THEN
    SELECT count(*) INTO v_count
    FROM public.caja_movimientos c
    WHERE c.origen = 'kit|' || OLD.id
      AND c.tipo = 'I'
      AND c.concepto = 'Indumentaria'
      AND c.sede_id = OLD.sede_id
      AND c.detalle = OLD.alumno_id
      AND abs(c.monto - OLD.precio_publico) < 0.01;

    IF v_count <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='23514',
        MESSAGE='No se puede anular la venta: no existe un ingreso único y conciliado en Caja.';
    END IF;

    INSERT INTO public.caja_movimientos
      (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
    VALUES
      ('REV-KIT-' || OLD.id, current_date, OLD.sede_id, 'E',
       'Reversión de indumentaria', OLD.alumno_id, OLD.precio_publico,
       'reversion-kit|' || OLD.id)
    ON CONFLICT (origen) WHERE origen LIKE 'reversion-kit|%' DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;
