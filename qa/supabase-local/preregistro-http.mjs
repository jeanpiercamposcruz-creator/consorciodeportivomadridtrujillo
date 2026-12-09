import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import vm from 'node:vm';
import ts from 'typescript';
import { webcrypto } from 'node:crypto';
import { normalizeFile } from '../../supabase/functions/_shared/preregistro-files.mjs';
const { Client }=createRequire(import.meta.url)('pg');
if (process.env.CI!=='true' || process.env.GITHUB_ACTIONS!=='true' || process.env.NEXT_PUBLIC_SUPABASE_URL!=='http://127.0.0.1:54321') throw Error('Solo Actions efímero');
const status=JSON.parse(readFileSync(process.env.ERP_LOCAL_STATUS,'utf8'));
assert.equal(status.API_URL,'http://127.0.0.1:54321');
const base=status.API_URL;
const anon={apikey:status.ANON_KEY,Authorization:'Bearer '+status.ANON_KEY};
const service={apikey:status.SERVICE_ROLE_KEY,Authorization:'Bearer '+status.SERVICE_ROLE_KEY};
const db=new Client({connectionString:'postgresql://postgres:postgres@127.0.0.1:54322/postgres'});
const png=PNG.sync.write({width:2,height:2,data:Buffer.alloc(16,255)});
const year=new Date().getUTCFullYear();
const row={modalidad:'Virtual',nombres:'Persona',apellidos:'Sintética',dni:'80987654',sexo:'F',fecha_nacimiento:`${year-12}-06-15`,deporte_id:'DEP-LOCAL',sede_id:'SED-LOCAL-A',horario_id:'HOR-LOCAL-A',apoderado:'Tutor Sintético',celular_apoderado:'987654321'};
let checks=0;
function check(ok,label) { assert.ok(ok,label); checks++; console.log('OK HTTP preregistro: '+label); }
async function reset(scope) { await db.query('DELETE FROM private.anon_rate_limits WHERE ($1::text IS NULL OR scope=$1)',[scope||null]); }
async function send(changes={},files=[],extraHeaders={}) {
  const data=new FormData();
  for (const [key,value] of Object.entries({...row,...changes})) if (value!==null) data.append(key,String(value));
  for (const [field,bytes,mime] of files) data.append(field,new Blob([bytes],{type:mime}),'synthetic');
  return fetch(base+'/functions/v1/preregistro-submit',{method:'POST',headers:{...anon,...extraHeaders},body:data});
}
try {
  await db.connect();
  for (let n=0;n<60;n++) {
    const ready=await fetch(base+'/functions/v1/preregistro-cleanup',{method:'OPTIONS'}).catch(()=>null);
    if (ready?.status===204) break;
    if (n===59) throw Error('Edge runtime no arrancó');
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  check((await fetch(base+'/functions/v1/preregistro-submit',{method:'POST'})).status===401,'JWT obligatorio');
  const cleanup=await fetch(base+'/functions/v1/preregistro-cleanup',{method:'POST',headers:{...anon,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[`preregistro/${'a'.repeat(32)}/dni-1796800000000.jpg`]})});
  check(cleanup.status===403,'clave anon no permite limpiar rutas ajenas');
  const raw=await fetch(base+'/rest/v1/preregistros',{method:'POST',headers:{...anon,'Content-Type':'application/json'},body:JSON.stringify({...row,id:'f'.repeat(32)})});
  check(raw.status===401||raw.status===403,'REST directo anon denegado');
  const direct=await fetch(base+`/storage/v1/object/documentos/preregistro/${'f'.repeat(32)}/dni-1796800000000.jpg`,{method:'POST',headers:{...anon,'Content-Type':'image/jpeg'},body:'falso'});
  check(!direct.ok,'Storage directo anon denegado');
  for (const path of ['sedes?select=*','preregistros?select=*']) {
    const response=await fetch(base+'/rest/v1/'+path,{headers:anon});
    check(!response.ok || JSON.stringify(await response.json())==='[]','anon sin lectura de '+path.split('?')[0]);
  }
  await reset();
  for (const [label,changes] of [['DNI ausente',{dni:null}],['celular corto',{celular_apoderado:'1'}],['fecha imposible',{fecha_nacimiento:'2014-02-30'}],['categoría adulta',{fecha_nacimiento:'1900-01-01'}],['sede incompatible',{sede_id:'SED-LOCAL-B'}],['horario inexistente',{horario_id:'NO-EXISTE'}]]) {
    check((await send(changes)).status===400,label);
  }
  await reset();
  for (const mime of ['image/jpeg','image/png','application/pdf']) check((await send({},[['dni_documento',Buffer.from('<html>falso</html>'),mime]])).status===400,'contenido falso con MIME '+mime);
  check((await send({},[['dni_documento',Buffer.alloc(5000001),'application/pdf']])).status===400,'archivo mayor de 5 MB');
  check((await send({},[['foto',png,'image/png'],['dni_documento',png,'image/png']])).status===200,'alta válida con foto y documento real');
  const saved=(await db.query('SELECT * FROM public.preregistros WHERE dni=$1',[row.dni])).rows;
  check(saved.length===1 && saved[0].horario_id===row.horario_id && !!saved[0].foto && !!saved[0].doc_dni_frente,'datos privados y horario persistidos');
  const path=saved[0].doc_dni_frente;
  const privateDownload=await fetch(base+'/storage/v1/object/public/documentos/'+path,{headers:anon});
  check(!privateDownload.ok,'URL pública de documento privado denegada');
  const download=await fetch(base+'/storage/v1/object/authenticated/documentos/'+path,{headers:service});
  check(download.ok,'documento persistido recuperable por backend autorizado');
  for (const role of ['REC','ENT']) {
    const tokenResponse=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:status.ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:role.toLowerCase()+'@integracion.invalid',password:process.env.ERP_PASSWORD})});
    const token=await tokenResponse.json();
    check(!!token.access_token,'Auth sintético '+role);
    const privateResponse=await fetch(base+'/storage/v1/object/authenticated/documentos/'+path,{headers:{apikey:status.ANON_KEY,Authorization:'Bearer '+token.access_token}});
    check(!privateResponse.ok,role+' sin documentos de menores');
  }
  const before=(await db.query("SELECT count(*)::int n FROM storage.objects WHERE bucket_id='documentos' AND name LIKE 'preregistro/%'")).rows[0].n;
  check((await send({},[['dni_documento',png,'image/png']])).status===400,'duplicado rechazado con mensaje genérico');
  const after=(await db.query("SELECT count(*)::int n FROM storage.objects WHERE bucket_id='documentos' AND name LIKE 'preregistro/%'")).rows[0].n;
  check(before===after,'duplicado no deja objeto huérfano ni borra el documento confirmado');
  await reset();
  for (let n=0;n<10;n++) check((await send({dni:null},[],{'cf-connecting-ip':`198.51.100.${n+1}`,'x-forwarded-for':`203.0.113.${n+1}`,'x-real-ip':`192.0.2.${n+1}`})).status===400,'intento inválido contado '+(n+1));
  check((await send()).status===429,'intento 11 bloqueado aun falsificando encabezados IP');
  await reset();
  const fake=Buffer.from('falso');
  const four=['foto','dni_documento','seguro_documento','ficha_documento'].map(field=>[field,fake,'image/png']);
  for(let n=0;n<10;n++) check((await send({},four)).status===400,'archivos inválidos cuentan antes de decodificar '+(n+1));
  const fileCount=(await db.query("SELECT sum(attempts)::int n FROM private.anon_rate_limits WHERE scope='archivo'")).rows[0].n;
  check(fileCount===40,'40 archivos/hora contados por HTTP');
  // Aislar el segundo límite sin que el de 10 solicitudes oculte el resultado.
  await reset('preregistro');
  check((await send({},[['dni_documento',png,'image/png']])).status===429,'archivo 41 bloqueado por HTTP');
  const result=await fetch(base+'/storage/v1/object/documentos',{method:'DELETE',headers:{...service,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})});
  check(result.ok,'retirada del único objeto sintético confirmado');
  await db.query('DELETE FROM public.preregistros WHERE id=$1',[saved[0].id]);
  await db.query('DELETE FROM private.documentos_confirmados WHERE ruta=$1',[path]);
  check((await db.query('SELECT count(*)::int n FROM public.preregistros WHERE id=$1',[saved[0].id])).rows[0].n===0,'cero filas temporales');
  check((await db.query('SELECT count(*)::int n FROM storage.objects WHERE bucket_id=$1 AND name=$2',['documentos',path])).rows[0].n===0,'cero objetos temporales');
  await reset();
  assert.equal(checks,52,'se conservan las 52 aserciones HTTP originales');
  console.log('HTTP_PREREGISTRO_BASELINE_OK 52');
  // Ejecutar el handler real en VM permite perder exclusivamente la respuesta
  // de persistencia. Auth de servicio, REST, COMMIT, Storage y descarga usan HTTP
  // REAL del stack efímero; ningún endpoint de inyección se añade al producto.
  const source=readFileSync(new URL('../../supabase/functions/preregistro-submit/index.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  for(const [index,fault]of [502,503,504,'timeout','respuesta perdida'].entries()){
    let handler,deletes=0,confirmed=0;
    const dni=String(80987700+index);
    vm.runInNewContext(js,{
      Request,Response,Blob,File,Uint8Array,Date,console,crypto:webcrypto,btoa,normalizeFile,
      Deno:{serve:fn=>{handler=fn;},env:{get:name=>name==='SUPABASE_URL'?base:status.SERVICE_ROLE_KEY}},
      fetch:async(url,options)=>{
        if(options.method==='DELETE')deletes++;
        const response=await fetch(url,options);
        if(url===base+'/rest/v1/preregistros'){
          assert.ok(response.ok,await response.text());confirmed++;
          if(typeof fault==='number')return new Response('gateway response',{status:fault});
          throw new TypeError(fault);
        }
        return response;
      },
    });
    let saved;
    try{
      const data=new FormData();
      for(const [key,value]of Object.entries({...row,dni}))data.append(key,value);
      data.append('dni_documento',new Blob([png],{type:'image/png'}),'synthetic.png');
      const response=await handler(new Request(base+'/submit',{method:'POST',headers:{'x-forwarded-for':'127.0.0.1'},body:data}));
      check(response.status===503,`${fault}: confirmación ambigua comunicada`);
      saved=(await db.query('SELECT * FROM public.preregistros WHERE dni=$1',[dni])).rows[0];
      check(confirmed===1&&!!saved?.doc_dni_frente,`${fault}: solicitud realmente confirmada por REST`);
      const document=await fetch(base+'/storage/v1/object/authenticated/documentos/'+saved.doc_dni_frente,{headers:service});
      const normalized=await normalizeFile(png,'image/png');
      check(document.ok&&Buffer.from(await document.arrayBuffer()).equals(Buffer.from(normalized.bytes)),`${fault}: documento íntegro recuperable por HTTP`);
      check(deletes===0,`${fault}: ningún intento DELETE tras confirmar`);
    }finally{
      saved||=(await db.query('SELECT * FROM public.preregistros WHERE dni=$1',[dni])).rows[0];
      if(saved){
        const removal=await fetch(base+'/storage/v1/object/documentos',{method:'DELETE',headers:{...service,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[saved.doc_dni_frente]})});
        assert.ok(removal.ok,await removal.text());
        await db.query('DELETE FROM public.preregistros WHERE id=$1',[saved.id]);
        await db.query('DELETE FROM private.documentos_confirmados WHERE ruta=$1',[saved.doc_dni_frente]);
        assert.equal((await db.query("SELECT 1 FROM storage.objects WHERE bucket_id='documentos' AND name=$1",[saved.doc_dni_frente])).rowCount,0);
        assert.equal((await db.query('SELECT 1 FROM public.preregistros WHERE id=$1',[saved.id])).rowCount,0);
      }
    }
  }
  console.log(`HTTP_PREREGISTRO_OK ${checks} aserciones reales, Edge/Auth/Storage/RLS/rate-limit.`);
} finally { await db.end(); }
