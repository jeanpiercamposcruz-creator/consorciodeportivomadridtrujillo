# Reglas de Auditoría QA
- **Stack:** Next.js, TypeScript, Supabase (PostgreSQL + RLS), Playwright.
- **Ramas:** Trabajar solo en ramas `auditoria/*` derivadas de `auditoria/primera-revision`. Prohibido tocar `main` o producción.
- **Estilo de respuesta:** Máximo 12 líneas. Lista archivos tocados, pruebas ejecutadas y estado final. No imprimas archivos completos ni expliques código línea por línea.
- **Logs de consola:** Al correr builds o tests, filtra la salida para mostrar solo errores o las últimas 25 líneas (`| tail -n 25`).
- **Prohibido:** No leer `node_modules/`, `.next/`, `playwright-report/` ni debilitar tests o políticas RLS.
