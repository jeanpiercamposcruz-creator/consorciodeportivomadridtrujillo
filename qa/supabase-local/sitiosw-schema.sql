-- Estructura pública reconstruida desde metadatos de SITIOSW. Sin filas reales.

-- Solo para pruebas efímeras de GitHub Actions. Nunca ejecutar en producción.

SET search_path = public, pg_catalog;

SET check_function_bodies = false;

CREATE SEQUENCE public."asistencias_id_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."caja_id_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."kits_id_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE public."ajustes" (
  id text NOT NULL,
  valor jsonb
);

CREATE TABLE public."alumnos" (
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
  doc_ficha text,
  consentimiento_ley_29733 boolean DEFAULT false,
  metodo_pago character varying(30),
  monto_pagar_hoy numeric(10,2) DEFAULT 0
);

CREATE TABLE public."alumnos_anterior" (
  id text NOT NULL,
  nom text NOT NULL,
  ape text NOT NULL,
  dni text,
  sex text DEFAULT 'M'::text,
  nac date NOT NULL,
  dep text,
  sede text,
  hor text,
  foto text,
  seg text,
  an text,
  ac text,
  am text,
  con text DEFAULT 'Ninguna'::text,
  mod text DEFAULT 'Formativo'::text,
  est text DEFAULT 'Activo'::text,
  cm numeric DEFAULT 0,
  cmen numeric DEFAULT 0,
  mes integer DEFAULT 1,
  pag numeric DEFAULT 0,
  fecha date DEFAULT CURRENT_DATE
);

CREATE TABLE public."asistencias" (
  id text NOT NULL,
  fecha date,
  tipo text,
  alumno_id text,
  personal_id text,
  horario_id text,
  asistio boolean,
  pago_campo boolean
);

CREATE TABLE public."asistencias_anterior" (
  id bigint NOT NULL DEFAULT nextval('asistencias_id_seq'::regclass),
  f date DEFAULT CURRENT_DATE,
  t text NOT NULL,
  ref text NOT NULL,
  h text,
  ok boolean,
  pc boolean
);

CREATE TABLE public."caja" (
  id bigint NOT NULL DEFAULT nextval('caja_id_seq'::regclass),
  f date DEFAULT CURRENT_DATE,
  sede text,
  t text NOT NULL,
  c text NOT NULL,
  d text,
  m numeric DEFAULT 0,
  k text
);

CREATE TABLE public."caja_movimientos" (
  id text NOT NULL,
  fecha date,
  sede_id text,
  tipo text,
  concepto text,
  detalle text,
  monto numeric,
  origen text
);

CREATE TABLE public."centros_costo" (
  id text NOT NULL,
  codigo character varying(20) NOT NULL,
  nombre text NOT NULL,
  activo boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public."contratos_alquiler" (
  id text NOT NULL,
  sede_id text NOT NULL,
  fecha_inicio date NOT NULL,
  fecha_fin date NOT NULL,
  monto_mensual numeric(10,2) NOT NULL,
  documento_url text,
  vigente boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public."cronograma_cuotas" (
  id text NOT NULL,
  alumno_id text NOT NULL,
  numero_cuota integer NOT NULL,
  fecha_vencimiento date NOT NULL,
  monto numeric(10,2) NOT NULL,
  estado character varying(20) DEFAULT 'Pendiente'::character varying,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public."deportes" (
  id text NOT NULL,
  nombre text NOT NULL
);

CREATE TABLE public."deportes_anterior" (
  id text NOT NULL,
  nombre text NOT NULL
);

CREATE TABLE public."erp_meta" (
  id integer NOT NULL,
  ver integer NOT NULL DEFAULT 0
);

CREATE TABLE public."erp_state" (
  id integer NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ver integer NOT NULL DEFAULT 0
);

CREATE TABLE public."horario_categorias" (
  horario_id text NOT NULL,
  categoria integer NOT NULL
);

CREATE TABLE public."horario_profesores" (
  id text NOT NULL,
  horario_id text NOT NULL,
  personal_id text NOT NULL
);

CREATE TABLE public."horarios" (
  id text NOT NULL,
  sede_id text NOT NULL,
  deporte_id text NOT NULL,
  categoria integer NOT NULL,
  hora_inicio text,
  hora_fin text,
  dia_semana smallint,
  estado character varying(20) DEFAULT 'Activo'::character varying,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public."horarios_anterior" (
  id text NOT NULL,
  sede text,
  dep text,
  cat integer NOT NULL,
  ini text NOT NULL,
  fin text NOT NULL,
  profs jsonb DEFAULT '[]'::jsonb
);

CREATE TABLE public."kits" (
  id bigint NOT NULL DEFAULT nextval('kits_id_seq'::regclass),
  code text NOT NULL,
  aid text,
  al text,
  sede text,
  p text,
  t text,
  n text,
  u integer,
  f date DEFAULT CURRENT_DATE,
  e date,
  pr numeric DEFAULT 0,
  c numeric DEFAULT 0
);

CREATE TABLE public."kits_ventas" (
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
  costo_confeccion numeric
);

CREATE TABLE public."perfiles" (
  user_id uuid NOT NULL,
  rol text NOT NULL,
  personal_id text
);

CREATE TABLE public."personal" (
  id text NOT NULL,
  nombres text NOT NULL,
  dni text,
  telefono text,
  especialidad text,
  rol text,
  precio_hora numeric DEFAULT 0,
  activo smallint DEFAULT 1,
  foto text,
  correo text,
  tipo_contrato character varying(50),
  fecha_inicio date,
  fecha_fin date,
  sueldo_fijo numeric(10,2) DEFAULT 0,
  jornada character varying(50),
  permite_varias_sedes boolean DEFAULT false
);

CREATE TABLE public."personal_anterior" (
  id text NOT NULL,
  nom text NOT NULL,
  dni text,
  tel text,
  esp text,
  rol text NOT NULL,
  precio numeric DEFAULT 0,
  activo integer DEFAULT 1
);

CREATE TABLE public."personal_certificaciones" (
  id text NOT NULL,
  personal_id text NOT NULL,
  certificacion text NOT NULL,
  entidad text,
  fecha_vencimiento date,
  estado character varying(30) DEFAULT 'Vigente'::character varying
);

CREATE TABLE public."personal_sedes" (
  id text NOT NULL,
  personal_id text NOT NULL,
  sede_id text NOT NULL,
  horario_resumen text,
  horas_semanales numeric(5,2) DEFAULT 0
);

CREATE TABLE public."preregistros" (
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

CREATE TABLE public."sedes" (
  id text NOT NULL,
  nombre text NOT NULL,
  direccion text,
  contacto text,
  tipo_alquiler text,
  costo_mensual numeric DEFAULT 0,
  codigo_corto character varying(10),
  centro_costo_id text,
  estado character varying(20) DEFAULT 'Activa'::character varying
);

CREATE TABLE public."sedes_anterior" (
  id text NOT NULL,
  nombre text NOT NULL,
  dir text,
  con text,
  tipo text DEFAULT 'Mensual'::text,
  costo numeric DEFAULT 0
);

CREATE OR REPLACE FUNCTION public.bump()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin update erp_meta set ver=ver+1 where id=1; return null; end $function$;

CREATE OR REPLACE FUNCTION public.carnet_publico(t text)
 RETURNS TABLE(codigo text, nombres text, apellidos text, categoria integer, deporte text, sede text, estado text, foto text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.id, a.nombres, a.apellidos, extract(year from a.fecha_nacimiento)::int, d.nombre, s.nombre, a.estado, a.foto
  from alumnos a left join deportes d on d.id=a.deporte_id left join sedes s on s.id=a.sede_id
  where length(t)=16 and a.qr_token=t $function$;

CREATE OR REPLACE FUNCTION public.mi_personal()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select personal_id from perfiles where user_id=auth.uid() $function$;

CREATE OR REPLACE FUNCTION public.mis_horarios()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select horario_id from horario_profesores where personal_id=mi_personal() $function$;

CREATE OR REPLACE FUNCTION public.rol_actual()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select rol from perfiles where user_id=auth.uid() $function$;

CREATE OR REPLACE FUNCTION public.validar_cruce_profesor()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_dia SMALLINT;
    v_inicio TIME;
    v_fin TIME;
    v_sede_id TEXT;
    v_conflicto RECORD;
BEGIN
    SELECT dia_semana, hora_inicio::TIME, hora_fin::TIME, sede_id
    INTO v_dia, v_inicio, v_fin, v_sede_id
    FROM public.horarios
    WHERE id = NEW.horario_id;

    IF v_dia IS NULL OR v_inicio IS NULL OR v_fin IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT h.id AS horario_codigo, s.nombre AS sede_nombre, h.hora_inicio, h.hora_fin
    INTO v_conflicto
    FROM public.horario_profesores hp
    JOIN public.horarios h ON hp.horario_id = h.id
    JOIN public.sedes s ON h.sede_id = s.id
    WHERE hp.personal_id = NEW.personal_id
      AND hp.id <> COALESCE(NEW.id, '')
      AND h.id <> NEW.horario_id
      AND h.dia_semana IS NOT NULL
      AND h.dia_semana = v_dia
      AND COALESCE(h.estado, 'Activo') = 'Activo'
      AND (h.hora_inicio::TIME < v_fin AND h.hora_fin::TIME > v_inicio)
      AND (
          h.sede_id <> v_sede_id
          OR h.hora_inicio::TIME <> v_inicio
          OR h.hora_fin::TIME <> v_fin
      )
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Cruce de horario: El profesor ya está asignado en % (% - %) en el bloque %',
            v_conflicto.sede_nombre, v_conflicto.hora_inicio, v_conflicto.hora_fin, v_conflicto.horario_codigo;
    END IF;

    RETURN NEW;
END;
$function$;

ALTER TABLE public."ajustes" ADD CONSTRAINT "ajustes_pkey" PRIMARY KEY (id);

ALTER TABLE public."alumnos" ADD CONSTRAINT "alumnos_pkey1" PRIMARY KEY (id);

ALTER TABLE public."alumnos" ADD CONSTRAINT "alumnos_qr_token_key" UNIQUE (qr_token);

ALTER TABLE public."alumnos" ADD CONSTRAINT "chk_dni_valido" CHECK (dni ~ '^\d{8}$'::text OR dni = ''::text);

ALTER TABLE public."alumnos" ADD CONSTRAINT "chk_nombres_validos" CHECK (nombres ~ '^[A-Za-zÁÉÍÓÚáéíóúÑñ\s\.\''\-]{2,60}$'::text);

ALTER TABLE public."alumnos_anterior" ADD CONSTRAINT "alumnos_dni_key" UNIQUE (dni);

ALTER TABLE public."alumnos_anterior" ADD CONSTRAINT "alumnos_pkey" PRIMARY KEY (id);

ALTER TABLE public."asistencias" ADD CONSTRAINT "asistencias_pkey1" PRIMARY KEY (id);

ALTER TABLE public."asistencias" ADD CONSTRAINT "asistencias_tipo_check" CHECK (tipo = ANY (ARRAY['A'::text, 'P'::text]));

ALTER TABLE public."asistencias_anterior" ADD CONSTRAINT "asistencias_pkey" PRIMARY KEY (id);

ALTER TABLE public."caja" ADD CONSTRAINT "caja_k_key" UNIQUE (k);

ALTER TABLE public."caja" ADD CONSTRAINT "caja_pkey" PRIMARY KEY (id);

ALTER TABLE public."caja_movimientos" ADD CONSTRAINT "caja_movimientos_pkey" PRIMARY KEY (id);

ALTER TABLE public."caja_movimientos" ADD CONSTRAINT "caja_movimientos_tipo_check" CHECK (tipo = ANY (ARRAY['I'::text, 'E'::text]));

ALTER TABLE public."centros_costo" ADD CONSTRAINT "centros_costo_pkey" PRIMARY KEY (id);

ALTER TABLE public."contratos_alquiler" ADD CONSTRAINT "contratos_alquiler_pkey" PRIMARY KEY (id);

ALTER TABLE public."cronograma_cuotas" ADD CONSTRAINT "cronograma_cuotas_pkey" PRIMARY KEY (id);

ALTER TABLE public."deportes" ADD CONSTRAINT "deportes_pkey1" PRIMARY KEY (id);

ALTER TABLE public."deportes_anterior" ADD CONSTRAINT "deportes_pkey" PRIMARY KEY (id);

ALTER TABLE public."erp_meta" ADD CONSTRAINT "erp_meta_pkey" PRIMARY KEY (id);

ALTER TABLE public."erp_state" ADD CONSTRAINT "erp_state_pkey" PRIMARY KEY (id);

ALTER TABLE public."horario_categorias" ADD CONSTRAINT "horario_categorias_pkey" PRIMARY KEY (horario_id, categoria);

ALTER TABLE public."horario_profesores" ADD CONSTRAINT "horario_profesores_pkey" PRIMARY KEY (id);

ALTER TABLE public."horarios" ADD CONSTRAINT "horarios_dia_semana_check" CHECK (dia_semana >= 1 AND dia_semana <= 7);

ALTER TABLE public."horarios" ADD CONSTRAINT "horarios_pkey1" PRIMARY KEY (id);

ALTER TABLE public."horarios_anterior" ADD CONSTRAINT "horarios_pkey" PRIMARY KEY (id);

ALTER TABLE public."kits" ADD CONSTRAINT "kits_pkey" PRIMARY KEY (id);

ALTER TABLE public."kits_ventas" ADD CONSTRAINT "kits_ventas_pkey" PRIMARY KEY (id);

ALTER TABLE public."perfiles" ADD CONSTRAINT "perfiles_pkey" PRIMARY KEY (user_id);

ALTER TABLE public."perfiles" ADD CONSTRAINT "perfiles_rol_check" CHECK (rol = ANY (ARRAY['ADM'::text, 'REC'::text, 'ENT'::text]));

ALTER TABLE public."personal" ADD CONSTRAINT "personal_dni_key1" UNIQUE (dni);

ALTER TABLE public."personal" ADD CONSTRAINT "personal_pkey1" PRIMARY KEY (id);

ALTER TABLE public."personal" ADD CONSTRAINT "personal_rol_check" CHECK (rol = ANY (ARRAY['ADM'::text, 'REC'::text, 'ENT'::text]));

ALTER TABLE public."personal_anterior" ADD CONSTRAINT "personal_dni_key" UNIQUE (dni);

ALTER TABLE public."personal_anterior" ADD CONSTRAINT "personal_pkey" PRIMARY KEY (id);

ALTER TABLE public."personal_certificaciones" ADD CONSTRAINT "personal_certificaciones_pkey" PRIMARY KEY (id);

ALTER TABLE public."personal_sedes" ADD CONSTRAINT "personal_sedes_pkey" PRIMARY KEY (id);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_apellidos_check" CHECK (length(apellidos) <= 60);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_apoderado_check" CHECK (length(apoderado) <= 80);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_celular_apoderado_check" CHECK (celular_apoderado ~ '^\d{1,9}$'::text);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_correo_apoderado_check" CHECK (length(correo_apoderado) <= 120);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_dni_check" CHECK (dni ~ '^\d{8}$'::text);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_modalidad_check" CHECK (modalidad = ANY (ARRAY['Presencial'::text, 'Virtual'::text]));

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_nombres_check" CHECK (length(nombres) <= 60);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_pkey" PRIMARY KEY (id);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_rutas_chk" CHECK ((doc_dni_frente IS NULL OR doc_dni_frente ~ '^preregistro/[a-z0-9]+/dni-[0-9]+\.(jpg|png|pdf)$'::text) AND (doc_seguro IS NULL OR doc_seguro ~ '^preregistro/[a-z0-9]+/seguro-[0-9]+\.(jpg|png|pdf)$'::text) AND (doc_ficha IS NULL OR doc_ficha ~ '^preregistro/[a-z0-9]+/ficha-[0-9]+\.(jpg|png|pdf)$'::text) AND (foto IS NULL OR foto ~ '^data:image/(jpeg|png);base64,'::text AND length(foto) < 200000));

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_seguro_check" CHECK (length(seguro) <= 60);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_sexo_check" CHECK (sexo = ANY (ARRAY['M'::text, 'F'::text]));

ALTER TABLE public."sedes" ADD CONSTRAINT "sedes_pkey1" PRIMARY KEY (id);

ALTER TABLE public."sedes_anterior" ADD CONSTRAINT "sedes_pkey" PRIMARY KEY (id);

ALTER TABLE public."alumnos" ADD CONSTRAINT "alumnos_deporte_id_fkey" FOREIGN KEY (deporte_id) REFERENCES deportes(id);

ALTER TABLE public."alumnos" ADD CONSTRAINT "alumnos_horario_id_fkey" FOREIGN KEY (horario_id) REFERENCES horarios(id);

ALTER TABLE public."alumnos" ADD CONSTRAINT "alumnos_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id);

ALTER TABLE public."alumnos_anterior" ADD CONSTRAINT "alumnos_dep_fkey" FOREIGN KEY (dep) REFERENCES deportes_anterior(id);

ALTER TABLE public."alumnos_anterior" ADD CONSTRAINT "alumnos_hor_fkey" FOREIGN KEY (hor) REFERENCES horarios_anterior(id);

ALTER TABLE public."alumnos_anterior" ADD CONSTRAINT "alumnos_sede_fkey" FOREIGN KEY (sede) REFERENCES sedes_anterior(id);

ALTER TABLE public."asistencias" ADD CONSTRAINT "asistencias_alumno_id_fkey" FOREIGN KEY (alumno_id) REFERENCES alumnos(id);

ALTER TABLE public."asistencias" ADD CONSTRAINT "asistencias_horario_id_fkey" FOREIGN KEY (horario_id) REFERENCES horarios(id);

ALTER TABLE public."asistencias" ADD CONSTRAINT "asistencias_personal_id_fkey" FOREIGN KEY (personal_id) REFERENCES personal(id);

ALTER TABLE public."asistencias_anterior" ADD CONSTRAINT "asistencias_h_fkey" FOREIGN KEY (h) REFERENCES horarios_anterior(id);

ALTER TABLE public."caja" ADD CONSTRAINT "caja_sede_fkey" FOREIGN KEY (sede) REFERENCES sedes_anterior(id) ON DELETE CASCADE;

ALTER TABLE public."caja_movimientos" ADD CONSTRAINT "caja_movimientos_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id);

ALTER TABLE public."contratos_alquiler" ADD CONSTRAINT "contratos_alquiler_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id) ON DELETE RESTRICT;

ALTER TABLE public."cronograma_cuotas" ADD CONSTRAINT "cronograma_cuotas_alumno_id_fkey" FOREIGN KEY (alumno_id) REFERENCES alumnos(id) ON DELETE CASCADE;

ALTER TABLE public."horario_categorias" ADD CONSTRAINT "horario_categorias_horario_id_fkey" FOREIGN KEY (horario_id) REFERENCES horarios(id) ON DELETE CASCADE;

ALTER TABLE public."horario_profesores" ADD CONSTRAINT "horario_profesores_horario_id_fkey" FOREIGN KEY (horario_id) REFERENCES horarios(id) ON DELETE CASCADE;

ALTER TABLE public."horario_profesores" ADD CONSTRAINT "horario_profesores_personal_id_fkey" FOREIGN KEY (personal_id) REFERENCES personal(id);

ALTER TABLE public."horarios" ADD CONSTRAINT "horarios_deporte_id_fkey" FOREIGN KEY (deporte_id) REFERENCES deportes(id);

ALTER TABLE public."horarios" ADD CONSTRAINT "horarios_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id);

ALTER TABLE public."horarios_anterior" ADD CONSTRAINT "horarios_dep_fkey" FOREIGN KEY (dep) REFERENCES deportes_anterior(id) ON DELETE CASCADE;

ALTER TABLE public."horarios_anterior" ADD CONSTRAINT "horarios_sede_fkey" FOREIGN KEY (sede) REFERENCES sedes_anterior(id) ON DELETE CASCADE;

ALTER TABLE public."kits" ADD CONSTRAINT "kits_aid_fkey" FOREIGN KEY (aid) REFERENCES alumnos_anterior(id);

ALTER TABLE public."kits" ADD CONSTRAINT "kits_sede_fkey" FOREIGN KEY (sede) REFERENCES sedes_anterior(id);

ALTER TABLE public."kits_ventas" ADD CONSTRAINT "kits_ventas_alumno_id_fkey" FOREIGN KEY (alumno_id) REFERENCES alumnos(id);

ALTER TABLE public."kits_ventas" ADD CONSTRAINT "kits_ventas_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id);

ALTER TABLE public."perfiles" ADD CONSTRAINT "perfiles_personal_id_fkey" FOREIGN KEY (personal_id) REFERENCES personal(id);

ALTER TABLE public."perfiles" ADD CONSTRAINT "perfiles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public."personal_certificaciones" ADD CONSTRAINT "personal_certificaciones_personal_id_fkey" FOREIGN KEY (personal_id) REFERENCES personal(id) ON DELETE CASCADE;

ALTER TABLE public."personal_sedes" ADD CONSTRAINT "personal_sedes_personal_id_fkey" FOREIGN KEY (personal_id) REFERENCES personal(id) ON DELETE CASCADE;

ALTER TABLE public."personal_sedes" ADD CONSTRAINT "personal_sedes_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id) ON DELETE RESTRICT;

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_deporte_id_fkey" FOREIGN KEY (deporte_id) REFERENCES deportes(id);

ALTER TABLE public."preregistros" ADD CONSTRAINT "preregistros_sede_id_fkey" FOREIGN KEY (sede_id) REFERENCES sedes(id);

CREATE VIEW public."catalogo_publico" AS  SELECT 'S'::text AS tipo,
    sedes.id,
    sedes.nombre
   FROM sedes
UNION ALL
 SELECT 'D'::text AS tipo,
    deportes.id,
    deportes.nombre
   FROM deportes;

REVOKE ALL ON TABLE public."ajustes" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."ajustes" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."alumnos" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."alumnos" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."alumnos_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."alumnos_anterior" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."asistencias" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."asistencias" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."asistencias_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."asistencias_anterior" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."caja" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."caja" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."caja_movimientos" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."caja_movimientos" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."centros_costo" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."centros_costo" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."contratos_alquiler" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."contratos_alquiler" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."cronograma_cuotas" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."cronograma_cuotas" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."deportes" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."deportes" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."deportes_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."deportes_anterior" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."erp_meta" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."erp_meta" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."erp_state" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."erp_state" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."horario_categorias" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."horario_categorias" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."horario_profesores" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."horario_profesores" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."horarios" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."horarios" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."horarios_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."horarios_anterior" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."kits" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."kits" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."kits_ventas" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."kits_ventas" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."perfiles" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."perfiles" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."personal" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."personal" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."personal_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."personal_anterior" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."personal_certificaciones" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."personal_certificaciones" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."personal_sedes" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."personal_sedes" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."preregistros" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."preregistros" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."sedes" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."sedes" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."sedes_anterior" FROM anon, authenticated, service_role, PUBLIC;

ALTER TABLE public."sedes_anterior" ENABLE ROW LEVEL SECURITY;

GRANT DELETE ON TABLE public."ajustes" TO "anon";

GRANT INSERT ON TABLE public."ajustes" TO "anon";

GRANT REFERENCES ON TABLE public."ajustes" TO "anon";

GRANT SELECT ON TABLE public."ajustes" TO "anon";

GRANT TRIGGER ON TABLE public."ajustes" TO "anon";

GRANT TRUNCATE ON TABLE public."ajustes" TO "anon";

GRANT UPDATE ON TABLE public."ajustes" TO "anon";

GRANT DELETE ON TABLE public."ajustes" TO "authenticated";

GRANT INSERT ON TABLE public."ajustes" TO "authenticated";

GRANT REFERENCES ON TABLE public."ajustes" TO "authenticated";

GRANT SELECT ON TABLE public."ajustes" TO "authenticated";

GRANT TRIGGER ON TABLE public."ajustes" TO "authenticated";

GRANT TRUNCATE ON TABLE public."ajustes" TO "authenticated";

GRANT UPDATE ON TABLE public."ajustes" TO "authenticated";

GRANT DELETE ON TABLE public."ajustes" TO "service_role";

GRANT INSERT ON TABLE public."ajustes" TO "service_role";

GRANT REFERENCES ON TABLE public."ajustes" TO "service_role";

GRANT SELECT ON TABLE public."ajustes" TO "service_role";

GRANT TRIGGER ON TABLE public."ajustes" TO "service_role";

GRANT TRUNCATE ON TABLE public."ajustes" TO "service_role";

GRANT UPDATE ON TABLE public."ajustes" TO "service_role";

GRANT DELETE ON TABLE public."alumnos" TO "anon";

GRANT INSERT ON TABLE public."alumnos" TO "anon";

GRANT REFERENCES ON TABLE public."alumnos" TO "anon";

GRANT SELECT ON TABLE public."alumnos" TO "anon";

GRANT TRIGGER ON TABLE public."alumnos" TO "anon";

GRANT TRUNCATE ON TABLE public."alumnos" TO "anon";

GRANT UPDATE ON TABLE public."alumnos" TO "anon";

GRANT DELETE ON TABLE public."alumnos" TO "authenticated";

GRANT INSERT ON TABLE public."alumnos" TO "authenticated";

GRANT REFERENCES ON TABLE public."alumnos" TO "authenticated";

GRANT SELECT ON TABLE public."alumnos" TO "authenticated";

GRANT TRIGGER ON TABLE public."alumnos" TO "authenticated";

GRANT TRUNCATE ON TABLE public."alumnos" TO "authenticated";

GRANT UPDATE ON TABLE public."alumnos" TO "authenticated";

GRANT DELETE ON TABLE public."alumnos" TO "service_role";

GRANT INSERT ON TABLE public."alumnos" TO "service_role";

GRANT REFERENCES ON TABLE public."alumnos" TO "service_role";

GRANT SELECT ON TABLE public."alumnos" TO "service_role";

GRANT TRIGGER ON TABLE public."alumnos" TO "service_role";

GRANT TRUNCATE ON TABLE public."alumnos" TO "service_role";

GRANT UPDATE ON TABLE public."alumnos" TO "service_role";

GRANT DELETE ON TABLE public."alumnos_anterior" TO "anon";

GRANT INSERT ON TABLE public."alumnos_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."alumnos_anterior" TO "anon";

GRANT SELECT ON TABLE public."alumnos_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."alumnos_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."alumnos_anterior" TO "anon";

GRANT UPDATE ON TABLE public."alumnos_anterior" TO "anon";

GRANT DELETE ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."alumnos_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."alumnos_anterior" TO "service_role";

GRANT INSERT ON TABLE public."alumnos_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."alumnos_anterior" TO "service_role";

GRANT SELECT ON TABLE public."alumnos_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."alumnos_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."alumnos_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."alumnos_anterior" TO "service_role";

GRANT DELETE ON TABLE public."asistencias" TO "anon";

GRANT INSERT ON TABLE public."asistencias" TO "anon";

GRANT REFERENCES ON TABLE public."asistencias" TO "anon";

GRANT SELECT ON TABLE public."asistencias" TO "anon";

GRANT TRIGGER ON TABLE public."asistencias" TO "anon";

GRANT TRUNCATE ON TABLE public."asistencias" TO "anon";

GRANT UPDATE ON TABLE public."asistencias" TO "anon";

GRANT DELETE ON TABLE public."asistencias" TO "authenticated";

GRANT INSERT ON TABLE public."asistencias" TO "authenticated";

GRANT REFERENCES ON TABLE public."asistencias" TO "authenticated";

GRANT SELECT ON TABLE public."asistencias" TO "authenticated";

GRANT TRIGGER ON TABLE public."asistencias" TO "authenticated";

GRANT TRUNCATE ON TABLE public."asistencias" TO "authenticated";

GRANT UPDATE ON TABLE public."asistencias" TO "authenticated";

GRANT DELETE ON TABLE public."asistencias" TO "service_role";

GRANT INSERT ON TABLE public."asistencias" TO "service_role";

GRANT REFERENCES ON TABLE public."asistencias" TO "service_role";

GRANT SELECT ON TABLE public."asistencias" TO "service_role";

GRANT TRIGGER ON TABLE public."asistencias" TO "service_role";

GRANT TRUNCATE ON TABLE public."asistencias" TO "service_role";

GRANT UPDATE ON TABLE public."asistencias" TO "service_role";

GRANT DELETE ON TABLE public."asistencias_anterior" TO "anon";

GRANT INSERT ON TABLE public."asistencias_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."asistencias_anterior" TO "anon";

GRANT SELECT ON TABLE public."asistencias_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."asistencias_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."asistencias_anterior" TO "anon";

GRANT UPDATE ON TABLE public."asistencias_anterior" TO "anon";

GRANT DELETE ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."asistencias_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."asistencias_anterior" TO "service_role";

GRANT INSERT ON TABLE public."asistencias_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."asistencias_anterior" TO "service_role";

GRANT SELECT ON TABLE public."asistencias_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."asistencias_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."asistencias_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."asistencias_anterior" TO "service_role";

GRANT DELETE ON TABLE public."caja" TO "anon";

GRANT INSERT ON TABLE public."caja" TO "anon";

GRANT REFERENCES ON TABLE public."caja" TO "anon";

GRANT SELECT ON TABLE public."caja" TO "anon";

GRANT TRIGGER ON TABLE public."caja" TO "anon";

GRANT TRUNCATE ON TABLE public."caja" TO "anon";

GRANT UPDATE ON TABLE public."caja" TO "anon";

GRANT DELETE ON TABLE public."caja" TO "authenticated";

GRANT INSERT ON TABLE public."caja" TO "authenticated";

GRANT REFERENCES ON TABLE public."caja" TO "authenticated";

GRANT SELECT ON TABLE public."caja" TO "authenticated";

GRANT TRIGGER ON TABLE public."caja" TO "authenticated";

GRANT TRUNCATE ON TABLE public."caja" TO "authenticated";

GRANT UPDATE ON TABLE public."caja" TO "authenticated";

GRANT DELETE ON TABLE public."caja" TO "service_role";

GRANT INSERT ON TABLE public."caja" TO "service_role";

GRANT REFERENCES ON TABLE public."caja" TO "service_role";

GRANT SELECT ON TABLE public."caja" TO "service_role";

GRANT TRIGGER ON TABLE public."caja" TO "service_role";

GRANT TRUNCATE ON TABLE public."caja" TO "service_role";

GRANT UPDATE ON TABLE public."caja" TO "service_role";

GRANT DELETE ON TABLE public."caja_movimientos" TO "anon";

GRANT INSERT ON TABLE public."caja_movimientos" TO "anon";

GRANT REFERENCES ON TABLE public."caja_movimientos" TO "anon";

GRANT SELECT ON TABLE public."caja_movimientos" TO "anon";

GRANT TRIGGER ON TABLE public."caja_movimientos" TO "anon";

GRANT TRUNCATE ON TABLE public."caja_movimientos" TO "anon";

GRANT UPDATE ON TABLE public."caja_movimientos" TO "anon";

GRANT DELETE ON TABLE public."caja_movimientos" TO "authenticated";

GRANT INSERT ON TABLE public."caja_movimientos" TO "authenticated";

GRANT REFERENCES ON TABLE public."caja_movimientos" TO "authenticated";

GRANT SELECT ON TABLE public."caja_movimientos" TO "authenticated";

GRANT TRIGGER ON TABLE public."caja_movimientos" TO "authenticated";

GRANT TRUNCATE ON TABLE public."caja_movimientos" TO "authenticated";

GRANT UPDATE ON TABLE public."caja_movimientos" TO "authenticated";

GRANT DELETE ON TABLE public."caja_movimientos" TO "service_role";

GRANT INSERT ON TABLE public."caja_movimientos" TO "service_role";

GRANT REFERENCES ON TABLE public."caja_movimientos" TO "service_role";

GRANT SELECT ON TABLE public."caja_movimientos" TO "service_role";

GRANT TRIGGER ON TABLE public."caja_movimientos" TO "service_role";

GRANT TRUNCATE ON TABLE public."caja_movimientos" TO "service_role";

GRANT UPDATE ON TABLE public."caja_movimientos" TO "service_role";

GRANT DELETE ON TABLE public."catalogo_publico" TO "anon";

GRANT INSERT ON TABLE public."catalogo_publico" TO "anon";

GRANT REFERENCES ON TABLE public."catalogo_publico" TO "anon";

GRANT SELECT ON TABLE public."catalogo_publico" TO "anon";

GRANT TRIGGER ON TABLE public."catalogo_publico" TO "anon";

GRANT TRUNCATE ON TABLE public."catalogo_publico" TO "anon";

GRANT UPDATE ON TABLE public."catalogo_publico" TO "anon";

GRANT DELETE ON TABLE public."catalogo_publico" TO "authenticated";

GRANT INSERT ON TABLE public."catalogo_publico" TO "authenticated";

GRANT REFERENCES ON TABLE public."catalogo_publico" TO "authenticated";

GRANT SELECT ON TABLE public."catalogo_publico" TO "authenticated";

GRANT TRIGGER ON TABLE public."catalogo_publico" TO "authenticated";

GRANT TRUNCATE ON TABLE public."catalogo_publico" TO "authenticated";

GRANT UPDATE ON TABLE public."catalogo_publico" TO "authenticated";

GRANT DELETE ON TABLE public."catalogo_publico" TO "service_role";

GRANT INSERT ON TABLE public."catalogo_publico" TO "service_role";

GRANT REFERENCES ON TABLE public."catalogo_publico" TO "service_role";

GRANT SELECT ON TABLE public."catalogo_publico" TO "service_role";

GRANT TRIGGER ON TABLE public."catalogo_publico" TO "service_role";

GRANT TRUNCATE ON TABLE public."catalogo_publico" TO "service_role";

GRANT UPDATE ON TABLE public."catalogo_publico" TO "service_role";

GRANT DELETE ON TABLE public."centros_costo" TO "anon";

GRANT INSERT ON TABLE public."centros_costo" TO "anon";

GRANT REFERENCES ON TABLE public."centros_costo" TO "anon";

GRANT SELECT ON TABLE public."centros_costo" TO "anon";

GRANT TRIGGER ON TABLE public."centros_costo" TO "anon";

GRANT TRUNCATE ON TABLE public."centros_costo" TO "anon";

GRANT UPDATE ON TABLE public."centros_costo" TO "anon";

GRANT DELETE ON TABLE public."centros_costo" TO "authenticated";

GRANT INSERT ON TABLE public."centros_costo" TO "authenticated";

GRANT REFERENCES ON TABLE public."centros_costo" TO "authenticated";

GRANT SELECT ON TABLE public."centros_costo" TO "authenticated";

GRANT TRIGGER ON TABLE public."centros_costo" TO "authenticated";

GRANT TRUNCATE ON TABLE public."centros_costo" TO "authenticated";

GRANT UPDATE ON TABLE public."centros_costo" TO "authenticated";

GRANT DELETE ON TABLE public."centros_costo" TO "service_role";

GRANT INSERT ON TABLE public."centros_costo" TO "service_role";

GRANT REFERENCES ON TABLE public."centros_costo" TO "service_role";

GRANT SELECT ON TABLE public."centros_costo" TO "service_role";

GRANT TRIGGER ON TABLE public."centros_costo" TO "service_role";

GRANT TRUNCATE ON TABLE public."centros_costo" TO "service_role";

GRANT UPDATE ON TABLE public."centros_costo" TO "service_role";

GRANT DELETE ON TABLE public."contratos_alquiler" TO "anon";

GRANT INSERT ON TABLE public."contratos_alquiler" TO "anon";

GRANT REFERENCES ON TABLE public."contratos_alquiler" TO "anon";

GRANT SELECT ON TABLE public."contratos_alquiler" TO "anon";

GRANT TRIGGER ON TABLE public."contratos_alquiler" TO "anon";

GRANT TRUNCATE ON TABLE public."contratos_alquiler" TO "anon";

GRANT UPDATE ON TABLE public."contratos_alquiler" TO "anon";

GRANT DELETE ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT INSERT ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT REFERENCES ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT SELECT ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT TRIGGER ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT TRUNCATE ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT UPDATE ON TABLE public."contratos_alquiler" TO "authenticated";

GRANT DELETE ON TABLE public."contratos_alquiler" TO "service_role";

GRANT INSERT ON TABLE public."contratos_alquiler" TO "service_role";

GRANT REFERENCES ON TABLE public."contratos_alquiler" TO "service_role";

GRANT SELECT ON TABLE public."contratos_alquiler" TO "service_role";

GRANT TRIGGER ON TABLE public."contratos_alquiler" TO "service_role";

GRANT TRUNCATE ON TABLE public."contratos_alquiler" TO "service_role";

GRANT UPDATE ON TABLE public."contratos_alquiler" TO "service_role";

GRANT DELETE ON TABLE public."cronograma_cuotas" TO "anon";

GRANT INSERT ON TABLE public."cronograma_cuotas" TO "anon";

GRANT REFERENCES ON TABLE public."cronograma_cuotas" TO "anon";

GRANT SELECT ON TABLE public."cronograma_cuotas" TO "anon";

GRANT TRIGGER ON TABLE public."cronograma_cuotas" TO "anon";

GRANT TRUNCATE ON TABLE public."cronograma_cuotas" TO "anon";

GRANT UPDATE ON TABLE public."cronograma_cuotas" TO "anon";

GRANT DELETE ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT INSERT ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT REFERENCES ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT SELECT ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT TRIGGER ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT TRUNCATE ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT UPDATE ON TABLE public."cronograma_cuotas" TO "authenticated";

GRANT DELETE ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT INSERT ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT REFERENCES ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT SELECT ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT TRIGGER ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT TRUNCATE ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT UPDATE ON TABLE public."cronograma_cuotas" TO "service_role";

GRANT DELETE ON TABLE public."deportes" TO "anon";

GRANT INSERT ON TABLE public."deportes" TO "anon";

GRANT REFERENCES ON TABLE public."deportes" TO "anon";

GRANT SELECT ON TABLE public."deportes" TO "anon";

GRANT TRIGGER ON TABLE public."deportes" TO "anon";

GRANT TRUNCATE ON TABLE public."deportes" TO "anon";

GRANT UPDATE ON TABLE public."deportes" TO "anon";

GRANT DELETE ON TABLE public."deportes" TO "authenticated";

GRANT INSERT ON TABLE public."deportes" TO "authenticated";

GRANT REFERENCES ON TABLE public."deportes" TO "authenticated";

GRANT SELECT ON TABLE public."deportes" TO "authenticated";

GRANT TRIGGER ON TABLE public."deportes" TO "authenticated";

GRANT TRUNCATE ON TABLE public."deportes" TO "authenticated";

GRANT UPDATE ON TABLE public."deportes" TO "authenticated";

GRANT DELETE ON TABLE public."deportes" TO "service_role";

GRANT INSERT ON TABLE public."deportes" TO "service_role";

GRANT REFERENCES ON TABLE public."deportes" TO "service_role";

GRANT SELECT ON TABLE public."deportes" TO "service_role";

GRANT TRIGGER ON TABLE public."deportes" TO "service_role";

GRANT TRUNCATE ON TABLE public."deportes" TO "service_role";

GRANT UPDATE ON TABLE public."deportes" TO "service_role";

GRANT DELETE ON TABLE public."deportes_anterior" TO "anon";

GRANT INSERT ON TABLE public."deportes_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."deportes_anterior" TO "anon";

GRANT SELECT ON TABLE public."deportes_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."deportes_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."deportes_anterior" TO "anon";

GRANT UPDATE ON TABLE public."deportes_anterior" TO "anon";

GRANT DELETE ON TABLE public."deportes_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."deportes_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."deportes_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."deportes_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."deportes_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."deportes_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."deportes_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."deportes_anterior" TO "service_role";

GRANT INSERT ON TABLE public."deportes_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."deportes_anterior" TO "service_role";

GRANT SELECT ON TABLE public."deportes_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."deportes_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."deportes_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."deportes_anterior" TO "service_role";

GRANT DELETE ON TABLE public."erp_meta" TO "anon";

GRANT INSERT ON TABLE public."erp_meta" TO "anon";

GRANT REFERENCES ON TABLE public."erp_meta" TO "anon";

GRANT SELECT ON TABLE public."erp_meta" TO "anon";

GRANT TRIGGER ON TABLE public."erp_meta" TO "anon";

GRANT TRUNCATE ON TABLE public."erp_meta" TO "anon";

GRANT UPDATE ON TABLE public."erp_meta" TO "anon";

GRANT DELETE ON TABLE public."erp_meta" TO "authenticated";

GRANT INSERT ON TABLE public."erp_meta" TO "authenticated";

GRANT REFERENCES ON TABLE public."erp_meta" TO "authenticated";

GRANT SELECT ON TABLE public."erp_meta" TO "authenticated";

GRANT TRIGGER ON TABLE public."erp_meta" TO "authenticated";

GRANT TRUNCATE ON TABLE public."erp_meta" TO "authenticated";

GRANT UPDATE ON TABLE public."erp_meta" TO "authenticated";

GRANT DELETE ON TABLE public."erp_meta" TO "service_role";

GRANT INSERT ON TABLE public."erp_meta" TO "service_role";

GRANT REFERENCES ON TABLE public."erp_meta" TO "service_role";

GRANT SELECT ON TABLE public."erp_meta" TO "service_role";

GRANT TRIGGER ON TABLE public."erp_meta" TO "service_role";

GRANT TRUNCATE ON TABLE public."erp_meta" TO "service_role";

GRANT UPDATE ON TABLE public."erp_meta" TO "service_role";

GRANT DELETE ON TABLE public."erp_state" TO "anon";

GRANT INSERT ON TABLE public."erp_state" TO "anon";

GRANT REFERENCES ON TABLE public."erp_state" TO "anon";

GRANT SELECT ON TABLE public."erp_state" TO "anon";

GRANT TRIGGER ON TABLE public."erp_state" TO "anon";

GRANT TRUNCATE ON TABLE public."erp_state" TO "anon";

GRANT UPDATE ON TABLE public."erp_state" TO "anon";

GRANT DELETE ON TABLE public."erp_state" TO "authenticated";

GRANT INSERT ON TABLE public."erp_state" TO "authenticated";

GRANT REFERENCES ON TABLE public."erp_state" TO "authenticated";

GRANT SELECT ON TABLE public."erp_state" TO "authenticated";

GRANT TRIGGER ON TABLE public."erp_state" TO "authenticated";

GRANT TRUNCATE ON TABLE public."erp_state" TO "authenticated";

GRANT UPDATE ON TABLE public."erp_state" TO "authenticated";

GRANT DELETE ON TABLE public."erp_state" TO "service_role";

GRANT INSERT ON TABLE public."erp_state" TO "service_role";

GRANT REFERENCES ON TABLE public."erp_state" TO "service_role";

GRANT SELECT ON TABLE public."erp_state" TO "service_role";

GRANT TRIGGER ON TABLE public."erp_state" TO "service_role";

GRANT TRUNCATE ON TABLE public."erp_state" TO "service_role";

GRANT UPDATE ON TABLE public."erp_state" TO "service_role";

GRANT DELETE ON TABLE public."horario_categorias" TO "anon";

GRANT INSERT ON TABLE public."horario_categorias" TO "anon";

GRANT REFERENCES ON TABLE public."horario_categorias" TO "anon";

GRANT SELECT ON TABLE public."horario_categorias" TO "anon";

GRANT TRIGGER ON TABLE public."horario_categorias" TO "anon";

GRANT TRUNCATE ON TABLE public."horario_categorias" TO "anon";

GRANT UPDATE ON TABLE public."horario_categorias" TO "anon";

GRANT DELETE ON TABLE public."horario_categorias" TO "authenticated";

GRANT INSERT ON TABLE public."horario_categorias" TO "authenticated";

GRANT REFERENCES ON TABLE public."horario_categorias" TO "authenticated";

GRANT SELECT ON TABLE public."horario_categorias" TO "authenticated";

GRANT TRIGGER ON TABLE public."horario_categorias" TO "authenticated";

GRANT TRUNCATE ON TABLE public."horario_categorias" TO "authenticated";

GRANT UPDATE ON TABLE public."horario_categorias" TO "authenticated";

GRANT DELETE ON TABLE public."horario_categorias" TO "service_role";

GRANT INSERT ON TABLE public."horario_categorias" TO "service_role";

GRANT REFERENCES ON TABLE public."horario_categorias" TO "service_role";

GRANT SELECT ON TABLE public."horario_categorias" TO "service_role";

GRANT TRIGGER ON TABLE public."horario_categorias" TO "service_role";

GRANT TRUNCATE ON TABLE public."horario_categorias" TO "service_role";

GRANT UPDATE ON TABLE public."horario_categorias" TO "service_role";

GRANT DELETE ON TABLE public."horario_profesores" TO "anon";

GRANT INSERT ON TABLE public."horario_profesores" TO "anon";

GRANT REFERENCES ON TABLE public."horario_profesores" TO "anon";

GRANT SELECT ON TABLE public."horario_profesores" TO "anon";

GRANT TRIGGER ON TABLE public."horario_profesores" TO "anon";

GRANT TRUNCATE ON TABLE public."horario_profesores" TO "anon";

GRANT UPDATE ON TABLE public."horario_profesores" TO "anon";

GRANT DELETE ON TABLE public."horario_profesores" TO "authenticated";

GRANT INSERT ON TABLE public."horario_profesores" TO "authenticated";

GRANT REFERENCES ON TABLE public."horario_profesores" TO "authenticated";

GRANT SELECT ON TABLE public."horario_profesores" TO "authenticated";

GRANT TRIGGER ON TABLE public."horario_profesores" TO "authenticated";

GRANT TRUNCATE ON TABLE public."horario_profesores" TO "authenticated";

GRANT UPDATE ON TABLE public."horario_profesores" TO "authenticated";

GRANT DELETE ON TABLE public."horario_profesores" TO "service_role";

GRANT INSERT ON TABLE public."horario_profesores" TO "service_role";

GRANT REFERENCES ON TABLE public."horario_profesores" TO "service_role";

GRANT SELECT ON TABLE public."horario_profesores" TO "service_role";

GRANT TRIGGER ON TABLE public."horario_profesores" TO "service_role";

GRANT TRUNCATE ON TABLE public."horario_profesores" TO "service_role";

GRANT UPDATE ON TABLE public."horario_profesores" TO "service_role";

GRANT DELETE ON TABLE public."horarios" TO "anon";

GRANT INSERT ON TABLE public."horarios" TO "anon";

GRANT REFERENCES ON TABLE public."horarios" TO "anon";

GRANT SELECT ON TABLE public."horarios" TO "anon";

GRANT TRIGGER ON TABLE public."horarios" TO "anon";

GRANT TRUNCATE ON TABLE public."horarios" TO "anon";

GRANT UPDATE ON TABLE public."horarios" TO "anon";

GRANT DELETE ON TABLE public."horarios" TO "authenticated";

GRANT INSERT ON TABLE public."horarios" TO "authenticated";

GRANT REFERENCES ON TABLE public."horarios" TO "authenticated";

GRANT SELECT ON TABLE public."horarios" TO "authenticated";

GRANT TRIGGER ON TABLE public."horarios" TO "authenticated";

GRANT TRUNCATE ON TABLE public."horarios" TO "authenticated";

GRANT UPDATE ON TABLE public."horarios" TO "authenticated";

GRANT DELETE ON TABLE public."horarios" TO "service_role";

GRANT INSERT ON TABLE public."horarios" TO "service_role";

GRANT REFERENCES ON TABLE public."horarios" TO "service_role";

GRANT SELECT ON TABLE public."horarios" TO "service_role";

GRANT TRIGGER ON TABLE public."horarios" TO "service_role";

GRANT TRUNCATE ON TABLE public."horarios" TO "service_role";

GRANT UPDATE ON TABLE public."horarios" TO "service_role";

GRANT DELETE ON TABLE public."horarios_anterior" TO "anon";

GRANT INSERT ON TABLE public."horarios_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."horarios_anterior" TO "anon";

GRANT SELECT ON TABLE public."horarios_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."horarios_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."horarios_anterior" TO "anon";

GRANT UPDATE ON TABLE public."horarios_anterior" TO "anon";

GRANT DELETE ON TABLE public."horarios_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."horarios_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."horarios_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."horarios_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."horarios_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."horarios_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."horarios_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."horarios_anterior" TO "service_role";

GRANT INSERT ON TABLE public."horarios_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."horarios_anterior" TO "service_role";

GRANT SELECT ON TABLE public."horarios_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."horarios_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."horarios_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."horarios_anterior" TO "service_role";

GRANT DELETE ON TABLE public."kits" TO "anon";

GRANT INSERT ON TABLE public."kits" TO "anon";

GRANT REFERENCES ON TABLE public."kits" TO "anon";

GRANT SELECT ON TABLE public."kits" TO "anon";

GRANT TRIGGER ON TABLE public."kits" TO "anon";

GRANT TRUNCATE ON TABLE public."kits" TO "anon";

GRANT UPDATE ON TABLE public."kits" TO "anon";

GRANT DELETE ON TABLE public."kits" TO "authenticated";

GRANT INSERT ON TABLE public."kits" TO "authenticated";

GRANT REFERENCES ON TABLE public."kits" TO "authenticated";

GRANT SELECT ON TABLE public."kits" TO "authenticated";

GRANT TRIGGER ON TABLE public."kits" TO "authenticated";

GRANT TRUNCATE ON TABLE public."kits" TO "authenticated";

GRANT UPDATE ON TABLE public."kits" TO "authenticated";

GRANT DELETE ON TABLE public."kits" TO "service_role";

GRANT INSERT ON TABLE public."kits" TO "service_role";

GRANT REFERENCES ON TABLE public."kits" TO "service_role";

GRANT SELECT ON TABLE public."kits" TO "service_role";

GRANT TRIGGER ON TABLE public."kits" TO "service_role";

GRANT TRUNCATE ON TABLE public."kits" TO "service_role";

GRANT UPDATE ON TABLE public."kits" TO "service_role";

GRANT DELETE ON TABLE public."kits_ventas" TO "anon";

GRANT INSERT ON TABLE public."kits_ventas" TO "anon";

GRANT REFERENCES ON TABLE public."kits_ventas" TO "anon";

GRANT SELECT ON TABLE public."kits_ventas" TO "anon";

GRANT TRIGGER ON TABLE public."kits_ventas" TO "anon";

GRANT TRUNCATE ON TABLE public."kits_ventas" TO "anon";

GRANT UPDATE ON TABLE public."kits_ventas" TO "anon";

GRANT DELETE ON TABLE public."kits_ventas" TO "authenticated";

GRANT INSERT ON TABLE public."kits_ventas" TO "authenticated";

GRANT REFERENCES ON TABLE public."kits_ventas" TO "authenticated";

GRANT SELECT ON TABLE public."kits_ventas" TO "authenticated";

GRANT TRIGGER ON TABLE public."kits_ventas" TO "authenticated";

GRANT TRUNCATE ON TABLE public."kits_ventas" TO "authenticated";

GRANT UPDATE ON TABLE public."kits_ventas" TO "authenticated";

GRANT DELETE ON TABLE public."kits_ventas" TO "service_role";

GRANT INSERT ON TABLE public."kits_ventas" TO "service_role";

GRANT REFERENCES ON TABLE public."kits_ventas" TO "service_role";

GRANT SELECT ON TABLE public."kits_ventas" TO "service_role";

GRANT TRIGGER ON TABLE public."kits_ventas" TO "service_role";

GRANT TRUNCATE ON TABLE public."kits_ventas" TO "service_role";

GRANT UPDATE ON TABLE public."kits_ventas" TO "service_role";

GRANT DELETE ON TABLE public."perfiles" TO "anon";

GRANT INSERT ON TABLE public."perfiles" TO "anon";

GRANT REFERENCES ON TABLE public."perfiles" TO "anon";

GRANT SELECT ON TABLE public."perfiles" TO "anon";

GRANT TRIGGER ON TABLE public."perfiles" TO "anon";

GRANT TRUNCATE ON TABLE public."perfiles" TO "anon";

GRANT UPDATE ON TABLE public."perfiles" TO "anon";

GRANT DELETE ON TABLE public."perfiles" TO "authenticated";

GRANT INSERT ON TABLE public."perfiles" TO "authenticated";

GRANT REFERENCES ON TABLE public."perfiles" TO "authenticated";

GRANT SELECT ON TABLE public."perfiles" TO "authenticated";

GRANT TRIGGER ON TABLE public."perfiles" TO "authenticated";

GRANT TRUNCATE ON TABLE public."perfiles" TO "authenticated";

GRANT UPDATE ON TABLE public."perfiles" TO "authenticated";

GRANT DELETE ON TABLE public."perfiles" TO "service_role";

GRANT INSERT ON TABLE public."perfiles" TO "service_role";

GRANT REFERENCES ON TABLE public."perfiles" TO "service_role";

GRANT SELECT ON TABLE public."perfiles" TO "service_role";

GRANT TRIGGER ON TABLE public."perfiles" TO "service_role";

GRANT TRUNCATE ON TABLE public."perfiles" TO "service_role";

GRANT UPDATE ON TABLE public."perfiles" TO "service_role";

GRANT DELETE ON TABLE public."personal" TO "anon";

GRANT INSERT ON TABLE public."personal" TO "anon";

GRANT REFERENCES ON TABLE public."personal" TO "anon";

GRANT SELECT ON TABLE public."personal" TO "anon";

GRANT TRIGGER ON TABLE public."personal" TO "anon";

GRANT TRUNCATE ON TABLE public."personal" TO "anon";

GRANT UPDATE ON TABLE public."personal" TO "anon";

GRANT DELETE ON TABLE public."personal" TO "authenticated";

GRANT INSERT ON TABLE public."personal" TO "authenticated";

GRANT REFERENCES ON TABLE public."personal" TO "authenticated";

GRANT SELECT ON TABLE public."personal" TO "authenticated";

GRANT TRIGGER ON TABLE public."personal" TO "authenticated";

GRANT TRUNCATE ON TABLE public."personal" TO "authenticated";

GRANT UPDATE ON TABLE public."personal" TO "authenticated";

GRANT DELETE ON TABLE public."personal" TO "service_role";

GRANT INSERT ON TABLE public."personal" TO "service_role";

GRANT REFERENCES ON TABLE public."personal" TO "service_role";

GRANT SELECT ON TABLE public."personal" TO "service_role";

GRANT TRIGGER ON TABLE public."personal" TO "service_role";

GRANT TRUNCATE ON TABLE public."personal" TO "service_role";

GRANT UPDATE ON TABLE public."personal" TO "service_role";

GRANT DELETE ON TABLE public."personal_anterior" TO "anon";

GRANT INSERT ON TABLE public."personal_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."personal_anterior" TO "anon";

GRANT SELECT ON TABLE public."personal_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."personal_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."personal_anterior" TO "anon";

GRANT UPDATE ON TABLE public."personal_anterior" TO "anon";

GRANT DELETE ON TABLE public."personal_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."personal_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."personal_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."personal_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."personal_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."personal_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."personal_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."personal_anterior" TO "service_role";

GRANT INSERT ON TABLE public."personal_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."personal_anterior" TO "service_role";

GRANT SELECT ON TABLE public."personal_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."personal_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."personal_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."personal_anterior" TO "service_role";

GRANT DELETE ON TABLE public."personal_certificaciones" TO "anon";

GRANT INSERT ON TABLE public."personal_certificaciones" TO "anon";

GRANT REFERENCES ON TABLE public."personal_certificaciones" TO "anon";

GRANT SELECT ON TABLE public."personal_certificaciones" TO "anon";

GRANT TRIGGER ON TABLE public."personal_certificaciones" TO "anon";

GRANT TRUNCATE ON TABLE public."personal_certificaciones" TO "anon";

GRANT UPDATE ON TABLE public."personal_certificaciones" TO "anon";

GRANT DELETE ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT INSERT ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT REFERENCES ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT SELECT ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT TRIGGER ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT TRUNCATE ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT UPDATE ON TABLE public."personal_certificaciones" TO "authenticated";

GRANT DELETE ON TABLE public."personal_certificaciones" TO "service_role";

GRANT INSERT ON TABLE public."personal_certificaciones" TO "service_role";

GRANT REFERENCES ON TABLE public."personal_certificaciones" TO "service_role";

GRANT SELECT ON TABLE public."personal_certificaciones" TO "service_role";

GRANT TRIGGER ON TABLE public."personal_certificaciones" TO "service_role";

GRANT TRUNCATE ON TABLE public."personal_certificaciones" TO "service_role";

GRANT UPDATE ON TABLE public."personal_certificaciones" TO "service_role";

GRANT DELETE ON TABLE public."personal_sedes" TO "anon";

GRANT INSERT ON TABLE public."personal_sedes" TO "anon";

GRANT REFERENCES ON TABLE public."personal_sedes" TO "anon";

GRANT SELECT ON TABLE public."personal_sedes" TO "anon";

GRANT TRIGGER ON TABLE public."personal_sedes" TO "anon";

GRANT TRUNCATE ON TABLE public."personal_sedes" TO "anon";

GRANT UPDATE ON TABLE public."personal_sedes" TO "anon";

GRANT DELETE ON TABLE public."personal_sedes" TO "authenticated";

GRANT INSERT ON TABLE public."personal_sedes" TO "authenticated";

GRANT REFERENCES ON TABLE public."personal_sedes" TO "authenticated";

GRANT SELECT ON TABLE public."personal_sedes" TO "authenticated";

GRANT TRIGGER ON TABLE public."personal_sedes" TO "authenticated";

GRANT TRUNCATE ON TABLE public."personal_sedes" TO "authenticated";

GRANT UPDATE ON TABLE public."personal_sedes" TO "authenticated";

GRANT DELETE ON TABLE public."personal_sedes" TO "service_role";

GRANT INSERT ON TABLE public."personal_sedes" TO "service_role";

GRANT REFERENCES ON TABLE public."personal_sedes" TO "service_role";

GRANT SELECT ON TABLE public."personal_sedes" TO "service_role";

GRANT TRIGGER ON TABLE public."personal_sedes" TO "service_role";

GRANT TRUNCATE ON TABLE public."personal_sedes" TO "service_role";

GRANT UPDATE ON TABLE public."personal_sedes" TO "service_role";

GRANT DELETE ON TABLE public."preregistros" TO "anon";

GRANT INSERT ON TABLE public."preregistros" TO "anon";

GRANT REFERENCES ON TABLE public."preregistros" TO "anon";

GRANT SELECT ON TABLE public."preregistros" TO "anon";

GRANT TRIGGER ON TABLE public."preregistros" TO "anon";

GRANT TRUNCATE ON TABLE public."preregistros" TO "anon";

GRANT UPDATE ON TABLE public."preregistros" TO "anon";

GRANT DELETE ON TABLE public."preregistros" TO "authenticated";

GRANT INSERT ON TABLE public."preregistros" TO "authenticated";

GRANT REFERENCES ON TABLE public."preregistros" TO "authenticated";

GRANT SELECT ON TABLE public."preregistros" TO "authenticated";

GRANT TRIGGER ON TABLE public."preregistros" TO "authenticated";

GRANT TRUNCATE ON TABLE public."preregistros" TO "authenticated";

GRANT UPDATE ON TABLE public."preregistros" TO "authenticated";

GRANT DELETE ON TABLE public."preregistros" TO "service_role";

GRANT INSERT ON TABLE public."preregistros" TO "service_role";

GRANT REFERENCES ON TABLE public."preregistros" TO "service_role";

GRANT SELECT ON TABLE public."preregistros" TO "service_role";

GRANT TRIGGER ON TABLE public."preregistros" TO "service_role";

GRANT TRUNCATE ON TABLE public."preregistros" TO "service_role";

GRANT UPDATE ON TABLE public."preregistros" TO "service_role";

GRANT DELETE ON TABLE public."sedes" TO "anon";

GRANT INSERT ON TABLE public."sedes" TO "anon";

GRANT REFERENCES ON TABLE public."sedes" TO "anon";

GRANT SELECT ON TABLE public."sedes" TO "anon";

GRANT TRIGGER ON TABLE public."sedes" TO "anon";

GRANT TRUNCATE ON TABLE public."sedes" TO "anon";

GRANT UPDATE ON TABLE public."sedes" TO "anon";

GRANT DELETE ON TABLE public."sedes" TO "authenticated";

GRANT INSERT ON TABLE public."sedes" TO "authenticated";

GRANT REFERENCES ON TABLE public."sedes" TO "authenticated";

GRANT SELECT ON TABLE public."sedes" TO "authenticated";

GRANT TRIGGER ON TABLE public."sedes" TO "authenticated";

GRANT TRUNCATE ON TABLE public."sedes" TO "authenticated";

GRANT UPDATE ON TABLE public."sedes" TO "authenticated";

GRANT DELETE ON TABLE public."sedes" TO "service_role";

GRANT INSERT ON TABLE public."sedes" TO "service_role";

GRANT REFERENCES ON TABLE public."sedes" TO "service_role";

GRANT SELECT ON TABLE public."sedes" TO "service_role";

GRANT TRIGGER ON TABLE public."sedes" TO "service_role";

GRANT TRUNCATE ON TABLE public."sedes" TO "service_role";

GRANT UPDATE ON TABLE public."sedes" TO "service_role";

GRANT DELETE ON TABLE public."sedes_anterior" TO "anon";

GRANT INSERT ON TABLE public."sedes_anterior" TO "anon";

GRANT REFERENCES ON TABLE public."sedes_anterior" TO "anon";

GRANT SELECT ON TABLE public."sedes_anterior" TO "anon";

GRANT TRIGGER ON TABLE public."sedes_anterior" TO "anon";

GRANT TRUNCATE ON TABLE public."sedes_anterior" TO "anon";

GRANT UPDATE ON TABLE public."sedes_anterior" TO "anon";

GRANT DELETE ON TABLE public."sedes_anterior" TO "authenticated";

GRANT INSERT ON TABLE public."sedes_anterior" TO "authenticated";

GRANT REFERENCES ON TABLE public."sedes_anterior" TO "authenticated";

GRANT SELECT ON TABLE public."sedes_anterior" TO "authenticated";

GRANT TRIGGER ON TABLE public."sedes_anterior" TO "authenticated";

GRANT TRUNCATE ON TABLE public."sedes_anterior" TO "authenticated";

GRANT UPDATE ON TABLE public."sedes_anterior" TO "authenticated";

GRANT DELETE ON TABLE public."sedes_anterior" TO "service_role";

GRANT INSERT ON TABLE public."sedes_anterior" TO "service_role";

GRANT REFERENCES ON TABLE public."sedes_anterior" TO "service_role";

GRANT SELECT ON TABLE public."sedes_anterior" TO "service_role";

GRANT TRIGGER ON TABLE public."sedes_anterior" TO "service_role";

GRANT TRUNCATE ON TABLE public."sedes_anterior" TO "service_role";

GRANT UPDATE ON TABLE public."sedes_anterior" TO "service_role";

CREATE TRIGGER bump_ajustes AFTER INSERT OR DELETE OR UPDATE ON ajustes FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_alumnos AFTER INSERT OR DELETE OR UPDATE ON alumnos FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_asistencias AFTER INSERT OR DELETE OR UPDATE ON asistencias FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_caja_movimientos AFTER INSERT OR DELETE OR UPDATE ON caja_movimientos FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_deportes AFTER INSERT OR DELETE OR UPDATE ON deportes FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_horario_profesores AFTER INSERT OR DELETE OR UPDATE ON horario_profesores FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER trg_validar_cruce_profesor BEFORE INSERT OR UPDATE ON horario_profesores FOR EACH ROW EXECUTE FUNCTION validar_cruce_profesor();

CREATE TRIGGER bump_horarios AFTER INSERT OR DELETE OR UPDATE ON horarios FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_kits_ventas AFTER INSERT OR DELETE OR UPDATE ON kits_ventas FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_personal AFTER INSERT OR DELETE OR UPDATE ON personal FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE TRIGGER bump_sedes AFTER INSERT OR DELETE OR UPDATE ON sedes FOR EACH STATEMENT EXECUTE FUNCTION bump();

CREATE POLICY "esc_ajustes" ON "public"."ajustes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_ajustes" ON "public"."ajustes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_alumnos" ON "public"."alumnos" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text]))) WITH CHECK ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])));

CREATE POLICY "lee_alumnos" ON "public"."alumnos" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])) OR (horario_id IN ( SELECT mis_horarios() AS mis_horarios))));

CREATE POLICY "asis_adm_rec" ON "public"."asistencias" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text]))) WITH CHECK ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])));

CREATE POLICY "asis_ent" ON "public"."asistencias" AS PERMISSIVE FOR ALL TO "authenticated" USING (((rol_actual() = 'ENT'::text) AND (horario_id IN ( SELECT mis_horarios() AS mis_horarios)))) WITH CHECK (((rol_actual() = 'ENT'::text) AND (horario_id IN ( SELECT mis_horarios() AS mis_horarios))));

CREATE POLICY "acc_caja_movimientos" ON "public"."caja_movimientos" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text]))) WITH CHECK ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])));

CREATE POLICY "esc_centros_costo" ON "public"."centros_costo" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_centros_costo" ON "public"."centros_costo" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_contratos_alquiler" ON "public"."contratos_alquiler" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_contratos_alquiler" ON "public"."contratos_alquiler" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() = 'ADM'::text));

CREATE POLICY "esc_cronograma_cuotas" ON "public"."cronograma_cuotas" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text]))) WITH CHECK ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])));

CREATE POLICY "lee_cronograma_cuotas" ON "public"."cronograma_cuotas" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_deportes" ON "public"."deportes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_deportes" ON "public"."deportes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "lee_meta" ON "public"."erp_meta" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "leer_admin" ON "public"."erp_state" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() = 'ADM'::text));

CREATE POLICY "esc_horario_profesores" ON "public"."horario_profesores" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_horario_profesores" ON "public"."horario_profesores" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_horarios" ON "public"."horarios" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_horarios" ON "public"."horarios" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])) OR (id IN ( SELECT mis_horarios() AS mis_horarios))));

CREATE POLICY "acc_kits_ventas" ON "public"."kits_ventas" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text]))) WITH CHECK ((rol_actual() = ANY (ARRAY['ADM'::text, 'REC'::text])));

CREATE POLICY "ver_perfil" ON "public"."perfiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = auth.uid()) OR (rol_actual() = 'ADM'::text)));

CREATE POLICY "esc_personal" ON "public"."personal" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_personal" ON "public"."personal" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_personal_certificaciones" ON "public"."personal_certificaciones" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_personal_certificaciones" ON "public"."personal_certificaciones" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "esc_personal_sedes" ON "public"."personal_sedes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_personal_sedes" ON "public"."personal_sedes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "pre_admin" ON "public"."preregistros" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "pre_insert" ON "public"."preregistros" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK ((fecha_hora > (now() - '00:05:00'::interval)));

CREATE POLICY "esc_sedes" ON "public"."sedes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((rol_actual() = 'ADM'::text)) WITH CHECK ((rol_actual() = 'ADM'::text));

CREATE POLICY "lee_sedes" ON "public"."sedes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((rol_actual() IS NOT NULL));

CREATE POLICY "anon sube a preregistro" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "anon" WITH CHECK (((bucket_id = 'documentos'::text) AND ((storage.foldername(name))[1] = 'preregistro'::text)));

CREATE POLICY "docs_admin" ON "storage"."objects" AS PERMISSIVE FOR ALL TO "authenticated" USING (((bucket_id = 'documentos'::text) AND (rol_actual() = 'ADM'::text))) WITH CHECK (((bucket_id = 'documentos'::text) AND (rol_actual() = 'ADM'::text)));

SET check_function_bodies = true;
