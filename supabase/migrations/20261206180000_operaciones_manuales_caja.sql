CREATE INDEX caja_reversion_manual_origen_idx ON public.caja_movimientos (origen)
  WHERE origen LIKE 'reversion-manual:%';

CREATE FUNCTION public.fn_validar_caja_manual()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  original public.caja_movimientos%ROWTYPE;
  revertido numeric;
BEGIN
  IF NEW.tipo IS NULL OR NEW.concepto IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Caja requiere tipo y concepto.';
  END IF;
  IF NEW.concepto IN ('Otros', 'Pago de alquiler', 'Planilla de entrenadores', 'Compras')
     OR coalesce(NEW.origen, '') LIKE 'reversion-manual:%'
     OR NEW.origen = 'manual' THEN
    IF NEW.id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       OR NEW.fecha IS NULL
       OR NEW.fecha NOT BETWEEN DATE '1900-01-01' AND (now() AT TIME ZONE 'America/Lima')::date
       OR NEW.sede_id IS NULL
       OR NEW.tipo NOT IN ('I', 'E')
       OR NEW.monto IS NULL OR NEW.monto <= 0 OR NEW.monto > 99999
       OR NEW.monto <> round(NEW.monto, 2)
       OR length(coalesce(NEW.detalle, '')) > 120 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Importe, fecha, sede o datos inválidos para el movimiento manual.';
    END IF;

    IF NEW.origen = 'manual'
       AND (NEW.concepto = 'Otros' OR
            (NEW.tipo = 'E' AND NEW.concepto IN ('Pago de alquiler', 'Planilla de entrenadores', 'Compras'))) THEN
      RETURN NEW;
    END IF;

    IF NEW.origen IS NULL OR NEW.origen NOT LIKE 'reversion-manual:%'
       OR NEW.concepto IS DISTINCT FROM 'Otros' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El movimiento manual requiere un origen y concepto válidos.';
    END IF;

    SELECT * INTO original FROM public.caja_movimientos
    WHERE id = substring(NEW.origen FROM length('reversion-manual:') + 1)
    FOR UPDATE;
    IF NOT FOUND
       OR original.tipo IS NULL OR original.tipo NOT IN ('I', 'E')
       OR original.monto IS NULL OR original.monto <= 0
       OR original.fecha IS NULL OR NEW.fecha < original.fecha
       OR NEW.sede_id IS DISTINCT FROM original.sede_id
       OR NEW.tipo = original.tipo
       OR NEW.detalle IS DISTINCT FROM original.detalle
       OR coalesce(original.origen, 'manual') <> 'manual'
       OR original.concepto IS NULL
       OR original.concepto NOT IN ('Otros', 'Pago de alquiler', 'Planilla de entrenadores', 'Compras') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La reversión debe corresponder al movimiento manual original de la misma sede.';
    END IF;

    SELECT coalesce(sum(monto), 0) INTO revertido FROM public.caja_movimientos
    WHERE origen LIKE 'reversion-manual:%' AND origen = NEW.origen;
    IF revertido + NEW.monto > original.monto THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La reversión supera el saldo del movimiento manual.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_caja_manual() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_validar_caja_manual
BEFORE INSERT ON public.caja_movimientos
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_caja_manual();

CREATE FUNCTION public.caja_registrar_manual(
  p_id uuid, p_fecha date, p_monto numeric,
  p_sede text DEFAULT NULL, p_tipo text DEFAULT NULL, p_concepto text DEFAULT NULL,
  p_detalle text DEFAULT NULL, p_original text DEFAULT NULL
)
RETURNS public.caja_movimientos
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  movimiento public.caja_movimientos%ROWTYPE;
  v_origen text := 'manual';
BEGIN
  IF public.rol_actual() IS DISTINCT FROM 'ADM' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caja requiere el rol ADM.';
  END IF;
  IF p_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Se requiere el identificador de operación.';
  END IF;
  -- Serializa reintentos de la misma operación antes de consultar el asiento.
  PERFORM pg_advisory_xact_lock(hashtextextended('caja-manual:' || p_id::text, 0));

  IF p_original IS NOT NULL THEN
    IF p_sede IS NOT NULL OR p_tipo IS NOT NULL OR p_concepto IS NOT NULL OR p_detalle IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La sede, tipo y detalle se toman del movimiento original.';
    END IF;
    SELECT sede_id, CASE tipo WHEN 'I' THEN 'E' WHEN 'E' THEN 'I' END, detalle
    INTO p_sede, p_tipo, p_detalle
    FROM public.caja_movimientos WHERE id = p_original;
    p_concepto := 'Otros';
    v_origen := 'reversion-manual:' || p_original;
  END IF;

  SELECT * INTO movimiento FROM public.caja_movimientos WHERE id = p_id::text;
  IF FOUND THEN
    IF ROW(movimiento.fecha, movimiento.sede_id, movimiento.tipo, movimiento.concepto,
           movimiento.detalle, movimiento.monto, movimiento.origen)
       IS DISTINCT FROM ROW(p_fecha, p_sede, p_tipo, p_concepto, p_detalle, p_monto, v_origen) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'La clave de operación ya corresponde a otro movimiento.';
    END IF;
    RETURN movimiento;
  END IF;

  INSERT INTO public.caja_movimientos (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
  VALUES (p_id::text, p_fecha, p_sede, p_tipo, p_concepto, p_detalle, p_monto, v_origen)
  RETURNING * INTO movimiento;
  RETURN movimiento;
END;
$$;

REVOKE ALL ON FUNCTION public.caja_registrar_manual(uuid, date, numeric, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caja_registrar_manual(uuid, date, numeric, text, text, text, text, text)
  TO authenticated;
