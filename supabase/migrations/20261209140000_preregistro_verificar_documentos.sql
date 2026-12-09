BEGIN;
CREATE OR REPLACE FUNCTION public.preregistro_convertir(p_id text,p_payload jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.preregistros%ROWTYPE; item jsonb; a jsonb; aid text; fila jsonb; documento record;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Solo ADM puede gestionar solicitudes';
 END IF;
 SELECT * INTO p FROM public.preregistros WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Solicitud no disponible'; END IF;
 -- Identidad de operación: la solicitud. Otro ADM o una respuesta perdida obtienen el mismo resultado.
 IF p.estado='Aprobada' THEN RETURN p.alumno_id; END IF;
 IF p.estado<>'Pendiente' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La solicitud fue rechazada'; END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Lote inválido'; END IF;
 SELECT value->'insert'->0 INTO a FROM jsonb_array_elements(p_payload) WHERE value->>'name'='alumnos';
 aid:=a->>'id';
 IF a IS NULL OR aid IS NULL OR (p.dni IS NOT NULL AND a->>'dni' IS DISTINCT FROM p.dni)
 OR a->>'nombres' IS DISTINCT FROM p.nombres OR a->>'apellidos' IS DISTINCT FROM p.apellidos
 OR (p.fecha_nacimiento IS NOT NULL AND a->>'fecha_nacimiento' IS DISTINCT FROM p.fecha_nacimiento::text)
 OR nullif(a->>'doc_dni_frente','') IS DISTINCT FROM nullif(p.doc_dni_frente,'')
 OR nullif(a->>'doc_seguro','') IS DISTINCT FROM nullif(p.doc_seguro,'')
 OR nullif(a->>'doc_ficha','') IS DISTINCT FROM nullif(p.doc_ficha,'')
 OR nullif(a->>'foto','') IS DISTINCT FROM nullif(p.foto,'') THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='El alumno debe corresponder a la solicitud y conservar sus documentos';
 END IF;
 -- Referencias opcionales vacías no inventan objetos. Las rutas históricas
 -- se conservan literalmente; las rutas de pre-registro deben pertenecer a
 -- esta solicitud y al campo documental, sin imponer el formato nuevo a legacy.
 FOR documento IN SELECT * FROM (VALUES
   (p.doc_dni_frente,'dni'),(p.doc_seguro,'seguro'),(p.doc_ficha,'ficha')
 ) AS d(ruta,tipo) WHERE nullif(ruta,'') IS NOT NULL LOOP
  IF documento.ruta LIKE 'preregistro/%' AND
    (split_part(documento.ruta,'/',2) IS DISTINCT FROM p.id OR
     split_part(documento.ruta,'/',3) !~ ('^'||documento.tipo||'-[0-9]+\.(jpg|png|pdf)$') OR
     array_length(string_to_array(documento.ruta,'/'),1)<>3) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Documento de origen ajeno a la solicitud o al tipo documental';
  END IF;
  -- Bucket privado y nombre exactos, reteniendo el objeto frente a un DELETE
  -- concurrente hasta confirmar la conversión. No basta el registro de rutas.
  PERFORM 1 FROM storage.objects WHERE bucket_id='documentos' AND name=documento.ruta FOR SHARE;
  IF NOT FOUND THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Documento de origen no disponible en Storage';
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.alumnos WHERE id=aid) THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='Matrícula ya existente'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_payload) WHERE value->>'name'='alumnos')<>1 THEN
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Una matrícula por solicitud';
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_payload) LOOP
  IF item->>'name' IS NULL OR item->>'name' NOT IN ('alumnos','cronograma_cuotas','caja_movimientos')
  OR jsonb_typeof(item->'insert') IS DISTINCT FROM 'array'
  OR coalesce(item->'update','[]'::jsonb)<>'[]'::jsonb OR coalesce(item->'delete','[]'::jsonb)<>'[]'::jsonb
  OR (item->>'name'='alumnos' AND jsonb_array_length(item->'insert')<>1) THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Solo altas vinculadas a la conversión';
  END IF;
  FOR fila IN SELECT value FROM jsonb_array_elements(item->'insert') LOOP
   IF (item->>'name'='cronograma_cuotas' AND fila->>'alumno_id' IS DISTINCT FROM aid)
   OR (item->>'name'='caja_movimientos' AND (fila->>'detalle' IS DISTINCT FROM aid OR fila->>'tipo' IS DISTINCT FROM 'I'
       OR fila->>'concepto' IS DISTINCT FROM 'Matrícula / mensualidad'
       OR fila->>'sede_id' IS DISTINCT FROM a->>'sede_id'
       OR coalesce(fila->>'origen','') NOT LIKE 'matricula:'||aid||'|aplicacion:%')) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Fila ajena a la matrícula';
   END IF;
  END LOOP;
 END LOOP;
 PERFORM public.erp_persistir_lote(p_payload);
 UPDATE public.preregistros SET estado='Aprobada',alumno_id=aid,gestionado_por=auth.uid(),gestionado_en=clock_timestamp() WHERE id=p_id;
 RETURN aid;
END $$;
-- CREATE OR REPLACE conserva los grants: anon solo alcanza el guard 42501
-- previo a datos; excepción técnica documentada por SIGSEGV del motor efímero.
COMMIT;
