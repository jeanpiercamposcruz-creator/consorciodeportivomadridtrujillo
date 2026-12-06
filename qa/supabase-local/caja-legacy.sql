INSERT INTO public.sedes (id, nombre, estado, costo_mensual)
VALUES ('SED-LOCAL-LEGADO', 'Sede histórica sintética', 'Activo', 20);

INSERT INTO public.caja_movimientos (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
VALUES ('CAJA-LOCAL-LEGADO', '2023-01-01', 'SED-LOCAL-LEGADO', 'E', 'Pago de alquiler', NULL, 12.35, NULL);
