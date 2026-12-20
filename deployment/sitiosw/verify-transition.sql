DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND 'anon'=ANY(roles) AND cmd IN ('INSERT','ALL')) THEN
    RAISE EXCEPTION 'Quedó una política de subida anónima directa';
  END IF;
  IF has_table_privilege('anon','public.preregistros','INSERT') OR has_table_privilege('anon','public.alumnos','SELECT') OR has_table_privilege('authenticated','public.alumnos','TRUNCATE') THEN
    RAISE EXCEPTION 'Permisos históricos incompatibles con la auditoría';
  END IF;
  IF to_regprocedure('public.preregistro_catalogo()') IS NULL THEN
    RAISE EXCEPTION 'Falta el catálogo público seguro';
  END IF;
END $$;
