BEGIN;

-- Canal público único: la Edge valida archivos; anon no puede saltársela.
REVOKE INSERT ON public.preregistros FROM anon;
DROP POLICY IF EXISTS pre_anon_insert ON public.preregistros;
DROP POLICY IF EXISTS documentos_prereg_anon_insert ON storage.objects;
REVOKE SELECT ON public.sedes, public.deportes FROM anon;
DO $$ BEGIN
  IF to_regclass('public.catalogo_publico') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.catalogo_publico FROM anon';
  END IF;
END $$;
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('documentos','documentos',false,5000000,ARRAY['image/jpeg','image/png','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=5000000,
  allowed_mime_types=ARRAY['image/jpeg','image/png','application/pdf'];

ALTER TABLE public.preregistros ADD COLUMN IF NOT EXISTS horario_id text REFERENCES public.horarios(id) ON DELETE RESTRICT;
-- NULL histórico se conserva; las altas nuevas requieren oferta compatible.
CREATE OR REPLACE FUNCTION public.preregistro_catalogo()
RETURNS TABLE (horario_id text,sede_id text,sede text,deporte_id text,deporte text,categoria integer,dia text,inicio text,fin text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT h.id,s.id,s.nombre,d.id,d.nombre,h.categoria,h.dia_semana,h.hora_inicio,h.hora_fin
 FROM public.horarios h JOIN public.sedes s ON s.id=h.sede_id JOIN public.deportes d ON d.id=h.deporte_id
 WHERE h.estado='Activo' AND s.estado='Activo'
 AND h.categoria BETWEEN extract(year FROM now() AT TIME ZONE 'America/Lima')::int-17 AND extract(year FROM now() AT TIME ZONE 'America/Lima')::int-5
 ORDER BY s.nombre,d.nombre,h.categoria,h.dia_semana,h.hora_inicio
$$;
REVOKE ALL ON FUNCTION public.preregistro_catalogo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preregistro_catalogo() TO anon,authenticated,service_role;

-- La llamada se confirma ANTES de analizar el cuerpo: errores posteriores no
-- revierten el contador. Mantiene los límites existentes, sin políticas nuevas
-- de conservación ni eliminación de documentos/IP históricos.
CREATE OR REPLACE FUNCTION public.preregistro_consumir_limite(p_ip inet,p_scope text,p_cantidad integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer; limite integer;
BEGIN
 IF p_ip IS NULL OR p_scope NOT IN ('preregistro','archivo') OR p_cantidad NOT BETWEEN 1 AND 40 THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Límite inválido';
 END IF;
 limite := CASE p_scope WHEN 'preregistro' THEN 10 ELSE 40 END;
 INSERT INTO private.anon_rate_limits(client_ip,scope,window_start,attempts)
 VALUES(p_ip,p_scope,date_trunc('hour',clock_timestamp()),p_cantidad)
 ON CONFLICT(client_ip,scope,window_start) DO UPDATE
 SET attempts=least(private.anon_rate_limits.attempts+excluded.attempts,1000000)
 RETURNING attempts INTO n;
 RETURN n<=limite;
END $$;
REVOKE ALL ON FUNCTION public.preregistro_consumir_limite(inet,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.preregistro_consumir_limite(inet,text,integer) TO service_role;

CREATE TABLE private.preregistro_dni_reservado (
 dni text PRIMARY KEY,
 preregistro_id text NOT NULL UNIQUE REFERENCES public.preregistros(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE private.preregistro_dni_reservado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.preregistro_dni_reservado FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.validar_preregistro_publico()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE h public.horarios%ROWTYPE; s public.sedes%ROWTYPE; y integer;
BEGIN
 IF auth.role()='authenticated' AND public.rol_actual() IS DISTINCT FROM 'ADM' THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Operación no autorizada';
 END IF;
 IF NEW.id !~ '^[a-f0-9]{32}$' OR NEW.dni IS NULL OR NEW.dni !~ '^[0-9]{8}$'
 OR NEW.nombres !~ '^[[:alpha:]][[:alpha:] ''-]{0,59}$' OR NEW.apellidos !~ '^[[:alpha:]][[:alpha:] ''-]{0,59}$'
 OR nullif(btrim(NEW.apoderado),'') IS NULL OR length(NEW.apoderado)>80
 OR NEW.celular_apoderado IS NULL OR NEW.celular_apoderado !~ '^[0-9]{9}$'
 OR NEW.fecha_nacimiento IS NULL OR NEW.sexo IS NULL OR NEW.sexo NOT IN ('M','F')
 OR NEW.modalidad NOT IN ('Presencial','Virtual')
 OR (NEW.correo_apoderado IS NOT NULL AND NEW.correo_apoderado !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Datos obligatorios inválidos';
 END IF;
 y:=extract(year FROM now() AT TIME ZONE 'America/Lima')::int;
 IF extract(year FROM NEW.fecha_nacimiento)::int NOT BETWEEN y-17 AND y-5 THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Categoría fuera del rango de 5 a 17 años calendario';
 END IF;
 -- Orden compartido con los guards de desactivación; se revalida al guardar.
 SELECT * INTO s FROM public.sedes WHERE id=NEW.sede_id FOR SHARE;
 SELECT * INTO h FROM public.horarios WHERE id=NEW.horario_id FOR SHARE;
 IF h.id IS NULL OR s.id IS NULL OR s.estado<>'Activo' OR h.estado<>'Activo'
 OR h.sede_id IS DISTINCT FROM NEW.sede_id OR h.deporte_id IS DISTINCT FROM NEW.deporte_id
 OR h.categoria IS DISTINCT FROM extract(year FROM NEW.fecha_nacimiento)::int THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Horario no disponible para la sede, disciplina y categoría';
 END IF;
 IF (NEW.doc_dni_frente IS NOT NULL AND NEW.doc_dni_frente !~ ('^preregistro/'||NEW.id||'/dni-[0-9]{13}\.(jpg|png|pdf)$'))
 OR (NEW.doc_seguro IS NOT NULL AND NEW.doc_seguro !~ ('^preregistro/'||NEW.id||'/seguro-[0-9]{13}\.(jpg|png|pdf)$'))
 OR (NEW.doc_ficha IS NOT NULL AND NEW.doc_ficha !~ ('^preregistro/'||NEW.id||'/ficha-[0-9]{13}\.(jpg|png|pdf)$')) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Ruta de documento ajena a la solicitud';
 END IF;
 IF EXISTS(SELECT 1 FROM public.preregistros WHERE dni=NEW.dni) THEN
   RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='Solicitud no disponible';
 END IF;
 INSERT INTO private.preregistro_dni_reservado VALUES(NEW.dni,NEW.id);
 NEW.fecha_hora := clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validar_preregistro_publico() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_validar_preregistro_publico BEFORE INSERT ON public.preregistros
FOR EACH ROW EXECUTE FUNCTION private.validar_preregistro_publico();
COMMIT;
