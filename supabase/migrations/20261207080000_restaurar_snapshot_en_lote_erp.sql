-- La migración de idempotencia debe conservar el control de concurrencia
-- financiera de alumnos. Un snapshot ausente/obsoleto es conflicto de negocio
-- (PT409), antes de que los triggers de cuotas validen el lote.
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
  v_row jsonb;
  v_actual_finanzas jsonb;
  v_esperado_finanzas jsonb;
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

    IF v_name = 'alumnos' AND jsonb_array_length(v_update) > 0 THEN
      FOR v_row IN SELECT value FROM jsonb_array_elements(v_update) LOOP
        IF jsonb_typeof(v_row) IS DISTINCT FROM 'object'
           OR nullif(v_row->>'id', '') IS NULL
           OR NOT (v_row ? '__expected_finanzas')
           OR jsonb_typeof(v_row->'__expected_finanzas') IS DISTINCT FROM 'object'
           OR NOT ((v_row->'__expected_finanzas') ?& ARRAY[
             'monto_pagado','costo_matricula','costo_mensualidad','meses'
           ]) THEN
          RAISE EXCEPTION USING ERRCODE = 'PT409',
            MESSAGE = 'La sesión del ERP está desactualizada. Recarga los datos antes de modificar la matrícula.';
        END IF;
        v_esperado_finanzas := v_row->'__expected_finanzas';
        SELECT jsonb_build_object(
                 'monto_pagado', monto_pagado,
                 'costo_matricula', costo_matricula,
                 'costo_mensualidad', costo_mensualidad,
                 'meses', meses
               )
          INTO v_actual_finanzas
          FROM public.alumnos
         WHERE id = v_row->>'id'
         FOR UPDATE;
        IF NOT FOUND OR v_actual_finanzas IS DISTINCT FROM v_esperado_finanzas THEN
          RAISE EXCEPTION USING ERRCODE = 'PT409',
            MESSAGE = 'La matrícula fue modificada en otra sesión. Recarga los datos antes de guardar.';
        END IF;
      END LOOP;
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
