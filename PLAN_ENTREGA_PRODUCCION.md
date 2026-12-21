# Preparación de entrega a SITIOSW

## Identificación
- Producción indicada por el propietario: Supabase SITIOSW (`wuoqjcqniacsassxhrvs`).
- QA: `consorcio-erp-qa` (`yiredilknlwbzwvwlqyx`).
- Candidato funcional integrado en auditoría: `3307956b018ad24fa97ef67c7ab42f4175da7a25`.
- Producción Vercel observada en el proyecto principal: `e169c8cb00553e301262e6a94843bf04b48d3c7a`, despliegue READY. Rama main observada: `016f9c764476e92e7d02eea407e815dad1b80b67`.
- Las variables de producción de Vercel están cifradas y no se pudo verificar su destino desde el conector. La identificación de SITIOSW procede del propietario.

## Evidencia de integración
PR #10 fusionado exclusivamente a auditoria/primera-revision. La corrida [50567025891](https://github.com/jeanpiercamposcruz-creator/consorciodeportivomadridtrujillo/actions/runs/50567025891) terminó correctamente con Supabase efímero, 74 pruebas Playwright, 6 unitarias y 23 de seguridad aprobadas. La regresión SQL forma parte del mismo workflow. ERP Quality Checks se omitió según el aislamiento configurado.

## Diferencias de repositorio
El candidato tiene 130 archivos SQL de migración físicos. En main se observaron cuatro archivos de migración que no aparecen con esos nombres en el candidato. Deben preservarse y reconciliarse antes de preparar la versión final:
- 20261127030005_restringir_limpieza_ventas_kit_qa.sql
- 20261127030006_permitir_limpieza_reversiones_matricula_qa.sql
- 20261127140000_ordenar_validaciones_contrato_alquiler.sql
- 20261127205100_preservar_horarios_historicos_sin_dia_sin_bloquear_ediciones.sql

La ausencia de un archivo en Git no demuestra que falte su migración en la base. La rama main y auditoría divergen. Revisar cambios exclusivos de main y preparar una rama de entrega que conserve las correcciones de producción. No reemplazar main con un push forzado.

## Bloqueo de inspección
El conector de Supabase devolvió SQLSTATE 28P01 al listar migraciones y al ejecutar una consulta SELECT de diagnóstico en SITIOSW. No se pudo obtener el historial real ni verificar el esquema productivo. No se ha aplicado SQL en producción.

## Secuencia propuesta
1. Restablecer acceso autorizado de solo lectura a la base SITIOSW. Confirmar historial de migraciones, esquema, funciones, RLS, buckets y Edge Functions. Verificar el identificador de Supabase configurado en el despliegue productivo sin divulgar claves.
2. Comparar historial y esquema reales con las 130 migraciones del candidato y las cuatro de main. Revisar dependencias, versiones repetidas, cambios de permisos y efectos sobre registros existentes. Preparar únicamente el SQL faltante y compatible.
3. Revisar especialmente las tres migraciones de Prerregistro de 20261209, las funciones `preregistro-submit` y `preregistro-cleanup`, los permisos de Storage y las variables necesarias. Planificar el orden de publicación de funciones y aplicación SQL.
4. Confirmar respaldo recuperable y procedimiento de reversión probado en un entorno aislado. Probar la entrega candidata con una copia anonimizada o datos sintéticos compatibles con producción.
5. Presentar SHA final, SQL exacto, cambios de funciones y despliegue, riesgos y reversión para autorización específica antes de modificar producción.
6. Tras autorización, ejecutar en el orden aprobado y verificar el ERP y la conciliación sin modificar movimientos históricos.

## Límites
Este documento es un plan de preparación. No autoriza migraciones ni publicación. No se modificaron main, Vercel producción ni SITIOSW durante esta preparación.

## Candidato aislado
La rama `auditoria/entrega-sitiosw` conserva el código auditado y registra main como segundo padre. Se archivaron las cuatro migraciones exclusivas de main en `docs/historial-migraciones-main/` como texto para revisión, fuera del directorio ejecutable. Dos coinciden exactamente con archivos de auditoría bajo otra versión. La migración de horarios difiere solo en comentarios. La de reversiones difiere en contenido y su texto de main presenta fragmentos de SQL incompletos. Se requiere contrastar sus efectos con el historial real de SITIOSW antes de cualquier ejecución. Este candidato no está autorizado para desplegarse directamente.
