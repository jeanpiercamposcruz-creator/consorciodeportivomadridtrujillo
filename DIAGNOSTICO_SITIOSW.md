# Diagnóstico de SITIOSW — solo lectura

## Acceso
La conexión SQL volvió a funcionar. El conector pudo consultar metadatos y listar migraciones. `supabase_migrations.schema_migrations` no existe según `to_regclass` y el listado de migraciones está vacío. Esto no significa que el esquema esté vacío.

## Hallazgos
- Se observaron 29 tablas públicas y 28 tablas públicas con RLS habilitado. La consulta de metadatos incluyó también vistas cuando estaban disponibles.
- Existen alumnos, Caja, cronograma, sedes, personal y preregistros. Se revisaron nombres y tipos de columnas sin extraer datos personales.
- `horarios.dia_semana` es smallint en SITIOSW y text en la base de pruebas. Algunas migraciones usan operadores de expresión regular de texto sobre esa columna. Requiere adaptación y prueba antes de ejecutar.
- En SITIOSW no aparecen `cronograma_cuotas.monto_abonado`, `cronograma_cuotas.saldo_pendiente`, `caja_movimientos.registrado_en` ni `kits_ventas.estado` que figuran en la base de pruebas. Determinar cuáles corresponden a migraciones posteriores y sus valores iniciales seguros.
- La inspección de funciones y triggers mostró diferencias con la batería auditada. Comparar definiciones, políticas, restricciones e índices antes de diseñar la secuencia.
- Se observaron registros existentes en tablas financieras. No ejecutar migraciones que reinicialicen datos ni importar el baseline de QA sobre producción.

## Siguiente trabajo
1. Crear una copia aislada del esquema real, con datos sintéticos o anonimizados, y contrastarla con el estado final del candidato.
2. Preparar migraciones incrementales con precondiciones explícitas. Revisar la representación de días y las cuotas existentes antes de agregar restricciones.
3. Probar la transición y las regresiones en esa copia. Reconciliar las cuatro versiones exclusivas de main y verificar el historial de despliegue.
4. Confirmar respaldo recuperable, configuración de Edge Functions y destino Vercel. Presentar SQL y SHA exactos para autorización de producción.

No se realizaron escrituras en SITIOSW. La rama de entrega y el PR permanecen en revisión.
