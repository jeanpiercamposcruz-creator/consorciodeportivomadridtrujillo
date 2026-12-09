BEGIN;
ALTER TABLE public.preregistros
 ADD COLUMN estado text NOT NULL DEFAULT 'Pendiente' CHECK(estado IN ('Pendiente','Aprobada','Rechazada')),
 ADD COLUMN alumno_id text REFERENCES public.alumnos(id) ON DELETE RESTRICT,
 ADD COLUMN gestionado_por uuid,
 ADD COLUMN gestionado_en timestamptz,
 ADD CONSTRAINT preregistro_resultado CHECK ((estado='Aprobada')=(alumno_id IS NOT NULL));
REVOKE UPDATE,DELETE ON public.preregistros FROM authenticated;
CREATE FUNCTION private.preregistro_estado_inicial() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 NEW.estado:='Pendiente'; NEW.alumno_id:=NULL; NEW.gestionado_por:=NULL; NEW.gestionado_en:=NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.preregistro_estado_inicial() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER preregistro_estado_inicial BEFORE INSERT ON public.preregistros FOR EACH ROW EXECUTE FUNCTION private.preregistro_estado_inicial();

CREATE FUNCTION public.preregistro_rechazar(p_id text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.preregistros%ROWTYPE;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Solo ADM puede gestionar solicitudes';
 END IF;
 SELECT * INTO p FROM public.preregistros WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Solicitud no disponible'; END IF;
 IF p.estado='Aprobada' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La solicitud ya fue convertida'; END IF;
 IF p.estado='Pendiente' THEN
  UPDATE public.preregistros SET estado='Rechazada',gestionado_por=auth.uid(),gestionado_en=clock_timestamp() WHERE id=p_id;
 END IF;
 RETURN 'Rechazada';
END $$;

CREATE FUNCTION public.preregistro_convertir(p_id text,p_payload jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.preregistros%ROWTYPE; item jsonb; a jsonb; aid text; fila jsonb;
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
REVOKE ALL ON FUNCTION public.preregistro_convertir(text,jsonb),public.preregistro_rechazar(text) FROM PUBLIC,anon;
-- La entrada anon solo alcanza el guard 42501 anterior a toda lectura/escritura.
-- Evita el fallo SIGSEGV del motor efímero al denegar EXECUTE de esta RPC JSONB.
-- No se concede ningún privilegio de tabla a anon.
GRANT EXECUTE ON FUNCTION public.preregistro_convertir(text,jsonb),public.preregistro_rechazar(text) TO anon,authenticated;

-- Archivo confirmado: se conserva incluso si la ficha cambia o se retira.
-- No se establece plazo ni se programa una purga sin decisión del propietario.
CREATE TABLE private.documentos_confirmados(ruta text PRIMARY KEY);
ALTER TABLE private.documentos_confirmados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.documentos_confirmados FROM PUBLIC,anon,authenticated;
INSERT INTO private.documentos_confirmados
 SELECT DISTINCT ruta FROM (
 SELECT unnest(ARRAY[doc_dni_frente,doc_seguro,doc_ficha]) ruta FROM public.alumnos
 UNION SELECT unnest(ARRAY[doc_dni_frente,doc_seguro,doc_ficha]) FROM public.preregistros
 UNION SELECT name FROM storage.objects WHERE bucket_id='documentos'
 ) d WHERE nullif(ruta,'') IS NOT NULL;
CREATE FUNCTION private.conservar_documentos_confirmados() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO private.documentos_confirmados SELECT unnest(ARRAY[NEW.doc_dni_frente,NEW.doc_seguro,NEW.doc_ficha])
 EXCEPT SELECT NULL EXCEPT SELECT '' ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.conservar_documentos_confirmados() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER conservar_documentos AFTER INSERT OR UPDATE ON public.alumnos FOR EACH ROW EXECUTE FUNCTION private.conservar_documentos_confirmados();
CREATE TRIGGER conservar_documentos AFTER INSERT OR UPDATE ON public.preregistros FOR EACH ROW EXECUTE FUNCTION private.conservar_documentos_confirmados();
CREATE FUNCTION public.documento_temporal_eliminable(p_ruta text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR public.rol_actual() IS DISTINCT FROM 'ADM' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Solo ADM puede consultar temporales';
 END IF;
 RETURN NOT EXISTS(SELECT 1 FROM private.documentos_confirmados WHERE ruta=p_ruta);
END $$;
REVOKE ALL ON FUNCTION public.documento_temporal_eliminable(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.documento_temporal_eliminable(text) TO authenticated;
CREATE POLICY documentos_preservar_confirmados ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id<>'documentos' OR public.documento_temporal_eliminable(name));
COMMIT;
