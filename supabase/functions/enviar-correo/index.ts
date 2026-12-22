import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

// Envía correos desde la cuenta oficial por SMTP de Gmail (puerto 465: el 25 y el 587 están
// bloqueados en Edge Functions). Credenciales: secretos SMTP_USER y SMTP_PASS del proyecto.
// Solo el administrador (rol_actual() = 'ADM') puede usarla; el JWT anon no basta.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const MAX_MENSAJES = 50; // shortcut: tope por pedido; sin cuota diaria propia (Gmail corta a ~500/día).
const EMAIL = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;

const resp = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: CORS });
const limpio = (s: unknown, max: number) => String(s ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);

async function esAdmin(req: Request): Promise<boolean> {
  const base = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const auth = req.headers.get("authorization");
  if (!base || !anon || !auth) return false;
  const r = await fetch(base + "/rest/v1/rpc/rol_actual", {
    method: "POST",
    headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" },
    body: "{}",
  });
  return r.ok && (await r.json()) === "ADM";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp(405, { error: "Método no permitido" });
  try {
    if (!(await esAdmin(req))) return resp(403, { error: "Operación no autorizada" });
    const user = Deno.env.get("SMTP_USER"), pass = Deno.env.get("SMTP_PASS");
    if (!user || !pass) return resp(500, { error: "El envío de correo no está configurado" });

    const { mensajes } = await req.json();
    if (!Array.isArray(mensajes) || !mensajes.length || mensajes.length > MAX_MENSAJES) {
      return resp(400, { error: `Envía de 1 a ${MAX_MENSAJES} mensajes por pedido` });
    }
    const lista = mensajes.map((m: Record<string, unknown>) => ({
      to: limpio(m?.to, 254).toLowerCase(),
      subject: limpio(m?.subject, 150),
      text: String(m?.text ?? "").slice(0, 5000),
    }));
    if (lista.some((m) => !EMAIL.test(m.to) || !m.subject || !m.text.trim())) {
      return resp(400, { error: "Hay un mensaje con correo, asunto o texto inválido" });
    }

    const smtp = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: pass } } });
    const enviados: string[] = [], fallidos: { to: string; error: string }[] = [];
    try {
      for (const m of lista) {
        try {
          await smtp.send({ from: `Academia Madrid Trujillo <${user}>`, to: m.to, subject: m.subject, content: m.text });
          enviados.push(m.to);
        } catch (e) {
          fallidos.push({ to: m.to, error: String((e as Error)?.message ?? e).slice(0, 120) });
        }
      }
    } finally {
      try { await smtp.close(); } catch { /* denomailer 1.6 devuelve undefined: no encadenar .catch */ }
    }
    return resp(200, { enviados: enviados.length, fallidos });
  } catch (e) {
    console.error("enviar-correo", e);
    return resp(500, { error: "No se pudo enviar el correo" });
  }
});
