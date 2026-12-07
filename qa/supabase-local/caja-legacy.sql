INSERT INTO public.sedes (id, nombre, estado, costo_mensual)
VALUES ('SED-LOCAL-LEGADO', 'Sede histórica sintética', 'Activo', 20);

INSERT INTO public.caja_movimientos (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
VALUES ('CAJA-LOCAL-LEGADO', '2023-01-01', 'SED-LOCAL-LEGADO', 'E', 'Pago de alquiler', NULL, 12.35, NULL);

-- Venta histórica para el control de anulación desde UI/RPC. Se siembra antes
-- de la migración de compatibilidad, con talla obsoleta e ingreso sin detalle.
INSERT INTO public.deportes (id, nombre)
VALUES ('DEP-LEGACY-KIT', 'Disciplina histórica de kits');
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado)
VALUES ('HOR-LEGACY-KIT', 'SED-LOCAL-LEGADO', 'DEP-LEGACY-KIT', 2010, '16:00', '17:00', '1', 'Activo');
INSERT INTO public.alumnos
  (id, nombres, apellidos, dni, sexo, fecha_nacimiento, deporte_id, sede_id, horario_id,
   condicion, modalidad, estado, costo_matricula, costo_mensualidad, meses, monto_pagado, fecha_registro)
VALUES
  ('ALU-LEGACY-KIT', 'Legado', 'Indumentaria', '90909999', 'M', '2010-01-01',
   'DEP-LEGACY-KIT', 'SED-LOCAL-LEGADO', 'HOR-LEGACY-KIT', 'Ninguna', 'Formativo',
   'Activo', 0, 0, 0, 0, '2023-01-01');
INSERT INTO public.kits_ventas
  (id, alumno_id, alumno_nombre, sede_id, prenda, talla, numero, fecha_pedido,
   precio_publico, costo_confeccion, estado)
VALUES
  ('QA-KIT-0000000000999', 'ALU-LEGACY-KIT', 'Legado Indumentaria', 'SED-LOCAL-LEGADO',
   'Polo', 'XXL', NULL, '2023-01-01', 19.99, 10, 'Activa');
INSERT INTO public.caja_movimientos (id, fecha, sede_id, tipo, concepto, detalle, monto, origen)
VALUES
  ('ING-LEGACY-KIT', '2023-01-01', 'SED-LOCAL-LEGADO', 'I', 'Indumentaria', NULL,
   19.99, 'kit|QA-KIT-0000000000999');
