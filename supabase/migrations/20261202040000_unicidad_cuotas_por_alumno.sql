-- Una matrícula solo puede tener una cuota por número.
-- Evita duplicados lógicos incluso si dos clientes generan IDs distintos.
DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.cronograma_cuotas
     GROUP BY alumno_id, numero_cuota
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'No se puede crear la unicidad de cuotas: existen cuotas duplicadas por alumno y número; requiere revisión manual.';
  END IF;
END;
$guard$;

ALTER TABLE public.cronograma_cuotas
  ADD CONSTRAINT cronograma_cuotas_alumno_numero_key
  UNIQUE (alumno_id, numero_cuota);
