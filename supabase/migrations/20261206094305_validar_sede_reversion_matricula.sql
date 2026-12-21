-- Conservar la sede contable del ingreso en cada reverso nuevo, incluso por REST.
-- El validador de reversiones existente verifica el vínculo y serializa los abonos
-- al bloquear el ingreso original antes de que se ejecute este trigger.
CREATE OR REPLACE FUNCTION public.fn_validar_sede_reversion_matricula()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sede_original text;
BEGIN
  IF NEW.concepto IS DISTINCT FROM 'Reversión de pago de matrícula' THEN
    RETURN NEW;
  END IF;

  IF NEW.origen IS NULL OR NEW.origen NOT LIKE 'reversion:%' THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La reversión de matrícula debe identificar el ingreso original de Caja.';
  END IF;

  SELECT sede_id INTO v_sede_original
  FROM public.caja_movimientos
  WHERE id = substring(NEW.origen FROM 11);

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La reversión no identifica un ingreso original de Caja.';
  END IF;

  IF NEW.sede_id IS DISTINCT FROM v_sede_original THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La reversión de matrícula debe registrarse en la misma sede del ingreso original.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_validar_sede_reversion_matricula() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_sede_reversion_matricula ON public.caja_movimientos;
CREATE TRIGGER trg_validar_sede_reversion_matricula
BEFORE INSERT ON public.caja_movimientos
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_sede_reversion_matricula();
