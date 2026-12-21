-- El índice único compuesto (alumno_id, numero_cuota) ya cubre
-- búsquedas y operaciones referenciales por alumno_id (prefijo izquierdo).
DROP INDEX IF EXISTS public.cronograma_cuotas_alumno_id_idx;
