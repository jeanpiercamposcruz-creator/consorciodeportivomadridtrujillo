-- Las validaciones de la UI también deben existir en la frontera SQL.
-- NOT VALID conserva filas legacy, pero aplica las reglas a altas y cambios.
ALTER TABLE public.kits_ventas
  ADD CONSTRAINT kits_ventas_prenda_valida_check
    CHECK (prenda IN ('Kit completo', 'Polo', 'Short', 'Calcetines')) NOT VALID,
  ADD CONSTRAINT kits_ventas_talla_valida_check
    CHECK (talla IN ('6', '8', '10', '12', '14', 'S', 'M', 'L', 'XL')) NOT VALID,
  ADD CONSTRAINT kits_ventas_fechas_validas_check
    CHECK (fecha_pedido IS NOT NULL
       AND (fecha_entrega IS NULL OR fecha_entrega >= fecha_pedido)) NOT VALID;

-- La exclusión del mismo alumno permitía duplicar el mismo número mediante
-- doble envío o dos sesiones. El bloqueo asesor ya serializa el número; al
-- retirar esa exclusión, la segunda operación ve la venta activa y falla.
CREATE OR REPLACE FUNCTION public.fn_validar_numero_camiseta_competitivo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_modalidad text;
  v_deporte text;
  v_anio integer;
BEGIN
  IF coalesce(NEW.estado, 'Activa') = 'Anulada'
     OR nullif(btrim(NEW.numero), '') IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT a.modalidad, a.deporte_id, extract(year FROM a.fecha_nacimiento)::integer
    INTO v_modalidad, v_deporte, v_anio
    FROM public.alumnos a WHERE a.id = NEW.alumno_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'El alumno asociado a la venta no existe.';
  END IF;
  IF v_modalidad = 'Competitivo' THEN
    IF v_anio IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'El alumno competitivo debe tener fecha de nacimiento para asignar número de camiseta.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('camiseta:' || v_deporte || ':' || btrim(NEW.numero), 0));
    IF EXISTS (
      SELECT 1 FROM public.kits_ventas k JOIN public.alumnos a ON a.id = k.alumno_id
       WHERE k.id <> NEW.id AND coalesce(k.estado, 'Activa') = 'Activa'
         AND btrim(coalesce(k.numero, '')) = btrim(NEW.numero)
         AND a.modalidad = 'Competitivo' AND a.deporte_id = v_deporte
         AND abs(extract(year FROM a.fecha_nacimiento)::integer - v_anio) <= 2
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Ese número de camiseta ya está ocupado en la misma disciplina y categorías de ±2 años.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_numero_camiseta_competitivo ON public.kits_ventas;
CREATE TRIGGER trg_validar_numero_camiseta_competitivo
BEFORE INSERT OR UPDATE OF alumno_id, numero, estado ON public.kits_ventas
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_numero_camiseta_competitivo();

REVOKE ALL ON FUNCTION public.fn_validar_numero_camiseta_competitivo() FROM PUBLIC, anon, authenticated;
