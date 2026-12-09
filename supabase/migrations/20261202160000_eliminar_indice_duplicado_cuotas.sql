-- La restricción UNIQUE cronograma_cuotas_alumno_numero_key ya crea
-- el índice necesario. El índice manual duplicado no aporta protección extra.
DROP INDEX IF EXISTS public.cronograma_cuotas_alumno_numero_uidx;
