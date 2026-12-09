import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { normalizeFile } from "../_shared/preregistro-files.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status: number, error?: string) => new Response(status === 204 ? null : JSON.stringify(error ? {error} : {accepted:true}), { status, headers:{...cors,"Content-Type":"application/json"} });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return reply(204);
  if (req.method !== "POST") return reply(405,"Método no permitido");
  const base = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !key) return reply(503,"Servicio no disponible");
  const headers = {apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"};
  const rpc = async (path: string, body: unknown) => fetch(base+"/rest/v1/"+path,{method:"POST",headers,body:JSON.stringify(body)});
  // Kong añade el origen al FINAL de x-forwarded-for. No confiar en cf-connecting-ip,
  // x-real-ip ni en el primer elemento que puede suministrar el cliente.
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (!ip || !/^[0-9a-fA-F:.]+$/.test(ip)) return reply(403,"Origen no verificable");
  async function consume(scope: string, count: number) {
    const response = await rpc("rpc/preregistro_consumir_limite",{p_ip:ip,p_scope:scope,p_cantidad:count});
    if (!response.ok) throw Error("Límite no disponible");
    return await response.json() === true;
  }
  try {
    if (!await consume("preregistro",1)) return reply(429,"Límite temporal de solicitudes alcanzado");
  } catch { return reply(503,"Servicio no disponible"); }
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data;")) return reply(415,"Se requiere formulario multipart");
  const max = 21000000;
  if (Number(req.headers.get("content-length"))>max) return reply(413,"Solicitud demasiado grande");
  const uploaded: string[] = [];
  let persistenceStarted = false;
  try {
    // Límite real aun si falta Content-Length o llega chunked.
    const chunks: Uint8Array[] = []; let size=0;
    const reader = req.body?.getReader();
    if (!reader) return reply(400,"Formulario vacío");
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>max) { await reader.cancel(); return reply(413,"Solicitud demasiado grande"); }
      chunks.push(value);
    }
    const data = await new Response(new Blob(chunks),{headers:{"Content-Type":req.headers.get("content-type")!}}).formData();
    const fields = ['modalidad','nombres','apellidos','dni','sexo','fecha_nacimiento','deporte_id','sede_id','horario_id','apoderado','celular_apoderado','correo_apoderado','seguro'];
    const fileFields = ['foto','dni_documento','seguro_documento','ficha_documento'];
    for (const k of data.keys()) if (![...fields,...fileFields].includes(k) || data.getAll(k).length!==1) throw Error('Campos inválidos');
    const row: Record<string, unknown> = {};
    for (const k of fields) {
      const value=data.get(k);
      if (value!==null && typeof value!=='string') throw Error('Campo inválido');
      row[k]=typeof value==='string' ? value.trim() || null : null;
      if (typeof row[k]==='string' && (row[k] as string).length>120) throw Error('Campo demasiado largo');
    }
    if (!/^[0-9]{8}$/.test(String(row.dni)) || !/^[0-9]{9}$/.test(String(row.celular_apoderado)) ||
        !row.nombres || !row.apellidos || !row.apoderado || !row.horario_id ||
        !['Presencial','Virtual'].includes(String(row.modalidad)) || !['M','F'].includes(String(row.sexo))) throw Error('Datos obligatorios inválidos');
    const date=String(row.fecha_nacimiento);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0,10)!==date) throw Error('Fecha inválida');
    const offers = await rpc('rpc/preregistro_catalogo',{});
    if (!offers.ok) return reply(503,'Servicio no disponible');
    const available = await offers.json();
    if (!available.some((h: Record<string,unknown>)=>h.horario_id===row.horario_id && h.sede_id===row.sede_id && h.deporte_id===row.deporte_id && h.categoria===Number(date.slice(0,4)))) throw Error('Horario no disponible para la categoría');
    const files = fileFields.map((k)=>[k,data.get(k)] as const).filter(([,f])=>f instanceof File);
    if (files.length && !await consume('archivo',files.length)) return reply(429,'Límite temporal de archivos alcanzado');
    // Validar TODOS antes de subir el primero; el nombre original no se usa.
    const normalized=[];
    for (const [field,file] of files) {
      const f=file as File;
      normalized.push({field,...await normalizeFile(new Uint8Array(await f.arrayBuffer()),f.type,field==='foto')});
    }
    const id=crypto.randomUUID().replaceAll('-',''); row.id=id;
    const mapping: Record<string,string>={dni_documento:'doc_dni_frente',seguro_documento:'doc_seguro',ficha_documento:'doc_ficha'};
    const types: Record<string,string>={dni_documento:'dni',seguro_documento:'seguro',ficha_documento:'ficha'};
    for (const file of normalized) {
      if (file.field==='foto') {
        let binary=''; for (const byte of file.bytes) binary+=String.fromCharCode(byte);
        row.foto='data:'+file.mime+';base64,'+btoa(binary);
        continue;
      }
      const path=`preregistro/${id}/${types[file.field]}-${Date.now()}.${file.ext}`;
      // Registrar también una subida cuya respuesta se pierda; esta ruta fue
      // generada por este handler y todavía no existe ninguna fila confirmada.
      uploaded.push(path);
      const response=await fetch(base+'/storage/v1/object/documentos/'+path,{method:'POST',headers:{...headers,'Content-Type':file.mime,'x-upsert':'false'},body:file.bytes});
      if (!response.ok) throw Error('Subida fallida');
      row[mapping[file.field]]=path;
    }
    persistenceStarted=true;
    const response=await rpc('preregistros',row);
    if (!response.ok) {
      // Solo errores SQL de datos/constraints/autorización prueban el rechazo
      // del INSERT atómico. Un gateway puede devolver incluso 502/503/504
      // después del COMMIT; HTTP por sí solo no autoriza borrar documentos.
      const error = await response.json().catch(() => null);
      const definitive = response.status >= 400 && response.status < 500 &&
        /^(22[0-9A-Z]{3}|23[0-9A-Z]{3}|42501|P0001)$/.test(error?.code || '');
      if (definitive) persistenceStarted=false;
      throw Error('Registro sin confirmar');
    }
    return reply(200);
  } catch {
    // Un timeout de persistencia es ambiguo. Conservar documentos hasta revisión
    // evita romper una solicitud confirmada cuya respuesta no llegó.
    if (uploaded.length && !persistenceStarted) {
      try {
        const cleanup=await fetch(base+'/storage/v1/object/documentos',{method:'DELETE',headers,body:JSON.stringify({prefixes:uploaded})});
        if (!cleanup.ok) console.error('preregistro: limpieza pendiente');
      } catch { console.error('preregistro: limpieza pendiente'); }
    }
    return persistenceStarted
      ? reply(503,'No se pudo confirmar la respuesta. Conservamos los documentos; consulta en la sede antes de volver a enviar.')
      : reply(400,'No se pudo enviar. Revisa los datos y archivos; si ya enviaste una solicitud, consulta en la sede.');
  }
});
