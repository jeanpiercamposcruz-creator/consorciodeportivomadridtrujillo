-- Filas enteramente sintéticas para el ensayo local.
INSERT INTO public.sedes(id,nombre) VALUES ('SED-PRUEBA','Sede prueba');
INSERT INTO public.deportes(id,nombre) VALUES ('DEP-PRUEBA','Deporte prueba');
INSERT INTO public.horarios(id,sede_id,deporte_id,categoria,dia_semana)
VALUES ('HOR-PRUEBA','SED-PRUEBA','DEP-PRUEBA',2020,3);
INSERT INTO public.alumnos(id,nombres,apellidos,dni,sede_id,deporte_id,horario_id,costo_matricula,costo_mensualidad,meses,monto_pagado)
VALUES ('ALU-PRUEBA','Alumno','Prueba','00000000','SED-PRUEBA','DEP-PRUEBA','HOR-PRUEBA',50,100,2,175);
INSERT INTO public.cronograma_cuotas(id,alumno_id,numero_cuota,fecha_vencimiento,monto,estado)
VALUES ('CUO-PRUEBA-1','ALU-PRUEBA',1,'2026-01-01',100,'Pagada'),
       ('CUO-PRUEBA-2','ALU-PRUEBA',2,'2026-02-01',100,'Parcial');
INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto)
VALUES ('CAJA-PRUEBA','2026-01-01','SED-PRUEBA','I','Matrícula / mensualidad','ALU-PRUEBA',175);
