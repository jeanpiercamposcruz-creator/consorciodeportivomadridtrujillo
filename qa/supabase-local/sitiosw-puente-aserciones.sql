DO $$
BEGIN
  IF (SELECT dia_semana FROM public.horarios WHERE id='HOR-PRUEBA') IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'Día incorrecto'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cronograma_cuotas WHERE id='CUO-PRUEBA-1' AND monto_abonado=100 AND saldo_pendiente=0)
    OR NOT EXISTS (SELECT 1 FROM public.cronograma_cuotas WHERE id='CUO-PRUEBA-2' AND monto_abonado=25 AND saldo_pendiente=75)
  THEN RAISE EXCEPTION 'Distribución de cuotas incorrecta'; END IF;
END $$;
