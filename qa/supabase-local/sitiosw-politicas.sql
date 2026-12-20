-- Compatibilidad de políticas entre el esquema histórico SITIOSW y las migraciones auditadas.
-- Propuesta para el ensayo de actualización, aún sin aplicar en producción.
-- Se preservan las filas y se retiran permisos históricos que ya no corresponden.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['centros_costo','contratos_alquiler','personal_sedes','personal_certificaciones'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'esc_'||t,t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'lee_'||t,t);
    EXECUTE format('CREATE POLICY adm_total ON public.%I FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.perfiles p WHERE p.user_id = (SELECT auth.uid()) AND p.rol = ''ADM'')) WITH CHECK (EXISTS (SELECT 1 FROM public.perfiles p WHERE p.user_id = (SELECT auth.uid()) AND p.rol = ''ADM''))',t);
  END LOOP;
END $$;
-- La siguiente migración crea acc_cronograma_cuotas; descartar duplicados anteriores.
DROP POLICY IF EXISTS esc_cronograma_cuotas ON public.cronograma_cuotas;
DROP POLICY IF EXISTS lee_cronograma_cuotas ON public.cronograma_cuotas;

-- Storage: las migraciones posteriores alteran y eliminan estas políticas por su nombre.
DROP POLICY IF EXISTS "docs_admin" ON storage.objects;
DROP POLICY IF EXISTS "anon sube a preregistro" ON storage.objects;
CREATE POLICY documentos_adm_rec_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id='documentos' AND public.rol_actual()='ADM');
CREATE POLICY documentos_adm_rec_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='documentos' AND public.rol_actual()='ADM');
CREATE POLICY documentos_adm_rec_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='documentos' AND public.rol_actual()='ADM');
CREATE POLICY documentos_prereg_anon_insert ON storage.objects FOR INSERT TO anon
  WITH CHECK (bucket_id='documentos' AND name ~ '^preregistro/[a-z0-9]+/(dni|seguro|ficha)-[0-9]+\.(jpg|png|pdf)$');

-- Las políticas no limitan TRUNCATE ni permisos de DDL. Ajustar los grants
-- a los roles de la aplicación, manteniendo service_role y postgres intactos.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, PUBLIC;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
GRANT SELECT ON public.sedes, public.deportes TO anon;
GRANT INSERT ON public.preregistros TO anon;
