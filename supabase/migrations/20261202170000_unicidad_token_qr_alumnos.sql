-- Cada QR funciona como credencial pública de consulta del carnet.
-- Evita que una colisión o escritura defectuosa asigne el mismo token a dos alumnos.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.alumnos
    WHERE qr_token IS NOT NULL
    GROUP BY qr_token
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay qr_token duplicados; revisar manualmente antes de crear el índice único.';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS alumnos_qr_token_uidx
  ON public.alumnos (qr_token)
  WHERE qr_token IS NOT NULL;
