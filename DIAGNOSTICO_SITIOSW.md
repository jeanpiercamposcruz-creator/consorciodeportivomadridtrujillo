# Diagnóstico de SITIOSW — solo lectura

## Acceso
La conexión SQL volvió a funcionar. El conector pudo consultar metadatos y listar migraciones. `supabase_migrations.schema_migrations` no existe según `to_regclass` y el listado de migraciones está vacío. Esto no significa que el esquema esté vacío.

## Hallazgos
- Se observaron 29 objetos en information_schema.tables del esquema público, incluidas las vistas, y 28 tablas con RLS habilitado.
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

## Ensayo de transición parcial
[Diagnóstico aislado](https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/50572520111) completado. Se reconstruyó la estructura pública mediante metadatos, sin filas reales, con políticas y funciones relevantes. Es una reproducción parcial del entorno.

Se ensayó `qa/supabase-local/sitiosw-puente-experimental.sql` únicamente en la base efímera. Convierte el día numérico a texto conservando el valor y calcula abonos/saldos según el orden de cuotas y el pago acumulado. Verifica primero contrato, cuotas, estados y conciliación de Caja. La prueba sintética distribuyó correctamente S/125 entre dos cuotas de S/100 y rechazó una diferencia de Caja. No se ha probado sobre datos reales.

El ensayo individual de los 130 archivos arrojó 99 compatibles individualmente y 31 que requieren revisión sobre la estructura inicial. Algunos dependen de migraciones anteriores. Este conteo no representa 31 defectos independientes ni valida una secuencia de actualización.

La siguiente fase consiste en construir la secuencia incremental completa, revisar sus efectos sobre datos históricos y probarla de principio a fin con datos representativos. El puente es experimental y permanece fuera de `supabase/migrations`. No ejecutarlo en producción.
