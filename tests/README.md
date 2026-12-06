# Fixtures de integración QA

Las pruebas E2E que crean matrículas deben seleccionar un horario activo que coincida exactamente con la sede, el deporte y el año de nacimiento del alumno.

En el proyecto Supabase QA, la fixture financiera utiliza:
- Alumno temporal: nombre `QA`, apellido `Persistencia` (identidad exigida por la limpieza aislada).
- Sede: `SED-CSJ`.
- Deporte: `DEP-FUT`.
- Año de nacimiento: `2014`.
- Horario: `HOR-0001`.

No se deben crear fixtures de matrícula sin horario. La base rechaza esas altas; la interfaz también debe informar el requisito antes de intentar persistir.

## Reversiones de matrícula en PostgreSQL local

Usar un clúster local desechable con una base vacía llamada `erp_reversiones_test` y el cliente Node `pg` disponible en `NODE_PATH`. La prueba instala las migraciones de Caja sobre un esquema mínimo, crea roles y fixtures en esa base y usa dos conexiones para verificar el bloqueo concurrente. La base debe ser vacía al inicio de cada ejecución.

```sh
ERP_SQL_TEST_URL=postgresql://postgres@127.0.0.1:5432/erp_reversiones_test \
  node tests/sql/reversiones-matricula.mjs
```
