INSERT INTO public.erp_meta (id, ver) VALUES (1, 0);
INSERT INTO public.ajustes (id, valor) VALUES ('fee', '5'::jsonb);
INSERT INTO public.sedes (id, nombre, estado) VALUES
  ('SED-LOCAL-A', 'Sede sintética A', 'Activo'),
  ('SED-LOCAL-B', 'Sede sintética B', 'Activo');
INSERT INTO public.deportes (id, nombre) VALUES ('DEP-LOCAL', 'Fútbol');
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado) VALUES
  ('HOR-LOCAL-A', 'SED-LOCAL-A', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo'),
  ('HOR-LOCAL-B', 'SED-LOCAL-B', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo');
