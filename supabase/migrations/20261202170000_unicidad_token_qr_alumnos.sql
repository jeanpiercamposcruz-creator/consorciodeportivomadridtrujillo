-- Cada QR funciona como credencial pública de consulta del carnet.
-- Reutiliza cualquier índice único existente sobre qr_token para evitar duplicarlo.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_index i
      JOIN pg_class t ON t.oid = i.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = i.indkey[0]
     WHERE n.nspname = 'public'
       AND t.relname = 'alumnos'
       AND a.attname = 'qr_token'
       AND i.indisunique
       AND i.indisvalid
       AND i.indnkeyatts = 1
  ) THEN
    RAISE NOTICE 'La unicidad de qr_token ya está garantizada.';
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.alumnos
      WHERE qr_token IS NOT NULL
      GROUP BY qr_token
      HAVING count(*) > 1
    ) THEN
      RAISE EXCEPTION 'Hay qr_token duplicados; revisar manualmente antes de crear el índice único.';
    END IF;

    CREATE UNIQUE INDEX alumnos_qr_token_uidx
      ON public.alumnos (qr_token)
      WHERE qr_token IS NOT NULL;
  END IF;
END
$$;
