-- La cronología financiera debe proceder del reloj del servidor, nunca del cliente.
CREATE OR REPLACE FUNCTION public.fn_marcar_registro_caja()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.registrado_en := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_marcar_registro_caja() FROM PUBLIC, anon, authenticated;
