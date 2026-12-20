import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// El JWT anon es público y no prueba propiedad. La limpieza del canal público
// ocurre únicamente en preregistro-submit sobre objetos creados por ese envío.
Deno.serve((req: Request) => new Response(req.method === "OPTIONS" ? null : JSON.stringify({ error: "Operación no autorizada" }), {
  status: req.method === "OPTIONS" ? 204 : 403,
  headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  },
}));
