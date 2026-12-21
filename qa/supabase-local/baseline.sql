-- Esquema exclusivo para integración local reconstruido desde metadatos QA, sin filas.
-- Las migraciones del repositorio se aplican a continuación.

CREATE TABLE public.ajustes (
  id text NOT NULL,
  valor jsonb
);
CREATE TABLE public.alumnos (
  id text NOT NULL,
  nombres text,
  apellidos text,
  dni text,
  sexo text,
  fecha_nacimiento date,
  deporte_id text,
  sede_id text,
  horario_id text,
  foto text,
  seguro text,
  apoderado text,
  celular_apoderado text,
  correo_apoderado text,
  condicion text,
  modalidad text,
  estado text,
  costo_matricula numeric,
  costo_mensualidad numeric,
  meses integer,
  monto_pagado numeric,
  fecha_registro date,
  qr_token text,
  doc_dni_frente text,
  doc_dni_reverso text,
  doc_seguro text,
  doc_ficha text, consentimiento_ley_29733 boolean DEFAULT false,
  metodo_pago character varying(30),
  monto_pagar_hoy numeric DEFAULT 0
);
CREATE TABLE public.asistencias (
  id text NOT NULL,
  fecha date,
  tipo text,
  alumno_id text,
  personal_id text,
  horario_id text,
  asistio boolean,
  pago_campo boolean
);
CREATE TABLE public.caja_movimientos (
  id text NOT NULL,
  fecha date,
  sede_id text,
  tipo text,
  concepto text,
  detalle text,
  monto numeric,
  origen text,
  registrado_en timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public.centros_costo (
  id text NOT NULL,
  codigo character varying(20) NOT NULL,
  nombre text NOT NULL,
  activo boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now()
);
CREATE TABLE public.contratos_alquiler (
  id text NOT NULL,
  sede_id text NOT NULL,
  fecha_inicio date NOT NULL,
  fecha_fin date NOT NULL,
  monto_mensual numeric NOT NULL,
  documento_url text,
  vigente boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now()
);
CREATE TABLE public.cronograma_cuotas (
  id text NOT NULL,
  alumno_id text NOT NULL,
  numero_cuota integer NOT NULL,
  fecha_vencimiento date NOT NULL,
  monto numeric NOT NULL,
  estado character varying(20) DEFAULT 'Pendiente'::character varying,
  created_at timestamp with time zone DEFAULT now(),
  monto_abonado numeric NOT NULL DEFAULT 0,
  saldo_pendiente numeric NOT NULL DEFAULT 0
);
CREATE TABLE public.deportes (
  id text NOT NULL,
  nombre text NOT NULL
);
CREATE TABLE public.erp_meta (
  id integer NOT NULL,
  ver integer NOT NULL DEFAULT 0
);
CREATE TABLE public.erp_state (
  id integer NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ver integer NOT NULL DEFAULT 0
);
CREATE TABLE public.horario_profesores (
  id text NOT NULL,
  horario_id text NOT NULL,
  personal_id text NOT NULL
);
CREATE TABLE public.horarios (
  id text NOT NULL,
  sede_id text NOT NULL,
  deporte_id text NOT NULL,
  categoria integer NOT NULL,
  hora_inicio text,
  hora_fin text,
  dia_semana text,
  estado text DEFAULT 'Activo'::text
);
CREATE TABLE public.kits_ventas (
  id text NOT NULL,
  codigo text,
  alumno_id text,
  alumno_nombre text,
  sede_id text,
  prenda text,
  talla text,
  nombre_camiseta text,
  numero text,
  fecha_pedido date,
  fecha_entrega date,
  precio_publico numeric,
  costo_confeccion numeric,
  estado text NOT NULL DEFAULT 'Activa'::text
);
CREATE TABLE public.perfiles (
  user_id uuid NOT NULL,
  rol text NOT NULL,
  personal_id text
);
CREATE TABLE public.personal (
  id text NOT NULL,
  nombres text NOT NULL,
  dni text,
  telefono text,
  especialidad text,
  rol text,
  precio_hora numeric DEFAULT 0,
  activo smallint DEFAULT 1,
  correo text,
  fecha_fin date,
  fecha_inicio date,
  foto text,
  jornada text,
  permite_varias_sedes boolean DEFAULT false,
  sueldo_fijo numeric,
  tipo_contrato text
);
CREATE TABLE public.personal_certificaciones (
  id text NOT NULL,
  personal_id text NOT NULL,
  certificacion text NOT NULL,
  entidad text,
  fecha_vencimiento date,
  estado character varying(30) DEFAULT 'Vigente'::character varying
);
CREATE TABLE public.personal_sedes (
  id text NOT NULL,
  personal_id text NOT NULL,
  sede_id text NOT NULL,
  horario_resumen text,
  horas_semanales numeric DEFAULT 0
);
CREATE TABLE public.preregistros (
  id text NOT NULL,
  fecha_hora timestamp with time zone NOT NULL DEFAULT now(),
  modalidad text NOT NULL,
  nombres text NOT NULL,
  apellidos text NOT NULL,
  dni text,
  sexo text,
  fecha_nacimiento date,
  deporte_id text,
  sede_id text,
  apoderado text,
  celular_apoderado text,
  correo_apoderado text,
  seguro text,
  foto text,
  doc_dni_frente text,
  doc_seguro text,
  doc_ficha text
);
CREATE TABLE public.sedes (
  id text NOT NULL,
  nombre text NOT NULL,
  direccion text,
  contacto text,
  tipo_alquiler text,
  costo_mensual numeric DEFAULT 0,
  centro_costo_id text,
  codigo_corto character varying(30),
  estado character varying(30) DEFAULT 'Activo'::character varying
);

ALTER TABLE public.ajustes ADD CONSTRAINT ajustes_pkey PRIMARY KEY (id);
ALTER TABLE public.alumnos ADD CONSTRAINT alumnos_pkey1 PRIMARY KEY (id);
ALTER TABLE public.asistencias ADD CONSTRAINT asistencias_pkey1 PRIMARY KEY (id);
ALTER TABLE public.caja_movimientos ADD CONSTRAINT caja_movimientos_pkey PRIMARY KEY (id);
ALTER TABLE public.centros_costo ADD CONSTRAINT centros_costo_pkey PRIMARY KEY (id);
ALTER TABLE public.contratos_alquiler ADD CONSTRAINT contratos_alquiler_pkey PRIMARY KEY (id);
ALTER TABLE public.cronograma_cuotas ADD CONSTRAINT cronograma_cuotas_pkey PRIMARY KEY (id);
ALTER TABLE public.deportes ADD CONSTRAINT deportes_pkey1 PRIMARY KEY (id);
ALTER TABLE public.erp_meta ADD CONSTRAINT erp_meta_pkey PRIMARY KEY (id);
ALTER TABLE public.erp_state ADD CONSTRAINT erp_state_pkey PRIMARY KEY (id);
ALTER TABLE public.horario_profesores ADD CONSTRAINT horario_profesores_pkey PRIMARY KEY (id);
ALTER TABLE public.horarios ADD CONSTRAINT horarios_pkey1 PRIMARY KEY (id);
ALTER TABLE public.kits_ventas ADD CONSTRAINT kits_ventas_pkey PRIMARY KEY (id);
ALTER TABLE public.perfiles ADD CONSTRAINT perfiles_pkey PRIMARY KEY (user_id);
ALTER TABLE public.personal ADD CONSTRAINT personal_pkey1 PRIMARY KEY (id);
ALTER TABLE public.personal_certificaciones ADD CONSTRAINT personal_certificaciones_pkey PRIMARY KEY (id);
ALTER TABLE public.personal_sedes ADD CONSTRAINT personal_sedes_pkey PRIMARY KEY (id);
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_pkey PRIMARY KEY (id);
ALTER TABLE public.sedes ADD CONSTRAINT sedes_pkey1 PRIMARY KEY (id);
ALTER TABLE public.alumnos ADD CONSTRAINT alumnos_qr_token_key UNIQUE (qr_token);
ALTER TABLE public.personal ADD CONSTRAINT personal_dni_key1 UNIQUE (dni);
ALTER TABLE public.alumnos ADD CONSTRAINT chk_dni_valido CHECK (((dni ~ '^\d{8}$'::text) OR (dni = ''::text)));
ALTER TABLE public.alumnos ADD CONSTRAINT chk_nombres_validos CHECK ((nombres ~ '^[A-Za-zÁÉÍÓÚáéíóúÑñ\s\.\''\-]{2,60}$'::text));
ALTER TABLE public.asistencias ADD CONSTRAINT asistencias_tipo_check CHECK ((tipo = ANY (ARRAY['A'::text, 'P'::text])));
ALTER TABLE public.caja_movimientos ADD CONSTRAINT caja_movimientos_tipo_check CHECK ((tipo = ANY (ARRAY['I'::text, 'E'::text])));
ALTER TABLE public.cronograma_cuotas ADD CONSTRAINT cronograma_cuotas_importes_coherentes_check CHECK (((monto IS NOT NULL) AND (monto >= (0)::numeric) AND (monto_abonado >= (0)::numeric) AND (saldo_pendiente >= (0)::numeric) AND (monto_abonado <= monto) AND (saldo_pendiente <= monto) AND (round((monto_abonado + saldo_pendiente), 2) = round(monto, 2))));
ALTER TABLE public.perfiles ADD CONSTRAINT perfiles_rol_check CHECK ((rol = ANY (ARRAY['ADM'::text, 'REC'::text, 'ENT'::text])));
ALTER TABLE public.personal ADD CONSTRAINT personal_rol_check CHECK ((rol = ANY (ARRAY['ADM'::text, 'REC'::text, 'ENT'::text])));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_apellidos_check CHECK ((length(apellidos) <= 60));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_apoderado_check CHECK ((length(apoderado) <= 80));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_celular_apoderado_check CHECK ((celular_apoderado ~ '^\d{1,9}$'::text));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_correo_apoderado_check CHECK ((length(correo_apoderado) <= 120));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_dni_check CHECK ((dni ~ '^\d{8}$'::text));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_modalidad_check CHECK ((modalidad = ANY (ARRAY['Presencial'::text, 'Virtual'::text])));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_nombres_check CHECK ((length(nombres) <= 60));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_rutas_chk CHECK ((((doc_dni_frente IS NULL) OR (doc_dni_frente ~ '^preregistro/[a-z0-9]+/dni-[0-9]+\.(jpg|png|pdf)$'::text)) AND ((doc_seguro IS NULL) OR (doc_seguro ~ '^preregistro/[a-z0-9]+/seguro-[0-9]+\.(jpg|png|pdf)$'::text)) AND ((doc_ficha IS NULL) OR (doc_ficha ~ '^preregistro/[a-z0-9]+/ficha-[0-9]+\.(jpg|png|pdf)$'::text)) AND ((foto IS NULL) OR ((foto ~ '^data:image/(jpeg|png);base64,'::text) AND (length(foto) < 200000)))));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_seguro_check CHECK ((length(seguro) <= 60));
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_sexo_check CHECK ((sexo = ANY (ARRAY['M'::text, 'F'::text])));
ALTER TABLE public.alumnos ADD CONSTRAINT alumnos_deporte_id_fkey FOREIGN KEY (deporte_id) REFERENCES deportes(id);
ALTER TABLE public.alumnos ADD CONSTRAINT alumnos_horario_id_fkey FOREIGN KEY (horario_id) REFERENCES horarios(id);
ALTER TABLE public.alumnos ADD CONSTRAINT alumnos_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id);
ALTER TABLE public.asistencias ADD CONSTRAINT asistencias_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES alumnos(id);
ALTER TABLE public.asistencias ADD CONSTRAINT asistencias_horario_id_fkey FOREIGN KEY (horario_id) REFERENCES horarios(id);
ALTER TABLE public.asistencias ADD CONSTRAINT asistencias_personal_id_fkey FOREIGN KEY (personal_id) REFERENCES personal(id);
ALTER TABLE public.caja_movimientos ADD CONSTRAINT caja_movimientos_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id);
ALTER TABLE public.contratos_alquiler ADD CONSTRAINT contratos_alquiler_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id) ON DELETE RESTRICT;
ALTER TABLE public.cronograma_cuotas ADD CONSTRAINT cronograma_cuotas_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES alumnos(id) ON DELETE CASCADE;
ALTER TABLE public.horario_profesores ADD CONSTRAINT horario_profesores_horario_id_fkey FOREIGN KEY (horario_id) REFERENCES horarios(id) ON DELETE CASCADE;
ALTER TABLE public.horario_profesores ADD CONSTRAINT horario_profesores_personal_id_fkey FOREIGN KEY (personal_id) REFERENCES personal(id);
ALTER TABLE public.horarios ADD CONSTRAINT horarios_deporte_id_fkey FOREIGN KEY (deporte_id) REFERENCES deportes(id);
ALTER TABLE public.horarios ADD CONSTRAINT horarios_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id);
ALTER TABLE public.kits_ventas ADD CONSTRAINT kits_ventas_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES alumnos(id);
ALTER TABLE public.kits_ventas ADD CONSTRAINT kits_ventas_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id);
ALTER TABLE public.perfiles ADD CONSTRAINT perfiles_personal_id_fkey FOREIGN KEY (personal_id) REFERENCES personal(id);
ALTER TABLE public.perfiles ADD CONSTRAINT perfiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.personal_certificaciones ADD CONSTRAINT personal_certificaciones_personal_id_fkey FOREIGN KEY (personal_id) REFERENCES personal(id) ON DELETE CASCADE;
ALTER TABLE public.personal_sedes ADD CONSTRAINT personal_sedes_personal_id_fkey FOREIGN KEY (personal_id) REFERENCES personal(id) ON DELETE CASCADE;
ALTER TABLE public.personal_sedes ADD CONSTRAINT personal_sedes_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id) ON DELETE RESTRICT;
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_deporte_id_fkey FOREIGN KEY (deporte_id) REFERENCES deportes(id);
ALTER TABLE public.preregistros ADD CONSTRAINT preregistros_sede_id_fkey FOREIGN KEY (sede_id) REFERENCES sedes(id);

CREATE OR REPLACE FUNCTION public.rol_actual()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE WHEN p.rol = 'ADM' THEN 'ADM'::text ELSE NULL::text END
  FROM public.perfiles AS p
  WHERE p.user_id = auth.uid()
$function$;
CREATE OR REPLACE FUNCTION public.mi_personal()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT personal_id
  FROM public.perfiles
  WHERE user_id = auth.uid()
    AND rol = 'ADM'
$function$;
CREATE OR REPLACE FUNCTION public.bump()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    UPDATE public.erp_meta
    SET ver = ver + 1
    WHERE id = 1;

    RETURN NULL;
END;
$function$;
CREATE OR REPLACE FUNCTION public.mis_horarios()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$ select horario_id from public.horario_profesores where personal_id=public.mi_personal() $function$;

ALTER TABLE public.ajustes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alumnos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asistencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.centros_costo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contratos_alquiler ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cronograma_cuotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deportes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horario_profesores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kits_ventas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_certificaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_sedes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preregistros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sedes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT ON public.sedes, public.deportes TO anon;

CREATE POLICY lee_ajustes ON public.ajustes FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY lee_alumnos ON public.alumnos FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY acc_caja_movimientos ON public.caja_movimientos FOR ALL TO authenticated USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));
CREATE POLICY adm_total ON public.centros_costo FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text)))));
CREATE POLICY adm_total ON public.contratos_alquiler FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text)))));
CREATE POLICY catalogo_anon_deportes ON public.deportes FOR SELECT TO anon USING (true);
CREATE POLICY lee_deportes ON public.deportes FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY lee_meta ON public.erp_meta FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY leer_admin ON public.erp_state FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY lee_horario_profesores ON public.horario_profesores FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY lee_horarios ON public.horarios FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY acc_kits_ventas ON public.kits_ventas FOR ALL TO authenticated USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));
CREATE POLICY ver_perfil ON public.perfiles FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (rol_actual() = 'ADM'::text)));
CREATE POLICY lee_personal ON public.personal FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY adm_total ON public.personal_certificaciones FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text)))));
CREATE POLICY adm_total ON public.personal_sedes FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM perfiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.rol = 'ADM'::text)))));
CREATE POLICY catalogo_anon_sedes ON public.sedes FOR SELECT TO anon USING (true);
CREATE POLICY lee_sedes ON public.sedes FOR SELECT TO authenticated USING ((rol_actual() = 'ADM'::text));
CREATE POLICY documentos_adm_rec_delete ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'documentos'::text) AND (rol_actual() = 'ADM'::text)));
CREATE POLICY documentos_adm_rec_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'documentos'::text) AND (rol_actual() = 'ADM'::text)));
CREATE POLICY documentos_adm_rec_select ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'documentos'::text) AND (rol_actual() = 'ADM'::text)));
CREATE POLICY documentos_prereg_anon_insert ON storage.objects FOR INSERT TO anon WITH CHECK (((bucket_id = 'documentos'::text) AND (name ~ '^preregistro/[a-z0-9]+/(dni|seguro|ficha)-[0-9]+\.(jpg|png|pdf)$'::text)));

CREATE TRIGGER bump_ajustes AFTER INSERT OR UPDATE OR DELETE ON public.ajustes FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_alumnos AFTER INSERT OR UPDATE OR DELETE ON public.alumnos FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_asistencias AFTER INSERT OR UPDATE OR DELETE ON public.asistencias FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_caja_movimientos AFTER INSERT OR UPDATE OR DELETE ON public.caja_movimientos FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_deportes AFTER INSERT OR UPDATE OR DELETE ON public.deportes FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_horario_profesores AFTER INSERT OR UPDATE OR DELETE ON public.horario_profesores FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_horarios AFTER INSERT OR UPDATE OR DELETE ON public.horarios FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_kits_ventas AFTER INSERT OR UPDATE OR DELETE ON public.kits_ventas FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_personal AFTER INSERT OR UPDATE OR DELETE ON public.personal FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
CREATE TRIGGER bump_sedes AFTER INSERT OR UPDATE OR DELETE ON public.sedes FOR EACH STATEMENT EXECUTE FUNCTION public.bump();
