-- Un reintento después de perder la respuesta HTTP debe ser inocuo.
-- Solo se acepta el conflicto por id si la fila existente contiene exactamente
-- los valores enviados; una operación distinta sigue fallando con 23505.
CREATE OR REPLACE FUNCTION public.erp_persistir_lote(p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_item jsonb;
  v_insert_item jsonb;
  v_name text;
  v_insert jsonb;
  v_update jsonb;
  v_delete jsonb;
  v_set text;
  v_rel regclass;
  v_ids text[];
  v_coincide boolean;
  v_insertadas integer;
BEGIN
  IF (SELECT public.rol_actual()) IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Solo un administrador puede persistir el lote ERP.';
  END IF;
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'El lote ERP debe ser un arreglo JSON.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload) WITH ORDINALITY ORDER BY ordinality LOOP
    v_name := v_item->>'name';
    IF v_name IS NULL OR v_name <> ALL(array[
      'centros_costo','sedes','deportes','contratos_alquiler','personal',
      'personal_sedes','personal_certificaciones','horarios','horario_profesores',
      'alumnos','cronograma_cuotas','asistencias','kits_ventas','caja_movimientos','ajustes'
    ]) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Tabla no autorizada en lote ERP.';
    END IF;
    v_insert := coalesce(v_item->'insert', '[]'::jsonb);
    v_update := coalesce(v_item->'update', '[]'::jsonb);
    v_delete := coalesce(v_item->'delete', '[]'::jsonb);
    IF jsonb_typeof(v_insert) IS DISTINCT FROM 'array'
       OR jsonb_typeof(v_update) IS DISTINCT FROM 'array'
       OR jsonb_typeof(v_delete) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Cada operación del lote debe ser un arreglo JSON.';
    END IF;
    v_rel := to_regclass(format('public.%I', v_name));
    IF v_rel IS NULL THEN
      IF jsonb_array_length(v_insert) > 0 OR jsonb_array_length(v_update) > 0 OR jsonb_array_length(v_delete) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = '42P01', MESSAGE = format('No existe la tabla ERP %s.', v_name);
      END IF;
      CONTINUE;
    END IF;

    IF v_name = 'kits_ventas'
       OR (v_name = 'caja_movimientos'
           AND jsonb_array_length(v_insert) > 0
           AND NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements(v_insert) AS candidate
             WHERE coalesce(candidate->>'origen', '') NOT LIKE 'kit|%'
           )) THEN
      FOR v_insert_item IN SELECT value FROM jsonb_array_elements(v_insert) LOOP
        EXECUTE format(
          'INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(NULL::public.%I, $1) ON CONFLICT (id) DO NOTHING',
          v_name, v_name
        ) USING jsonb_build_array(v_insert_item);
        GET DIAGNOSTICS v_insertadas = ROW_COUNT;
        IF v_insertadas = 0 THEN
          EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM public.%I AS existing WHERE existing.id = $1 AND to_jsonb(existing) @> $2)',
            v_name
          ) INTO v_coincide USING v_insert_item->>'id', v_insert_item;
          IF NOT v_coincide THEN
            RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = format('La operación %s ya corresponde a otra fila.', v_insert_item->>'id');
          END IF;
        END IF;
      END LOOP;
    ELSIF jsonb_array_length(v_insert) > 0 THEN
      EXECUTE format(
        'INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(NULL::public.%I, $1)',
        v_name, v_name
      ) USING v_insert;
    END IF;

    IF jsonb_array_length(v_update) > 0 THEN
      SELECT string_agg(format('%I = EXCLUDED.%I', a.attname, a.attname), ',') INTO v_set
      FROM pg_attribute a
      WHERE a.attrelid = v_rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> 'id';
      IF v_set IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = format('La tabla %s no tiene columnas actualizables.', v_name);
      END IF;
      EXECUTE format(
        'INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(NULL::public.%I, $1) ON CONFLICT (id) DO UPDATE SET %s',
        v_name, v_name, v_set
      ) USING v_update;
    END IF;
  END LOOP;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload) WITH ORDINALITY ORDER BY ordinality DESC LOOP
    v_name := v_item->>'name';
    v_delete := coalesce(v_item->'delete', '[]'::jsonb);
    IF jsonb_array_length(v_delete) > 0 THEN
      SELECT array_agg(value) INTO v_ids FROM jsonb_array_elements_text(v_delete) AS x(value);
      EXECUTE format('DELETE FROM public.%I WHERE id = ANY($1)', v_name) USING v_ids;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_persistir_lote(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erp_persistir_lote(jsonb) TO authenticated;

-- NOT VALID mantiene los datos antiguos, pero un CHECK se vuelve a evaluar en
-- cualquier UPDATE, incluso si solo cambia estado. Sustituirlos por un trigger
-- acotado a las columnas de negocio permite anular una fila legacy intacta y
-- sigue validando altas y correcciones nuevas.
ALTER TABLE public.kits_ventas
  DROP CONSTRAINT IF EXISTS kits_ventas_prenda_valida_check,
  DROP CONSTRAINT IF EXISTS kits_ventas_talla_valida_check,
  DROP CONSTRAINT IF EXISTS kits_ventas_fechas_validas_check;

CREATE OR REPLACE FUNCTION public.fn_validar_venta_indumentaria()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.prenda NOT IN ('Kit completo', 'Polo', 'Short', 'Calcetines')
     OR NEW.talla NOT IN ('6', '8', '10', '12', '14', 'S', 'M', 'L', 'XL')
     OR NEW.fecha_pedido IS NULL
     OR (NEW.fecha_entrega IS NOT NULL AND NEW.fecha_entrega < NEW.fecha_pedido) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Prenda, talla y fechas de venta de indumentaria no son válidas.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_venta_indumentaria ON public.kits_ventas;
CREATE TRIGGER trg_validar_venta_indumentaria
BEFORE INSERT OR UPDATE OF prenda, talla, fecha_pedido, fecha_entrega ON public.kits_ventas
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_venta_indumentaria();
REVOKE ALL ON FUNCTION public.fn_validar_venta_indumentaria() FROM PUBLIC, anon, authenticated;

-- Filas históricas pueden carecer de detalle/algunos valores de UI. La
-- conciliación estricta sigue gobernando ventas nuevas; el fallback solo se
-- activa si la venta conserva una señal legacy y sigue exigiendo origen, sede,
-- concepto, tipo e importe únicos.
CREATE OR REPLACE FUNCTION public.fn_auditar_anulacion_kit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_count integer;
  v_legacy boolean := OLD.numero IS NULL OR btrim(OLD.numero) = ''
    OR OLD.fecha_pedido IS NULL
    OR OLD.prenda NOT IN ('Kit completo', 'Polo', 'Short', 'Calcetines')
    OR OLD.talla NOT IN ('6', '8', '10', '12', '14', 'S', 'M', 'L', 'XL');
BEGIN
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

REVOKE ALL ON FUNCTION public.fn_auditar_anulacion_kit() FROM PUBLIC, anon, authenticated;
