INSERT INTO public.erp_meta (id, ver) VALUES (1, 0);
INSERT INTO public.ajustes (id, valor) VALUES ('fee', '5'::jsonb);
INSERT INTO public.sedes (id, nombre, estado) VALUES
  ('SED-LOCAL-A', 'Sede sintética A', 'Activo'),
  ('SED-LOCAL-B', 'Sede sintética B', 'Activo');
INSERT INTO public.deportes (id, nombre) VALUES ('DEP-LOCAL', 'Fútbol');
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado) VALUES
  ('HOR-LOCAL-A', 'SED-LOCAL-A', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo'),
  ('HOR-LOCAL-B', 'SED-LOCAL-B', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo');

-- Catálogo sintético equivalente a los identificadores usados por la batería compartida.
INSERT INTO public.sedes (id, nombre, estado) VALUES
  ('SED-CSJ', 'Sede de integración', 'Activo'),
  ('SED-EST', 'Otra sede de integración', 'Activo');
INSERT INTO public.deportes (id, nombre) VALUES ('DEP-FUT', 'Fútbol de integración'), ('DEP-VOL', 'Vóley');
INSERT INTO public.horarios
  (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado) VALUES
  ('HOR-0001', 'SED-CSJ', 'DEP-FUT', 2014, '16:00', '17:00', '1', 'Activo'),
  ('HOR-0002', 'SED-EST', 'DEP-VOL', 2014, '16:00', '17:00', '1', 'Activo');
INSERT INTO public.alumnos
  (id, nombres, apellidos, dni, sexo, fecha_nacimiento, deporte_id, sede_id,
   horario_id, condicion, modalidad, estado, costo_matricula, costo_mensualidad,
   meses, monto_pagado, fecha_registro)
VALUES
  ('SINT-01', 'Ana', 'Sintética', '90123451', 'F', '2014-06-15', 'DEP-FUT', 'SED-CSJ',
   'HOR-0001', 'Ninguna', 'Formativo', 'Activo', 0, 0, 0, 0, CURRENT_DATE),
  ('SINT-02', 'Luis', 'Sintético', '90123452', 'M', '2014-06-15', 'DEP-VOL', 'SED-EST',
   'HOR-0002', 'Ninguna', 'Formativo', 'Inactivo', 0, 0, 0, 0, CURRENT_DATE);
