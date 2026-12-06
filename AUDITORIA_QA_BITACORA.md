# Bitácora persistente de auditoría QA del ERP

> Documento de continuidad: actualizarlo en cada sesión con los cambios reales, rutas, commits, pruebas y pendientes. Antes de modificar código, revisar esta bitácora y el estado actual de la rama para evitar repetir trabajo.

## Límites permanentes del trabajo
- Repositorio: `jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo`.
- Rama de trabajo: `auditoria/primera-revision`. No modificar `main`.
- Backend: solo Supabase QA, proyecto `yiredilknlwbzwvwlqyx` (`https://yiredilknlwbzwvwlqyx.supabase.co`). Nunca escribir en producción.
- Vercel: solo Preview QA; no desactivar protecciones ni usar producción.
- No corregir masivamente registros históricos. Usarlos como evidencia y reforzar validaciones para nuevos registros.
- Fixtures temporales: identificadores QA únicos, validar propiedad/forma antes de borrar y comprobar ausencia final de residuos.
- No afirmar que una suite pasó si el job no terminó con `success`. Los tests omitidos no cuentan como aprobados.
- Objetivo: completar etapa 12 (integración y regresión) antes de recomendar producción.

## Historial de correcciones y verificaciones acumuladas

### Matrículas, cuotas y Caja
- Añadidas y verificadas en QA las columnas `cronograma_cuotas.monto_abonado` y `saldo_pendiente`.
- Distribución de abonos: matrícula primero y después cuotas en orden.
- Estados parciales y persistencia de importe abonado/saldo pendiente cubiertos.
- Reversiones de reducciones de pago generan egreso de Caja relacionado con el ingreso original; historial preservado.
- Verificadas concurrencia de reversiones y unicidad de cuotas por alumno/número.
- Trigger diferido exige cronograma completo y coherente para nuevas matrículas/cambios contractuales; no modifica legacy si no hay cambio contractual.
- Pruebas transaccionales de consistencia ficha/cuotas/Caja existentes en `tests/example.spec.ts`.
- Datos legacy observados con cronograma o caja incompletos no se corrigen en masa.

### Roles y acceso
- Único rol de autenticación permitido: `ADM`. Pruebas E2E rechazan tokens `REC`, `ENT` e invitado.
- `ENT` se conserva como cargo laboral de entrenador en `personal.rol`; no confundirlo con rol de acceso.
- No borrar perfiles legacy REC/ENT mientras se preserva compatibilidad histórica.

### Personal, contratos, horarios y asistencia
- Validaciones de contrato vigente para nuevas asignaciones de entrenador; legacy no-op protegido.
- Reglas de integridad de asistencia y pago de campo enlazadas con Caja.
- Prueba de asistencia ya ajustada a HTTP 400 de PostgREST para SQLSTATE 23514 (no HTTP 409).
- Planilla usa horas asistidas × tarifa por hora; no alterar fórmula de sueldo fijo/tarifa sin regla de negocio confirmada.
- Trigger `fn_validar_horario_alumno` exige horario válido para matrículas nuevas/cambios de sede, deporte o categoría. El horario debe estar activo y coincidir en sede, deporte y categoría (año de nacimiento).

### Ventas de indumentaria / kits
- Inmutabilidad de importes en venta activa; campos operativos como talla pueden editarse.
- Anulación genera egreso reverso enlazado; doble anulación no duplica reversos.
- Pruebas de precio, talla, anulación, discrepancia de Caja y rollback transaccional.
- Helper de verificación persistente expone talla y la prueba comprueba que `talla=L` persiste en Supabase y tras recarga.
- Helper de limpieza de ventas tolera fallo de escritura solo si la lectura confirma que no existe venta ni movimiento; si hay residuos, los protege y reporta.
- Ajustada la prueba de rollback de lote para aceptar rechazo de integridad 23503 o trigger de negocio 23514, ya que el trigger puede ejecutarse antes que la FK.

### Pre-registro y Storage
- Bucket `documentos` privado; reglas de acceso limitadas a prefijos de pre-registro y tipos/tamaño permitidos.
- Edge Function `preregistro-cleanup` con JWT obligatorio; RLS anónimo de inserción temporal y sin lectura.
- Rate limit 10 solicitudes/hora/IP probado; upload y limpieza real de Storage probados.
- Pendiente prueba HTTP completa del límite de 40 archivos/h/IP y revisar retención de `private.anon_rate_limits`.

### Dashboard y rendimiento
- Consulta de lote `erp_obtener_lote()` observada ~8.8 ms y payload ~44 KB en QA actual; polling 30–40 s.
- Cálculo de alquiler mensual cubierto por pruebas fuzz para histórico/actual/futuro y fallback. No prorratear sin regla de negocio confirmada.

## Sesión 2026-12-02 — continuidad E2E y fixture de camisetas

### Evidencia revisada
- Run GitHub Actions `46928350064`, commit `4263e4f89689a7ccdc1ecd026e619a702f913ab8`: lint, TypeScript, verificación de módulos y build exitosos; Playwright falló.
- Resultado Playwright: 43 passed, 1 failed, 23 did not run (corte por fallo).
- Único fallo: `tests/example.spec.ts:1402`, prueba “Bloquear dos ventas simultáneas del mismo número de camiseta en categorías competitivas próximas”.
- Causa: el fixture insertaba alumnos sin `horario_id`; trigger `fn_validar_horario_alumno` de migración `20261127203431_bloquear_matricula_sin_horario_nuevo.sql` rechazó con SQLSTATE 23514: “Toda matrícula nueva o cambio de sede, deporte o categoría requiere un horario válido.” La prueba no alcanzó a evaluar la concurrencia de camisetas.
- Prueba de inmutabilidad/talla de kit sí pasó en ese mismo run.

### Cambio aplicado
- Archivo: `public/app/03-datos-supabase.js`, función `probarNumeroCamisetaConcurrente()`.
- Commit: `e38f61761be7e3cc3a99c7ba3f036fffc64c9121`.
- Sustituido el fixture arbitrario (sede/deporte/cumpleaños fijos y sin horario) por selección de dos horarios activos de la misma sede/deporte con categorías distintas y distancia máxima de dos años.
- Los alumnos temporales ahora llevan `horario_id`, sede/deporte/categoría derivados de cada horario, satisfaciendo el trigger real.
- La prueba sigue creando dos ventas simultáneas con el mismo número 77 y verificando exactamente una aceptada/una rechazada.
- Limpieza temporal sigue eliminando kits y alumnos por IDs QA únicos y verifica ausencia posterior.
- No se cambió ninguna regla de negocio ni se alteraron datos existentes.

### Verificación pendiente de este cambio
- Workflow lanzado: run `46930584399`, commit `e38f61761be7e3cc3a99c7ba3f036fffc64c9121`, URL https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/46930584399
- Último estado visto: `in_progress`. No declarar aprobado hasta revisar conclusión y resumen Playwright.
- Riesgo a comprobar: que QA tenga dos horarios activos de categorías próximas en la misma sede y deporte. Si no hay par, mejorar fixture aislado de horarios o adaptar precondición sin debilitar reglas; no saltarse silenciosamente la prueba.
- Después de que pase esta prueba, revisar siguientes tests que quedaron sin ejecutar en el run fallido (especialmente Caja, Dashboard, matrículas/cuotas, conciliación y snapshot) y completar suite.

## Pendientes globales priorizados
1. Terminar suite E2E completa sin fallos ni residuos y comprobar ejecución completa.
2. Cerrar integración real matrícula ↔ cuotas ↔ Caja: alta, pagos parciales/múltiples, reversos, conciliación y persistencia tras recarga.
3. Cerrar asistencia ↔ pago campo ↔ Caja: altas, ediciones, reversos, eliminación protegida y persistencia.
4. Cerrar personal/contratos/asignaciones/planilla; documentar regla de negocio si hay sueldo fijo y tarifa por hora.
5. Auditar sedes/alquileres/horarios, alumnos, ventas/inventario, compras, Caja/reportes y dashboard.
6. Revisar seguridad: roles, RLS, Storage, Edge Functions, exposición de secretos, validación de inputs y migraciones.
7. Etapa 12: regresión e integración completa; preparar informe de diferencias QA/producción sin aplicar cambios a producción.

## Protocolo de actualización
En cada sesión:
1. Leer esta bitácora y obtener HEAD de la rama y últimos runs.
2. Identificar el primer fallo real o el siguiente módulo no cubierto.
3. Inspeccionar código/migraciones antes de cambiar; no repetir arreglos ya registrados.
4. Hacer el cambio mínimo seguro en esta rama y registrar commit + archivos.
5. Verificar lint/TypeScript/build/E2E/QA según corresponda.
6. Añadir aquí resultado, evidencias, pendientes y siguiente paso.


### Revisión posterior — 2026-12-02
- Run `46930584399` terminó `failure`: 43 passed, 1 failed, 23 did not run. Lint, TypeScript, verificación de módulos, build y arranque local pasaron.
- El primer arreglo de fixture (commit `e38f61761be7e3cc3a99c7ba3f036fffc64c9121`) resolvió el requisito de `horario_id`, pero introdujo una precondición demasiado estricta: exigir dos horarios activos en categorías próximas. QA no tiene ese par configurado, así que la prueba se detuvo antes de insertar datos.
- Evidencia exacta en log del job `143637777891`: “No hay dos horarios activos de categorías próximas en la misma sede y deporte...”. No hubo rechazo de la regla de unicidad; la prueba no alcanzó esa etapa.
- Segundo ajuste aplicado en `public/app/03-datos-supabase.js`, función `probarNumeroCamisetaConcurrente()`, commit `5bd887229ee4d9848494a20f44fca87d2069dda3`.
- El fixture ahora usa un único horario activo válido y crea dos alumnos QA competitivos de la misma categoría, mismo deporte y sede. Esto prueba un caso incluido en el rango ±2 (distancia 0), sin depender de que existan dos categorías próximas en el catálogo y sin debilitar la regla de negocio.
- Los alumnos temporales mantienen `horario_id` y nacimiento coherentes con el horario. Las dos ventas siguen intentando simultáneamente el número 77; se espera exactamente una aceptación y un rechazo.
- Pendiente: confirmar el nuevo run de Actions y verificar limpieza de los alumnos/ventas temporales. Si falla, inspeccionar el mensaje SQL exacto antes de tocar la regla.

- Segundo fixture en validación: commit `5bd887229ee4d9848494a20f44fca87d2069dda3`; run `46931301955` (en curso en la última consulta). La prueba usa un horario activo y dos alumnos de la misma categoría.
- Se revisó la limpieza del fixture: elimina primero las dos ventas temporales, luego los alumnos y consulta ambas tablas para comprobar cero residuos.
- Optimización CI: commit `5739914e9401f4417b52641b6a270f299250e032`, archivo `.github/workflows/playwright.yml`. Añadido `paths-ignore: AUDITORIA_QA_BITACORA.md` al evento push, para que registrar avances en la bitácora no dispare ejecuciones E2E redundantes contra Supabase QA. Cambios de código siguen disparando la batería.


### Revisión posterior — limpieza financiera del fixture de camisetas (2026-12-02)
- Run `46931301955`, commit `5bd887229ee4d9848494a20f44fca87d2069dda3`, terminó `failure`: 43 passed, 1 failed, 23 did not run. ESLint, TypeScript, verificación de módulos, build y arranque local pasaron.
- La prueba de matrícula y distribución de abonos/Caja en Supabase QA pasó (7.8 s). También pasó la prueba de asistencia de campo con persistencia, recuperación, reversión y nuevo pago (16.9 s).
- La prueba de camisetas llegó a insertar/probar concurrencia, pero falló en `finally`: intentó borrar directamente una fila de `kits_ventas`; el trigger financiero la rechazó con SQLSTATE 23514: “No se puede borrar una venta de indumentaria; debe anularse y conservarse su auditoría de Caja.”
- El rechazo es comportamiento correcto del ERP. El error estaba en la limpieza del fixture, no en la protección financiera. Los 23 tests siguientes no se ejecutaron por el corte al primer fallo.
- Corrección aplicada en `public/app/03-datos-supabase.js`, función `probarNumeroCamisetaConcurrente()`, commit `3a5b56b36bbe3a45f18e42ac85fad9a4d261e3b6`.
- La limpieza ahora reutiliza `window.__ERP_QA_PERSISTENCIA__.cleanupKit()`: anula la venta, comprueba el ingreso y egreso reverso exactos de Caja, y solo después retira el fixture mediante el lote ERP. Si una venta permanece, conserva los alumnos relacionados y reporta el problema; nunca fuerza un DELETE financiero directo.
- Nuevo run pendiente/en cola: `46932038315`, URL https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/46932038315. No declarar el arreglo validado hasta que termine Playwright y se comprueben residuos.
- El run `46931448548` (solo ajuste del workflow `paths-ignore`) continúa activo; el run de código puede quedar en cola por la exclusión mutua que protege Supabase QA.


### Recuperación de residuos del fixture anterior — 2026-12-02
- Consulta de solo lectura en Supabase QA detectó residuos del run fallido `46931301955`: dos alumnos `QA-SHIRT-1796231248248-A/B` y una venta `QA-KIT-1796231248248` en estado `Activa`. La segunda venta concurrente fue rechazada y no quedó persistida.
- La causa fue que el `finally` anterior se interrumpió al intentar el primer DELETE directo prohibido por el trigger financiero; por eso no llegó a retirar los alumnos. No se borró ni modificó ningún dato en esta inspección.
- Se añadió recuperación previa en `probarNumeroCamisetaConcurrente()`, commit `6a5a044b4930d47ff37f5bdac7d24c03b0fc7788`: busca exclusivamente alumnos con prefijo `QA-SHIRT-*`, localiza ventas `QA-KIT-*` vinculadas, ejecuta `cleanupKit()` para anulación + validación del ledger de Caja + retiro transaccional, y solo borra el alumno cuando ya no tiene ventas asociadas. Verifica al final que no queden alumnos QA-SHIRT.
- La limpieza final del nuevo fixture también usa `cleanupKit()`, y conserva alumnos si alguna venta no puede limpiarse.
- Pendiente: verificar en la siguiente ejecución CI que la recuperación retire estos residuos de forma auditada, que no queden movimientos huérfanos y que la prueba de concurrencia termine correctamente. El run `46932038315` corresponde al commit anterior de limpieza; el nuevo cambio generará una ejecución posterior.


- El run `46931448548` también terminó `failure` (43 passed, 1 failed, 23 did not run). Confirmó el efecto del residuo previo: ambas inserciones concurrentes fueron rechazadas con 23505 porque la venta temporal activa anterior ya ocupaba el número 77 en la misma disciplina/categoría. No fue una segunda aceptación ni un defecto del trigger; el fixture no aisló su estado.
- La consulta de solo lectura posterior confirmó que el único kit residual sigue siendo `QA-KIT-1796231248248` y que conserva sus dos alumnos vinculados. No se ejecutó limpieza manual ni SQL destructivo.
- El run `46932038315` está validando el cambio de limpieza auditada (commit `3a5b56b...`); el run `46932270734` está en cola con el cambio de recuperación previa (commit `6a5a044...`). Este último debe retirar el residual antes de competir por el número 77 y volver a verificar la limpieza.


## Inicio de cierre por módulos — 2026-12-02

### Módulo en curso: Matrículas (incluye cuotas, pagos y Caja)
- Se adopta cierre secuencial: no pasar al módulo siguiente hasta completar los criterios de cierre del módulo actual. No usar porcentajes estimados como sustituto de pruebas.
- No repetir sin motivo los escenarios ya registrados y aprobados; completar únicamente las brechas, y reejecutar regresión afectada por cambios.
- Estado de cobertura ya registrada para Matrículas: cálculo y estados del cronograma; abonos parciales matrícula→cuotas; trazabilidad de tramos; reversiones LIFO; persistencia/recuperación de Caja; round-trip de monto_abonado/saldo_pendiente; alta de matrícula con pago inicial y conciliación ficha-cuotas-Caja; rechazo de persistencia inducida; protección snapshot; rechazo de horario incompatible.
- Esquema QA consultado el 2026-12-02: cronograma_cuotas contiene monto_abonado NUMERIC NOT NULL DEFAULT 0 y saldo_pendiente NUMERIC NOT NULL DEFAULT 0. La presencia de columnas no equivale por sí sola al cierre funcional.
- Evidencia de CI actualizada: runs 46932038315 y 46932270734 terminaron failure en el test anterior de camisetas (43 passed, 1 failed, 23 did not run). En ambos, la batería se detuvo en tests/example.spec.ts:1402 antes de ejecutar el bloque de Matrículas (tests/example.spec.ts:1755–2386). Los tests financieros aislados 55–57 y payment-today-field pasaron, pero no sustituyen las pruebas E2E de Matrículas que quedaron sin ejecutar.
- Causa técnica del bloqueo: probarNumeroCamisetaConcurrente inserta kits_ventas directamente por REST, sin crear el ingreso de Caja correspondiente. Luego cleanupKit intenta anular la venta y el trigger la rechaza porque no existe un ingreso único y conciliado. Un residuo de ejecución anterior (venta QA-KIT sin ledger) también bloquea la recuperación previa. No borrar ni corregir manualmente estos registros; investigar un fixture transaccionalmente coherente y usar números de camiseta aislados, conservando cualquier residuo no limpiable.
- Se consultaron columnas de alumnos y kits_ventas para diseñar la reparación. No se modificaron datos de Supabase en esta sesión.
- Próximo paso antes de certificar Matrículas: desbloquear ejecución de las pruebas E2E pendientes sin debilitar reglas financieras; después completar casos pendientes de alta, edición contractual/no contractual, pagos completos/múltiples, reducción y reverso, persistencia después de recarga, consistencia de cronograma y Caja, concurrencia y limpieza de fixtures. Revisar conciliación de los datos QA sin tocar legacy.
- No declarar Matrículas 100% hasta ejecutar el bloque completo y superar todos los escenarios pendientes con CI exitoso y cero residuos.

### Continuación del cierre de Matrículas — 2026-12-02
- Se inspeccionó el run 46925099957. La ejecución no llegó a las pruebas profundas de Matrículas: falló en `tests/example.spec.ts:232` al intentar salir del formulario. El botón Cancelar estaba cubierto por un toast y un comprobante/modal residual (`#mod)); el fallo real fue sincronización de la navegación E2E, no una validación financiera del módulo.
- Se corrigió `tests/example.spec.ts`: la limpieza de diálogo ahora cierra explícitamente `#mod button[data-f="cl"]`, y `irDirectorio()` espera que desaparezca el toast transitorio antes de navegar. Esto evita clics interceptados por overlays y mantiene las pruebas sin guardar datos.
- Commit de la corrección: `f5f6aae9a08e27a9b76f5e9bcce7e27636bd3018`. Pendiente CI del commit.
- Inspección adicional del fixture de camisetas: `fn_auditar_anulacion_kit` exige un ingreso único en Caja, exactamente conciliado con sede, alumno, concepto y precio antes de permitir anulación; la reversión se crea automáticamente. La prueba de concurrencia inserta directamente `kits_ventas` sin crear el ingreso, por lo que su limpieza falla por diseño. Hay un registro QA residual `QA-KIT-1796231248248` activo sin movimiento de Caja; se mantiene intacto hasta preparar una recuperación controlada, sin tocar ventas reales.
- No se realizaron escrituras en Supabase en esta continuación. El esquema/trigger se consultó en modo solo lectura.
- Siguiente acción: comprobar CI del arreglo de navegación. Si supera el tramo inicial, resolver la preparación coherente del fixture de camisetas y ejecutar el bloque completo de Matrículas; luego atender cualquier fallo propio del módulo.

- Corrección adicional del fixture de Kits, para desbloquear la batería completa: el helper de concurrencia ahora reconoce únicamente ventas con ID `QA-KIT-<13 dígitos>` asociadas a alumnos `QA-SHIRT-*`. Si una de esas ventas está activa y carece totalmente de movimientos, crea un ingreso compensatorio exacto en Caja QA, ejecuta la anulación normal (que genera la reversión auditada) y luego la limpieza transaccional. Si hay ledger parcial/inconsistente, no lo modifica y conserva el fixture. Esto no se aplica a ventas reales ni a IDs que no cumplan el patrón QA.
- El patrón de validación de IDs temporales se corrigió para aceptar exactamente 13 dígitos.
- Commits: `3f661f2b3ee4a87bac45409867754c0e6ca52eb7` y `56d55e65f0c8658f96a70436a58b5bda2e171b2e`. El run `46934422418` se creó para el primer cambio; el run `46934321995` está ejecutando la corrección de navegación previa. Los cambios posteriores están en cola por la exclusión mutua del workflow, de modo que Supabase QA no recibe pruebas simultáneas.

- Se incorporó una prueba E2E persistente para el generador concurrente de IDs de matrícula: dos llamadas simultáneas a `siguiente_id_matricula` deben devolver códigos únicos con el prefijo del año y formato de seis dígitos. La prueba utiliza el helper QA existente y no crea alumnos ni modifica matrículas.
- Commit: `6fa5f3923f0c0425dd34ec703d0aaf4b5fd703d6`; run `46934491460` en cola después de la ejecución serial de Supabase QA.
- Revisión de triggers QA: alumnos tiene protección de contrato cuando hay pagos, validación de horario y constraint trigger diferido de cronograma; Caja tiene inmutabilidad de movimientos y validación de concepto/tipo/reversiones. La revisión fue solo lectura.

- Resultado posterior de la corrección de navegación: run `46934321995` avanzó más allá de los formularios iniciales de Matrículas y terminó en la prueba de concurrencia de camisetas (43 passed, 1 failed, 23 did not run). Esto confirma que el bloqueo de overlay/toast quedó superado; la causa restante era el ledger incompleto de Kits.
- El run `46934438562` está ejecutando el cambio que concilia de forma controlada los fixtures QA antes de su anulación. No se deben interpretar los 43 tests aprobados como cierre de Matrículas: el bloque E2E de matrícula continúa pendiente hasta que pase la batería completa.


### Correcciones posteriores — fallos de integración Matrículas (2026-12-02)
- Run `46934438562` terminó `failure`: 60 passed, 1 failed, 6 did not run. La prueba de concurrencia de camisetas ya pasó; el helper de conciliación financiera del fixture dejó de ser el bloqueo.
- El fallo restante fue la alta real de matrícula con pago inicial: el trigger `fn_validar_horario_alumno` rechazó la operación porque el test no seleccionaba horario. La precondición de negocio estaba actuando correctamente.
- Consulta de solo lectura en Supabase QA confirmó el horario activo `HOR-0001` en `SED-CSJ`, `DEP-FUT`, categoría 2014. El fixture usa fecha de nacimiento 2014-06-15, por lo que se corrigió el test para seleccionar explícitamente modalidad Formativo, estado Activo, sede/deporte y `HOR-0001`.
- Run `46934491460` terminó `failure` por un error de sintaxis introducido al añadir la prueba de concurrencia de IDs: expresión regular sin cierre en `tests/example.spec.ts` línea 263. El fallo ocurrió en ESLint/parsing, antes de ejecutar Playwright; no demuestra fallo del generador.
- Corrección aplicada en `tests/example.spec.ts`, commit `91f9ea346ab7ffeb82d1505079e92da8a8ea4d8c`: cerrada la expresión regular `^[0-9]{2}[0-9]{4}$` y añadida selección de horario válido al fixture de alta de matrícula. Se mantienen las validaciones de negocio sin debilitarlas.
- Verificación pendiente: workflow automático del commit `91f9ea346ab7ffeb82d1505079e92da8a8ea4d8c`. Revisar resultado completo y comprobar limpieza de fixture matrícula. No declarar cierre mientras haya pruebas omitidas o fallidas.


### Recuperación de integridad de la suite E2E — 2026-12-02
- La primera corrección de sintaxis quedó incompleta y los intentos intermedios de edición generaron duplicación estructural en `tests/example.spec.ts`; ESLint la detectó antes de Playwright. No se tocaron archivos de aplicación ni datos de Supabase en esos intentos.
- Para evitar acumular parches sobre un archivo dañado, se restauró `tests/example.spec.ts` desde el último ancestro limpio anterior a la prueba concurrente (`dcdd280a0ce7f5eac08e4a92995fdbd02fbe0aa5`), preservando las correcciones de navegación que ya existían en ese punto.
- Se reinsertó una sola prueba de concurrencia del RPC `siguiente_id_matricula`, comprobando dos IDs diferentes con formato de seis dígitos y prefijo anual.
- Se añadió al test de alta real de matrícula la selección explícita de modalidad, estado, sede, deporte y horario QA `HOR-0001`, que la consulta de QA confirmó activo y compatible con el alumno 2014.
- Validación estática previa al commit: longitud del archivo 123,747 caracteres; una sola aparición de cada prueba de concurrencia, nombres inválidos, fecha fuera de rango y horario incompatible. Commit de código: `dce6d8d37d55045d4f6722c498d605ebe89150d4`.
- Workflow correspondiente: run `46935325740`, URL https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/46935325740. Pendiente resultado completo.


### Cierre de brecha E2E: abonos sucesivos y reversión de reducción — 2026-12-02
- Run `46935765878` terminó con 63 pruebas aprobadas y 1 fallo por timeout de transporte al invocar `erp_persistir_lote` en el caso negativo de snapshot financiero; cuatro pruebas posteriores quedaron sin ejecutar. No hubo error SQL de integridad. El test agotó cinco intentos de 15 s (75 s totales) sin respuesta.
- Se inspeccionó la definición SQL vigente de `erp_persistir_lote`: la comprobación de `__expected_finanzas` rechaza el payload negativo con SQLSTATE `40001` antes de escribir. El timeout observado es de transporte, no evidencia que la regla de snapshot esté fallando. Se solicitó reejecutar el job fallido para separar transitorio de persistente.
- Consulta de solo lectura confirmó cero filas de alumnos temporales QA `QA/Persistencia`, cero cuotas/caja asociadas y cero venta temporal `QA-KIT-1796231248248`.
- Se añadió un test E2E real de extremo a extremo: crea una matrícula QA con S/70, registra un segundo abono de S/50 mediante el campo “abono de hoy”, reduce el acumulado de S/120 a S/90 y comprueba directamente en Supabase QA: dos ingresos (S/70 y S/50), un egreso de reversión S/30 vinculado al segundo ingreso, cuotas con S/40 abonados/S/50 pendientes en la primera y S/0/S/90 en la segunda, detalle de aplicación codificado por ingreso y saldo neto de Caja S/90. Luego recarga el ERP y verifica el acumulado persistido antes de limpiar exclusivamente el alumno temporal marcado QA.
- Commit de prueba: `192b9ce25aa8e95d7d013bfce6581d7c36e6af9d`; ajuste de recarga con sesión persistida: `3b13d82948d8597e8ab0c2048cbd988ab66c4a02`.
- Pendiente: ejecutar CI de este commit, corregir fallos de fixture o lógica encontrados y terminar los cuatro casos omitidos por el timeout. No declarar Matrículas 100% hasta que la batería completa pase y se verifique cero residuos.


- Diagnóstico del primer intento E2E de abonos sucesivos: run `46937242188` falló por timeout de 120 s en el test nuevo. La consulta QA mostró que la matrícula temporal quedó con S/70 y un solo ingreso; la secuencia no llegó al segundo abono. La causa probable se identificó en el flujo UI: `matPay` mantiene `PAYB` ocupado durante la animación y abre el comprobante modal después del toast; el test intentaba continuar antes de que el modal terminara de abrirse y bloqueara el formulario.
- Run `46937411630` reprodujo el mismo timeout porque su commit no contenía el cierre robusto del comprobante. Los dos runs dejaron fixtures marcados QA; no se tocaron registros históricos.
- Se corrigió el test para esperar explícitamente el comprobante tras cada abono positivo, cerrarlo y esperar que desaparezca antes de seguir. La reducción (delta negativo) no espera comprobante de cobro. Se añadió limpieza controlada de los dos DNI temporales ya conocidos (`82429610`, `11226060`) antes de la nueva ejecución; el helper valida ADM, nombres QA, DNI y código de matrícula del año antes de eliminar.
- Commit con espera explícita de comprobante: `759953b193c44ea7440883bbea6a0aaa217a006e`. El run `46938981810` está ejecutando una revisión anterior (`9826f21`) y no incluye todavía esta última corrección; esperar su conclusión y comprobar/limpiar su fixture antes de la siguiente ejecución.

- El run anterior `46937411630` volvió a dejar el fixture temporal DNI `78094439` con pago S/70; su commit todavía no contenía la espera explícita del comprobante. Se añadió ese DNI a la lista de limpieza controlada previa al test en el commit `00d66ae46fae47018fa2e74398173b2e4a1647b4`. La siguiente ejecución deberá limpiar los tres fixtures conocidos antes de crear uno nuevo.

- Corrección adicional del recorrido E2E: después del segundo abono positivo, `saveAlu()` vuelve al directorio; la prueba ahora localiza el DNI QA, reabre explícitamente la ficha, confirma el acumulado S/120 y recién entonces registra la reducción a S/90. También fija `m_hoy=0` para que el delta negativo no genere un cobro nuevo. Commit: `6aef009b168e8096f072debc27ebb723c67b8151`. Esta corrección está en la cola serial de CI detrás del run `46938981810`; el test completo aún no está aprobado.

- Resultado del run `46938981810`: volvió a fallar por timeout de 120 s en el test de abonos. La ejecución usó el commit anterior `9826f21`, cuya función `cerrarRecibo` cerraba el modal solo si ya estaba visible; podía regresar demasiado pronto mientras `PAYB` seguía bloqueado por la animación. Se confirmó en QA que esa ejecución dejó la matrícula temporal DNI `78094439` con un primer ingreso de S/70, además del fixture previo DNI `11226060`. No se alteraron esos registros manualmente.
- En la rama actual se reforzó el test: espera comprobante visible, lo cierra y espera su desaparición tras cada abono positivo; no espera recibo en la reducción. También reabre la ficha antes de reducir, fija `m_hoy=0`, limpia los tres DNI QA conocidos antes de crear el nuevo fixture y añade trazas por etapa para localizar cualquier bloqueo. Commits: `759953b193c44ea7440883bbea6a0aaa217a006e`, `6aef009b168e8096f072debc27ebb723c67b8151` y `00d66ae46fae47018fa2e74398173b2e4a1647b4`.
- Run `46940133941` está ejecutando el cambio de espera del comprobante (no incluye todavía la reapertura de ficha ni la limpieza del tercer fixture); run `46940250256` está pendiente para la versión instrumentada que sí incluye todas esas correcciones. No certificar el escenario hasta que esa versión supere CI y la consulta final confirme cero fixtures residuales.

- Run `46940133941` (commit `759953b`) superó el timeout de modal y completó el primer pago y el segundo abono; falló solo en la expectativa textual del toast. La UI mostró `Matrícula guardada con datos pendientes...` (comportamiento coherente con que el registro recién creado conserva `FRESH=id`), no la cadena exacta `Matrícula actualizada`. Se corrigió el test para aceptar cualquiera de los dos mensajes de éxito y se añadió navegación idempotente al directorio antes de reabrir la ficha para la reducción. Commit de ajuste: `004f9e8fd23d127003971f51cb613b4df1be37bb`; commit posterior de expectativa flexible: `5fe4a7a2764b2f471ce105bfcc45a8a03dc43449`.
- La limpieza de la matrícula creada por ese run sí se ejecutó en el bloque `finally`; consulta de solo lectura no encontró nuevos alumnos del test. El fixture anterior `78094439` sigue pendiente de limpieza controlada por el run `46940537267`, cuyo commit incluye ese DNI en la lista QA.

- En la revisión del test de abonos se detectó además un defecto del propio helper REST de prueba: consumía el cuerpo con `respuesta.text()` para el mensaje de aserción y después intentaba volver a leerlo con `respuesta.json()`. Se corrigió leyendo el cuerpo una sola vez y parseándolo con `JSON.parse`. Commit: `eb9fbc1e0e4de98c2ea30a3aabb513d2f47ba95f`. Esto evita un falso fallo después de que la persistencia haya respondido correctamente.

- La consulta QA detectó otro fixture temporal (`30305196`, alumno QA/Persistencia) posiblemente dejado por una ejecución cancelada de la cola de Actions; se añadió a la limpieza protegida en commit `d6082b86b53b9a27cbca7499934ff7fa9fe6a5b5`. No se borró manualmente. La limpieza se ejecuta con el helper de la aplicación QA y valida marcas exactas antes de eliminar.

- Run `46941370324` (commit `f2f8cd2`) terminó con ESLint, TypeScript, verificación de módulos, build y arranque local correctos. Playwright alcanzó 62 pruebas aprobadas y falló en `No mostrar éxito ni conservar matrícula si Supabase rechaza la persistencia` por el timeout genérico de 30 s; las seis pruebas seriales posteriores no se ejecutaron, incluida la prueba real de abonos/reducción. El fallo no demuestra que la persistencia sea incorrecta; revela que ese test no tenía timeout suficiente ni trazas para ubicar el paso lento.
- Se aumentó el timeout de esa prueba a 120 s y se añadieron trazas antes/después de abrir formulario, preparar ID, inducir el rechazo, verificar cero filas y limpiar. Commit: `c4a799cd4edd7f59d757523659151c2f8d344575`. Pendiente: obtener ejecución CI de este commit y revisar la etapa exacta si vuelve a fallar.
- Consulta de solo lectura en Supabase QA encontró dos fixtures anteriores todavía presentes (`260174` / DNI `78094439` y `260176` / DNI `30305196`), ambos QA/Persistencia con pago S/70 y un movimiento Caja. No se eliminaron manualmente. La prueba final de abonos incluye limpieza validada por helper para esos DNI antes de crear un nuevo fixture; sin embargo, al detenerse el run `46941370324` antes de la prueba final, esa limpieza aún no se ejecutó. Verificar su eliminación únicamente tras una ejecución completa de la limpieza protegida.
- En el run `46941370324`, las pruebas de cálculo financiero (distribución, orden LIFO y trazabilidad) aprobaron; la prueba de persistencia real de matrícula con pago inicial y conciliación ficha-cuotas-Caja también aprobó. La prueba integrada de dos abonos y reversión sigue sin ejecutarse en esa corrida.

- Run `46941370324` (commit `f2f8cd2`) ejecutó 69 pruebas en orden completo hasta el test negativo de persistencia: 62 passed, 1 failed, 6 did not run. El bloque Matrículas avanzó hasta completar alta real con pago inicial y conciliación ficha/cuotas/Caja (test 49, 4.4 s); cálculo/estados de cuotas, distribución de abonos, reversión LIFO y trazabilidad también pasaron. El fallo fue timeout de 30 s en `No mostrar éxito ni conservar matrícula si Supabase rechaza la persistencia`, mientras la capa de guardado intentaba restaurar el lote mediante `erp_obtener_lote` después del rechazo inducido de `erp_persistir_lote`. El código de `sb()` permite un timeout de 20 s y un reintento para lecturas, por lo que el test podía agotar 30 s sin que fallara la regla de negocio.
- Corrección: el test negativo ahora captura el snapshot real de Supabase antes de la escritura, simula el rechazo de persistencia y sirve ese snapshot a la recarga de recuperación; luego consulta directamente REST para comprobar que el alumno no existe. Se conserva el test de ausencia de éxito y rollback sin depender de una segunda lectura de red lenta. El test negativo se movió al final de la suite, después de la prueba de abonos sucesivos, para que un fallo aislado no omita la regresión anterior. Commits: `5a78f8b4ed0e14710e58b5bc9f810c478ce266c8` y `310a0bc8329c4c59d517bc1a6ac8e060532bc8c9`.
- La prueba de abonos sucesivos también se movió al final de `tests/example.spec.ts` para ejecutar primero la batería existente; se instrumentaron etapas sin registrar datos personales. El run `46941370324` no ejecutó esa prueba por el fallo previo; la próxima ejecución debe recorrer primero las 69 pruebas y terminar con ambos escenarios E2E nuevos.

- Brecha nueva de integridad identificada en Supabase QA: las políticas RLS permitían a ADM escribir directamente en `alumnos`, `cronograma_cuotas` y `caja_movimientos`; las cuotas tenían CHECKs locales pero no una restricción diferida que conciliara el pago acumulado, el orden de abonos y el ledger de Caja. Esto permitía que un cliente autorizado pudiera alterar una tabla sin actualizar las otras.
- Se añadió la migración `20261202180000_validar_integridad_financiera_matricula.sql` (commit `61b40f0523772307b3a7ba46a333abb358d3bd62`) y se aplicó exclusivamente al proyecto Supabase QA `yiredilknlwbzwvwlqyx`. Las restricciones diferidas verifican al final de la transacción: cantidad y orden de cuotas activas; monto, abono, saldo y estado esperados por distribución matrícula-primero; y saldo neto de ingresos/reversiones de Caja igual a `alumnos.monto_pagado`. Se activan ante cambios financieros de alumno, cuotas o movimientos de Caja y omiten filas huérfanas durante eliminación QA controlada.
- Pruebas transaccionales SQL en QA: se rechazó (23514) una cuota con abono fuera de distribución; se rechazó un cambio aislado del monto pagado; se rechazó un ingreso extra de Caja no conciliado. También se aceptó una operación positiva coherente (pago 70→80, cuota 1 20→30, ingreso adicional S/10) y se revirtió dentro de un bloque de prueba. Consulta posterior confirmó que el fixture quedó intacto: pago S/70, cuota 1 abonada S/20/saldo S/70, Caja neta S/70 y cero movimientos `QA-LEDGER-GUARD-*` residuales.
- Se amplió el E2E de alta con pago para intentar tres escrituras REST directas desincronizadas (alumno, cuota y Caja), que deben devolver HTTP 400. Commit de prueba: `eb4dc5264f792cc3df6245cc609b72871cbae4fa`; commit de aclaración: `4c633ef1c3c83682a7c0912cb35954371fa4c396`.
- El test de rechazo de persistencia que detuvo el run `46941370324` recibió timeout de 120 s y trazas por etapas (commit `c4a799cd4edd7f59d757523659151c2f8d344575`). El último run CI observado sigue siendo `46941370324` y no incluye la migración ni los nuevos tests. No se ha obtenido aún una ejecución CI del HEAD actual; no certificar hasta ejecutar la suite completa.

- Run `46942612536` (commit `c4a799c`) superó ESLint, TypeScript, verificación de módulos y build. Playwright llegó a 63 pruebas aprobadas. El test de rechazo de persistencia que antes agotaba 30 s sí completó el rechazo inducido, verificó cero filas y entró a su limpieza. La suite se detuvo después en `Rechazar actualizaciones de alumnos desde clientes sin snapshot financiero`: cinco llamadas HTTP a la RPC agotaron 15 s cada una (timeout de transporte, HTTP 0), no fue una respuesta de rechazo de negocio. Cinco pruebas seriales posteriores no se ejecutaron.
- Se ajustó el test de snapshot para usar tres ventanas de 30 s y un timeout total de 120 s, reintentando solo transporte/502/503/504. Commit: `f22495558e859b8a4a3aa281f1e2af74aef5b3cd`. Pendiente validar en CI si el aumento de tolerancia permite llegar a la prueba final de abonos.
- Se incorporó después la migración de integridad diferida y los tres tests REST negativos de escritura directa; estos cambios todavía no han aparecido en una ejecución CI. No confundir los 63 aprobados del run `46942612536` con la suite actual del HEAD.

- Corrección de lectura del log del run `46942612536`: las trazas `abriendo formulario`, `rechazo mostrado` e `iniciando limpieza` estaban insertadas accidentalmente en otros tests por una sustitución demasiado amplia; no eran evidencia de que el test “No mostrar éxito ni conservar matrícula” hubiera corrido. Se retiraron de los tests incorrectos y se colocaron dentro del test correcto. Commit: `178c68c8b64e89dd5fb7af13f3979cb485fedb6b`. No afirmar que ese test pasó en el run anterior.
- El test de snapshot remoto se movió al final de la regresión para que una demora de PostgREST no impida ejecutar antes las pruebas críticas de matrícula, abonos, reversión y Caja. Commit: `60f021f8f5b8eaf29d2ae1e8e59b6c1c677ed0ba`.
- Tras aplicar la migración financiera en QA, se registró su versión `20261202180000` en `supabase_migrations.schema_migrations` con nombre `validar_integridad_financiera_matricula`; la versión remota ya no queda sin registrar.

- Validación transaccional ampliada tras instalar la guardia diferida: sobre fixture QA existente (sin dejar cambios), se simuló segundo abono S/50 (pago acumulado S/70→S/120; cuota 1 abonada S/20→S/70; ingreso Caja S/50) y posterior reducción S/30 (pago final S/90; cuota 1 abonada S/40/saldo S/50; egreso S/30 vinculado al ingreso de S/50). `SET CONSTRAINTS ALL IMMEDIATE` aceptó la transacción coherente; un RAISE controlado revirtió todo. Lectura posterior confirmó fixture intacto en S/70, cuota abonada S/20/saldo S/70, Caja neta S/70 y cero movimientos `QA-LEDGER-GUARD-*` residuales.

- Nueva brecha de borrado: Caja no tiene FK directa a `alumnos` porque `detalle` es polimórfico. Una eliminación directa del alumno podía dejar ingresos/reversiones huérfanos. Se añadió `20261202183000_bloquear_eliminacion_alumno_con_caja.sql` (commit `540f23837968a913acbff97c375c58a599eb6173`), aplicada y registrada en `supabase_migrations.schema_migrations` QA. Un trigger BEFORE DELETE bloquea el borrado mientras existan movimientos de matrícula en Caja.
- Prueba SQL en QA: borrar directamente el alumno QA con ledger fue rechazado; eliminar Caja y cuotas primero y luego el alumno dentro de una única transacción fue aceptado, y toda la operación se revirtió deliberadamente. Lectura posterior confirmó alumno, dos cuotas y un movimiento Caja intactos. E2E añadió intento REST de DELETE directo y espera HTTP 400/mensaje de protección (commit `b903d19d1fd2f567ad571cc5f7f5455091d4a6c2`).

- Consulta final de QA tras las migraciones confirmó que siguen presentes dos fixtures de una ejecución interrumpida anterior: DNI `78094439` (ID `260174`) y DNI `30305196` (ID `260176`), ambos con pago S/70, dos cuotas y un ingreso Caja S/70 coherente. Se conservan por ahora: la limpieza protegida de ambos está programada al inicio del test integrado de abonos, pero esa prueba aún no ha corrido en el HEAD actual. No borrarlos por SQL.

- Nueva brecha de ledger (03-12-2026): se comprobó en QA que una actualización directa de `caja_movimientos.detalle` podía reasignar un ingreso de matrícula a un ID inexistente. La restricción diferida solo conciliaba el alumno indicado por NEW, por lo que no siempre comprobaba el alumno anterior. La prueba se ejecutó dentro de una transacción y se revirtió; el movimiento del fixture `260176` permaneció intacto.
- Corrección: migración `20261203100000_proteger_movimientos_financieros_matricula.sql` (commit `820492eaf33381db7e2e6021d3ac085ec3e32ca3`) agrega trigger BEFORE UPDATE para hacer inmutables los campos contables `detalle`, `concepto`, `tipo` y `monto` de ingresos/reversiones de matrícula. Las correcciones deben ser movimientos nuevos de reversión/ajuste; no se bloquean cambios descriptivos que no alteran la identidad ni el valor contable.
- Migración aplicada únicamente en Supabase QA `yiredilknlwbzwvwlqyx` y registrada como versión `20261203100000`, nombre `proteger_movimientos_financieros_matricula`.
- Pruebas SQL QA posteriores: reasignar `detalle` y modificar `monto` de un ingreso conciliado fueron rechazados por CHECK VIOLATION; el bloque completo se revirtió y lectura final confirmó el mismo movimiento, alumno, tipo e importe S/70.
- E2E amplió el test de integridad de matrícula para consultar el ingreso persistido y comprobar por PostgREST que no se puede reasignar a otro alumno ni alterar su importe. Commit de test: `1c5b984e3ade2ca49e6de1118f325af7bb705e0a`. Pendiente CI de este HEAD y ejecución del escenario integrado completo; Matrículas sigue sin certificación 100%.
- Prueba positiva adicional tras la nueva protección: se simuló en una sola transacción diferida el segundo abono S/50 (pago 70→120, cuota 1 abonada 20→70, ingreso Caja +50) y su reducción S/30 (pago 120→90, cuota 1 abonada 70→40/saldo 50, egreso de reversión S/30). `SET CONSTRAINTS ALL IMMEDIATE` al final aceptó el conjunto coherente; el bloque se revirtió deliberadamente y el fixture quedó en S/70. Una primera variante de la prueba forzó las restricciones a IMMEDIATE entre los pasos y falló porque validó un estado intermedio incompleto; se descartó como procedimiento de prueba incorrecto y se repitió con diferimiento de transacción, que es el modo real de trabajo de la aplicación.
- El HEAD de la rama quedó en `ad9808c6619874e31f540702cfe2a67680e0bb5d`. Las consultas de Actions por eventos `pull_request` y `push` no devolvieron ejecuciones para ese SHA; por tanto los E2E añadidos todavía no están validados en CI. El estado combinado de commits muestra preview Vercel `consorciodeportivomadridtrujillo-aolm` en success y el otro proyecto Vercel en pending; no se ejecutó despliegue manual ni se tocó producción.
- Análisis de CI previo: run `46948859134` (commit `178c68c`) pasó ESLint, TypeScript, verificación de módulos, instalación y build; Playwright falló al iniciar sesión porque la consulta GET a `perfiles` recibió HTTP 503 transitorio de PostgREST. El test serial se detuvo en el primer caso (13 passed, 1 failed, 55 did not run); no fue un fallo de autorización ni de lógica del módulo.
- Corrección de resiliencia: `public/app/03-datos-supabase.js` ahora permite un único reintento de la lectura del perfil ante errores transitorios de transporte/502/503/504, reutilizando el reintento acotado ya implementado en `sb()`; las escrituras siguen sin reintentos automáticos. Commit `183c47b7a299bcd731eb55f3203afc1b18e24f7e`.
- Regresión E2E: `tests/example.spec.ts` simula un primer HTTP 503 en el GET de perfil y deja pasar el segundo intento; el login debe llegar al dashboard. Commit `65a05af2d3c0310d77493c10013fdffb3e866021`. Esta nueva prueba todavía necesita ejecutarse en Actions.
- Seguimiento de CI tras los cambios del 03-12: el workflow `.github/workflows/playwright.yml` está activo y contempla `push` en `auditoria/**`, pero el listado de Actions de la rama sigue mostrando como última ejecución el run `46948859134` sobre SHA `178c68c`; no aparece ejecución para los commits nuevos `820492e`, `1c5b984`, `183c47b` o `65a05af`. No se debe tratar la compilación Preview como sustituto de Playwright. En el commit `65a05af`, Vercel `consorciodeportivomadridtrujillo-aolm` informa success y el proyecto Vercel principal sigue pending.
- Refuerzo de inmutabilidad (04-12-2026): la migración `20261203100000_proteger_movimientos_financieros_matricula.sql` ahora protege también `id`, `fecha`, `sede_id` y `origen`, además de `detalle`, `concepto`, `tipo` e `importe`. Se volvió a aplicar la definición actualizada en Supabase QA; la versión remota sigue registrada una sola vez como `20261203100000 / proteger_movimientos_financieros_matricula`.
- E2E amplía la verificación para impedir alterar `origen` (vínculo de trazabilidad) y borrar directamente un ingreso cuya eliminación desincronizaría el saldo neto de Caja. Commit `ea5dbdc66330af5c6c3b4dc02f12b0c18d7526c8`.
- SQL QA: se intentó alterar `origen` y borrar el ingreso S/70 del fixture `260176`; ambos cambios fueron rechazados. La lectura posterior confirmó el movimiento original intacto: ID `16bf84ab-190c-4a60-a42b-dad641c0b792`, alumno `260176`, concepto matrícula, tipo ingreso, monto S/70 y `origen` original conservado. El bloque terminó en rollback; no se tocó producción ni se borraron fixtures.
- CI se reactivó para cambios de código: run `47370027711` sobre commit `01dd7ede54dd84e92566fbbac23b941e1be5f248` estaba en curso el 04-12; instalación y auditoría npm finalizaron y el paso de remediación semver-segura estaba en progreso. Run `47370071044` fue creado para HEAD `ea5dbdc66330af5c6c3b4dc02f12b0c18d7526c8` y quedó pendiente detrás de la exclusión mutua del workflow. Aún no hay resultado Playwright nuevo; comprobar ambas ejecuciones antes de certificar.
- Diagnóstico del run `47240443958` (commit `65a05af`): ESLint, TypeScript, verificación de módulos, build y auditoría de dependencias pasaron. Playwright falló en el primer módulo porque el test simuló un 503 y luego dejó pasar la segunda consulta a Supabase real; PostgREST también respondió 503 en esa segunda petición. Por tanto, la prueba no aislaba el comportamiento de reintento y dependía de la disponibilidad externa. Se corrigió para que la primera lectura simulada devuelva 503 y la segunda una respuesta controlada 200 con rol ADM, validando el reintento sin depender del estado de PostgREST. Commit `218fe5014730835a3aea2f0c40f20bfd8933498a`.
- El run `47370027711` sobre commit `01dd7ede` superó npm audit/remediación, ESLint, TypeScript y verificación de módulos; estaba instalando Chromium para continuar al build y Playwright. El run `47370286429` sobre el HEAD `218fe501` quedó pendiente detrás de la exclusión mutua. El run intermedio `47370071044` fue cancelado al reemplazarse su turno pendiente por el commit más reciente; no constituye una prueba fallida.
- Se preservó la inmutabilidad histórica de migraciones: las definiciones posteriores se separaron en migraciones incrementales `20261204100000_reforzar_limites_pago_y_contrato_matricula.sql` y `20261204103000_reforzar_inmutabilidad_ledger_matricula.sql`; las migraciones originales `20261202180000` y `20261203100000` fueron restauradas a su contenido inicial. Ambas nuevas versiones se aplicaron y registraron en QA.
- Prueba de la primera versión del refuerzo contractual detectó un error PL/pgSQL: el trigger de Caja intentaba evaluar campos `OLD.costo_matricula` aunque el registro OLD pertenecía a `caja_movimientos`. Se corrigió anidando la comparación de campos de contrato dentro de una condición específica `TG_TABLE_NAME='alumnos' AND TG_OP='UPDATE'`. La migración incremental `20261204100000` se volvió a aplicar con la corrección.
- Repetición de pruebas SQL en QA tras la corrección: se rechazó pago acumulado S/231 sobre contrato S/230, se rechazó cambiar el costo de matrícula con pagos netos activos, se rechazó alterar `origen` del ingreso y se rechazó borrarlo directamente por desbalance de Caja. Todo se ejecutó en transacción y se revirtió; alumno `260176` permanece con S/70 pagados, matrícula S/50, mensualidad S/90 y 2 meses.
- Se añadieron pruebas E2E REST para pago superior al contrato y cambio de costo con saldo pagado (commit `7192cd0ec68241dcdddcc4238371521c238b2f2c`). La prueba del login tras 503 se hizo determinista en commit `218fe501`; un run previo había revelado que el segundo request seguía dependiendo de Supabase real y también recibió 503.
- Corrección de la prueba E2E de contrato pendiente de CI: commit `bb95dbe3d1c80ae233b8413d1400f87c051e2d35` contiene la corrección PL/pgSQL, y Actions run `47370751000` quedó pendiente para ese SHA. El run `47370027711` continuaba en progreso en instalación de Chromium; los runs intermedios cancelados fueron reemplazados por nuevos commits en la misma cola de exclusión mutua, no por fallos de código.
- Validación positiva de reversión total y cambio contractual: el primer intento combinó el reintegro y el cambio de costo en un mismo UPDATE y fue rechazado correctamente por el trigger BEFORE preexistente `fn_proteger_contrato_alumno_con_pagos()`, que exige revertir primero los pagos. Se repitió respetando el flujo real: actualizar pago acumulado a cero, cuota abonada a cero/saldo completo, insertar egreso de reversión vinculado al ingreso y forzar conciliación; en el paso posterior modificar el costo contractual. La transacción coherente fue aceptada y luego revertida. Fixture `260176` conservó S/70 pagados y contrato S/50.
- E2E añade también rechazo de monto pagado negativo (commit `c81c669d8df57ba3b43c6ddc5c55478cf4d6f75c`). Run Actions `47370880123` quedó pendiente para ese HEAD; la ejecución previa `47370027711` seguía ocupada en instalación de Chromium, con pasos estáticos ya aprobados.
- Regresión financiera tras los nuevos límites: se repitió la secuencia de segundo abono S/50 y reducción S/30 con las nuevas migraciones activas; la conciliación diferida aceptó el ledger y el rollback dejó el fixture en S/70. También se probó el límite superior exacto: pago total S/230 aceptado (matrícula S/50 + cuota 1 S/90 + cuota 2 S/90), Caja +S/160 y ambas cuotas pagadas. Todo fue revertido deliberadamente; no quedaron filas nuevas ni cambios en el fixture.
- E2E de integridad contractual actualizado: ahora verifica pago negativo, sobrepago, modificación de costo con saldo pagado, inmutabilidad de `origen` y rechazo de borrado del ingreso histórico; la consulta de contrato exige exactamente un alumno devuelto y se limpió el bloque temporal de edición. Commits relevantes `7192cd0e`, `c81c669d`, `d62474a9`, `c826750e`.
- HEAD actual al cierre de esta sesión: `c826750eb78a2cd93a3209e858a76765489ce135`. Actions run `47371242959` está pendiente para este SHA. El run `47370027711` (anterior, SHA `01dd7ede`) sigue reportándose en progreso en instalación de Chromium y bloquea la cola de exclusión mutua; los runs posteriores anteriores se cancelaron al ser reemplazados por el siguiente commit pendiente, no por fallos de test. No afirmar que el HEAD actual ya pasó CI.

- 06-12-2026: diagnóstico QA de solo lectura: proyecto ACTIVE_HEALTHY, SQL responde, 24 conexiones de 60 configuradas; búsqueda de logs históricos de conexión/schema cache del 04-12 sin resultados concluyentes. No se confirma disponibilidad REST ni causa raíz del 503.
- Se etiquetaron 25 casos funcionales existentes con @matriculas (commit 3bb9ebd) y se añadió al workflow una regresión focalizada previa a la general únicamente para auditoria/primera-revision (commit 7aa23bd). Ejecuta primero financial-math, payment-today-field y session-roles, después example.spec.ts --grep @matriculas --workers=1. Se mantiene la exclusión mutua QA y la regresión general. Verificada lectura del código remoto: 25 etiquetas. Run 47627929119 creado, pendiente de resultados; no se certifica ejecución ni cierre. No se modificaron datos ni producción.

- 06-12-2026: criterio de cierre actualizado por el usuario: los descuadres históricos exclusivamente QA se documentan como evidencia causal y no requieren reconstrucción de datos antiguos; sí se exige prevenir recurrencia en operaciones nuevas, validar integración con módulos dependientes y mantener producción/main intactos. Los fixtures nuevos deben permanecer aislados y limpiarse cuando sea seguro.
- Run 47628084800: auditoría dependencias, lint, TS y build aprobados; 8/8 pruebas independientes aprobadas; E2E focalizado 1 fallo de arranque y 24 no ejecutadas. Logs QA 08:25–08:35 UTC: PGRST003 30, PGRST002 12, fallos de carga schema cache por pool 7. SQL responde; causa inmediata pool PostgREST sin conexión, causa última no determinada. No se intervinieron sesiones ni datos.
- Se verificó que erp_obtener_lote es STABLE, SECURITY INVOKER, solo lectura. Se habilitó reintento acotado únicamente de esta RPC POST (e169312), se limpia sesión parcial si falla pull inicial (2e08dd3), se añadieron dos casos de resiliencia independientes (0d06535) y se eliminó mock de perfil de E2E real (88c9f52). Run 47628731594 pendiente. No se certifica hasta resultados completos. Las 8 pruebas previas no acreditan los dos nuevos casos.

- 06-12-2026, tras reinicio QA (08:41:52 UTC): run 47628731594, job 146018244173, 10/10 independientes aprobadas, 1 E2E fallido en login, 24 no ejecutados. Edge logs confirman OPTIONS Auth 200 seguido de POST Auth 521 a las 08:45:37 UTC: el aviso CORS del navegador es secundario a la respuesta 521; no hay evidencia de que modificar CORS solucione el origen. A las 08:58 UTC proyecto ACTIVE_HEALTHY, SQL responde, 11/100 conexiones. Sin causa última confirmada. Commit 9c09fb1 añade sondas HTTP sin credenciales de usuario a Auth health y REST antes del E2E focalizado; no altera criterios, no omite pruebas ni modifica seguridad. Revisar CI de ese commit y correlacionar edge logs. Sin cambios en datos, producción ni main.

## Sesión Codex 2026-12-06 — reversos de matrícula entre sedes

- Repositorio y origen verificados. Se creó `auditoria/codex-matriculas` desde el HEAD remoto `157329cc8fc5fd5f57a7fd4cf0602a971bd5983e` de `auditoria/primera-revision`. La URL efectiva y la referencia del JWT anónimo local corresponden a Supabase QA `yiredilknlwbzwvwlqyx`. El checkout carecía de archivos `.env*` y la sesión local carecía de credenciales ADM para E2E real.
- Hallazgo reproducido en Chromium: al reducir el pago acumulado de S/100 a S/60, la UI generaba correctamente dos egresos en orden LIFO (S/30 y S/10), pero asignaba ambos a la sede actual del alumno. El egreso de S/10 dejaba sin compensar el ingreso en la sede anterior y descontaba ese monto de otra sede.
- Corrección `bdf1de2` en `public/app/14-vistas-horarios.js`: cada tramo de reversión conserva la sede del ingreso original. El guardado reutiliza el cálculo validado, mantiene las referencias a los ingresos y conserva los movimientos históricos.
- Evidencia reproducible en `tests/payment-today-field.spec.ts`: antes de corregir, el lote enviaba `SED-QA` en lugar de `SED-ANTERIOR` para el segundo egreso. Después de corregir, el mismo escenario comprueba el total pagado S/60, la primera cuota con S/10 abonados y S/80 pendientes, los egresos de S/30 y S/10 en sus respectivas sedes y cero actualizaciones o borrados de movimientos históricos. La prueba intercepta la RPC para inspeccionar el lote sin escribir en Supabase. `tests/financial-math.spec.ts` comprueba el orden LIFO, las sedes y la inmutabilidad de los datos de entrada.
- Verificación local con el build de QA servido mediante `next start` y Chromium del entorno: 12/12 pruebas aprobadas (`financial-math`, `payment-today-field`, `session-roles`, `personal-contract-legacy` y `security-headers`), incluidas la exclusión de REC, ENT e INVITADO y la CSP con nonce. La primera ejecución usó `next dev` y obtuvo 11/12 porque el proxy aplica la CSP estricta solo en el build. La repetición con `next start` confirmó la CSP sin cambios de seguridad. ESLint terminó con 0 errores y 265 advertencias, TypeScript, verificación de los 18 módulos, build y `git diff --check` aprobaron.
- Integración real pendiente. El run base [47630605858](https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/47630605858) pasó build y análisis estático, falló en la regresión focalizada y omitió la general. El archivo de logs devolvió 403 desde este entorno. Dos sondas independientes locales obtuvieron HTTP 521 en `/auth/v1/health` y HTTP 401 en `/rest/v1/` con la clave anónima. El 401 no acredita disponibilidad de consultas autenticadas. El cierre requiere la regresión real con Auth QA, incluida persistencia, recarga y limpieza. Esta sesión no escribió datos en Supabase, no aplicó migraciones y no intervino en producción ni en `main`.
