-- El guard del ledger verifica sede, alumno y saldo al reconocer el prefijo.
-- Exigir esa referencia también cuando se escribe directamente el concepto.
CREATE OR REPLACE FUNCTION public.fn_exigir_origen_reversion_campo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NEW.concepto = 'Reversión de pago de campo'
     AND (NEW.origen IS NULL OR NEW.origen NOT LIKE 'reversion-campo:%') THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'La reversión de campo debe identificar el ingreso original de Caja.';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_exigir_origen_reversion_campo() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_exigir_origen_reversion_campo
BEFORE INSERT ON public.caja_movimientos
FOR EACH ROW EXECUTE FUNCTION public.fn_exigir_origen_reversion_campo();
