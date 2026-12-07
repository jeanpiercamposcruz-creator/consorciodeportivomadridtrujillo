INSERT INTO public.erp_meta (id, ver) VALUES (1, 0);
INSERT INTO public.ajustes (id, valor) VALUES ('fee', '5'::jsonb);
INSERT INTO public.sedes (id, nombre, estado, codigo_corto) VALUES
  ('SED-LOCAL-A', 'Sede sintética A', 'Activo', 'LCA'),
  ('SED-LOCAL-B', 'Sede sintética B', 'Activo', 'LCB');
INSERT INTO public.deportes (id, nombre) VALUES ('DEP-LOCAL', 'Fútbol');
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado) VALUES
  ('HOR-LOCAL-A', 'SED-LOCAL-A', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo'),
  ('HOR-LOCAL-B', 'SED-LOCAL-B', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12, '16:00', '17:00', '1', 'Activo');

-- El fixture de asistencia de campo requiere un horario de la fecha local actual.
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado)
VALUES ('HOR-LOCAL-HOY', 'SED-LOCAL-A', 'DEP-LOCAL', extract(year FROM CURRENT_DATE)::int - 12,
        '17:00', '18:00', extract(isodow FROM ((now() AT TIME ZONE 'America/Lima')::date))::int::text, 'Activo');

-- Catálogo sintético equivalente a los identificadores usados por la batería compartida.
INSERT INTO public.sedes (id, nombre, estado, codigo_corto) VALUES
  ('SED-CSJ', 'Sede de integración', 'Activo', 'CSJ'),
  ('SED-EST', 'Otra sede de integración', 'Activo', 'EST');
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

-- Una hora devengada en el mismo período que el egreso manual de planilla.
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado)
VALUES ('ZZ-HOR-REPORTES', 'SED-LOCAL-LEGADO', 'DEP-LOCAL', 2014, '16:00', '17:00', '1', 'Activo');
-- Horario sin matrículas ni asistencias para probar edición y persistencia UI;
-- ZZ-HOR-REPORTES mantiene su asignación y asistencia histórica inmutables.
INSERT INTO public.horarios (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado)
VALUES ('ZZ-HOR-EDITABLE', 'SED-LOCAL-LEGADO', 'DEP-LOCAL',
        extract(year FROM (now() AT TIME ZONE 'America/Lima'))::int - 8,
        '23:40', '23:50', '2', 'Activo');
INSERT INTO public.personal (id, nombres, rol, activo, precio_hora, tipo_contrato, fecha_inicio)
VALUES ('ZZ-PER-REPORTES', 'Personal sintético de reportes', 'ENT', 1, 8, 'Por horas', '2023-01-01');
INSERT INTO public.personal_sedes (id, personal_id, sede_id)
VALUES ('ZZ-SED-REPORTES', 'ZZ-PER-REPORTES', 'SED-LOCAL-LEGADO');
INSERT INTO public.horario_profesores (id, horario_id, personal_id)
VALUES ('ZZ-ASIG-EDITABLE', 'ZZ-HOR-EDITABLE', 'ZZ-PER-REPORTES');
INSERT INTO public.horario_profesores (id, horario_id, personal_id)
VALUES ('ZZ-ASIG-REPORTES', 'ZZ-HOR-REPORTES', 'ZZ-PER-REPORTES');
INSERT INTO public.asistencias (id, fecha, tipo, personal_id, horario_id, asistio)
VALUES ('ZZ-ASI-REPORTES', '2023-01-02', 'P', 'ZZ-PER-REPORTES', 'ZZ-HOR-REPORTES', true);

-- Fixture financiero Ronda 2: el contrato vigente es S/ 120, la columna legacy
-- de sede conserva S/ 10 y Caja registra el pago real una vez. El Dashboard
-- Gerencial debe presentar S/ 120 de alquiler sin duplicarlo en otros egresos.
INSERT INTO public.sedes (id,nombre,estado,codigo_corto,costo_mensual)
VALUES ('SED-QA-R2-FIN','Sede QA conciliación Ronda 2','Activo','QAR',10);
INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
SELECT 'QA-R2-CTR-FIN','SED-QA-R2-FIN',
       date_trunc('month', (now() AT TIME ZONE 'America/Lima')::date)::date,
       (date_trunc('month', (now() AT TIME ZONE 'America/Lima')::date) + interval '1 month - 1 day')::date,
       120,true;
INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
SELECT 'QA-R2-CTR-HIST','SED-QA-R2-FIN',
       date_trunc('month', current_date - interval '2 months')::date,
       (date_trunc('month', current_date - interval '1 month') - interval '1 day')::date,
       80,false;
INSERT INTO public.caja_movimientos (id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
VALUES ('00000000-0000-4000-8000-000000000002',
        (now() AT TIME ZONE 'America/Lima')::date,'SED-QA-R2-FIN','E','Pago de alquiler',
        'QA R2 conciliación',120,'manual');
