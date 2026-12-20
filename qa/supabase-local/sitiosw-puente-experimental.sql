-- Prototipo experimental para ensayo local. No ejecutar en SITIOSW.
-- Solo prepara dos diferencias conocidas. La transición completa sigue en revisión.
DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='horarios' AND column_name='dia_semana') IS DISTINCT FROM 'smallint' THEN
    RAISE EXCEPTION 'Se esperaba horarios.dia_semana smallint';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.alumnos a
    WHERE (coalesce(a.meses,0)>0 OR EXISTS (SELECT 1 FROM public.cronograma_cuotas q WHERE q.alumno_id=a.id))
      AND (a.meses IS NULL OR a.meses<0 OR a.costo_matricula IS NULL OR a.costo_matricula<0
        OR a.costo_mensualidad IS NULL OR a.costo_mensualidad<0 OR a.monto_pagado IS NULL
        OR a.monto_pagado<0 OR round(a.monto_pagado,2)>round(a.costo_matricula+a.costo_mensualidad*a.meses,2)
        OR (SELECT count(*) FROM public.cronograma_cuotas q WHERE q.alumno_id=a.id AND q.estado IS DISTINCT FROM 'Anulada') <> a.meses)
  ) THEN RAISE EXCEPTION 'Contrato o cantidad de cuotas requiere conciliación manual'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.cronograma_cuotas q JOIN public.alumnos a ON a.id=q.alumno_id
    WHERE q.estado IS NULL OR q.estado='Anulada' OR q.numero_cuota NOT BETWEEN 1 AND a.meses
      OR round(q.monto,2) IS DISTINCT FROM round(a.costo_mensualidad,2)
  ) OR EXISTS (
    SELECT 1 FROM public.cronograma_cuotas GROUP BY alumno_id,numero_cuota HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'Cuotas históricas requieren revisión manual'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.alumnos a
    WHERE (coalesce(a.meses,0)>0 OR EXISTS (SELECT 1 FROM public.cronograma_cuotas q WHERE q.alumno_id=a.id))
      AND round(a.monto_pagado,2) IS DISTINCT FROM (
        SELECT round(coalesce(sum(CASE WHEN c.tipo='I' THEN c.monto WHEN c.tipo='E' THEN -c.monto ELSE 0 END),0),2)
        FROM public.caja_movimientos c WHERE c.detalle=a.id
          AND c.concepto IN ('Matrícula / mensualidad','Reversión de pago de matrícula')
      )
  ) THEN RAISE EXCEPTION 'Caja y matrícula requieren conciliación manual'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.cronograma_cuotas q JOIN public.alumnos a ON a.id=q.alumno_id
    CROSS JOIN LATERAL (
      SELECT least(round(a.costo_mensualidad,2),greatest(0,round(
        least(greatest(0,round(a.monto_pagado-a.costo_matricula,2)),round(a.costo_mensualidad*a.meses,2))
        -a.costo_mensualidad*(q.numero_cuota-1),2))) AS abonado
    ) v
    WHERE q.estado IS DISTINCT FROM CASE WHEN round(a.costo_mensualidad-v.abonado,2)<=0.009 THEN 'Pagada'
      WHEN v.abonado>0.009 THEN 'Parcial' ELSE 'Pendiente' END
  ) THEN RAISE EXCEPTION 'Estados históricos de cuota requieren revisión manual'; END IF;
END $$;

ALTER TABLE public.horarios DROP CONSTRAINT horarios_dia_semana_check;
ALTER TABLE public.horarios ALTER COLUMN dia_semana TYPE text USING dia_semana::text;
ALTER TABLE public.horarios ADD CONSTRAINT horarios_dia_semana_check
  CHECK (dia_semana IS NULL OR dia_semana ~ '^[1-7]$');

ALTER TABLE public.cronograma_cuotas
  ADD COLUMN monto_abonado numeric,
  ADD COLUMN saldo_pendiente numeric;

WITH calculo AS (
  SELECT q.id, least(round(a.costo_mensualidad,2),greatest(0,round(
    least(greatest(0,round(a.monto_pagado-a.costo_matricula,2)),round(a.costo_mensualidad*a.meses,2))
    -a.costo_mensualidad*(q.numero_cuota-1),2))) AS abonado
  FROM public.cronograma_cuotas q JOIN public.alumnos a ON a.id=q.alumno_id
)
UPDATE public.cronograma_cuotas q
SET monto_abonado=c.abonado, saldo_pendiente=round(q.monto-c.abonado,2)
FROM calculo c WHERE c.id=q.id;

ALTER TABLE public.cronograma_cuotas
  ALTER COLUMN monto_abonado SET DEFAULT 0,
  ALTER COLUMN monto_abonado SET NOT NULL,
  ALTER COLUMN saldo_pendiente SET DEFAULT 0,
  ALTER COLUMN saldo_pendiente SET NOT NULL;
