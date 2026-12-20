import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { PNG } from 'pngjs';
import { normalizeFile } from '../../supabase/functions/_shared/preregistro-files.mjs';

const source=readFileSync(process.env.PREREGISTRO_SUBMIT_SOURCE || new URL('../../supabase/functions/preregistro-submit/index.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const scenarios=[
 ...[502,503,504].map(status=>({label:'HTTP '+status+' después de COMMIT',status,committed:true})),
 {label:'timeout después de COMMIT',failure:'timeout',committed:true},
 {label:'pérdida de respuesta después de COMMIT',failure:'connection reset',committed:true},
 {label:'HTTP 400 sin error SQL verificable',status:400},
 {label:'HTTP 500 incluso con código SQL',status:500,code:'23514'},
 {label:'cancelación SQL ambigua',status:400,code:'57014'},
 {label:'rechazo definitivo por duplicado',status:409,code:'23505',definitive:true},
 {label:'rechazo definitivo por constraint',status:400,code:'23514',definitive:true},
 {label:'confirmación normal',status:201,committed:true},
];
for(const scenario of scenarios) test('envío público: '+scenario.label,async()=>{
 let handler,saved,deletes=0,insertions=0;
 const objects=new Map();
 vm.runInNewContext(js,{
  Request,Response,Blob,File,Uint8Array,Date,console,crypto:webcrypto,btoa,normalizeFile,
  Deno:{serve:fn=>{handler=fn;},env:{get:name=>name==='SUPABASE_URL'?'http://synthetic':'synthetic-service'}},
  fetch:async(url,options)=>{
   if(url.endsWith('/rpc/preregistro_consumir_limite'))return Response.json(true);
   if(url.endsWith('/rpc/preregistro_catalogo'))return Response.json([{horario_id:'H',sede_id:'S',deporte_id:'D',categoria:2014}]);
   if(url.includes('/storage/')&&options.method==='POST'){
    objects.set(url.split('/documentos/')[1],Buffer.from(options.body));return Response.json({});
   }
   if(url.endsWith('/preregistros')){
    insertions++;if(scenario.committed)saved=JSON.parse(options.body);
    if(scenario.failure)throw new TypeError(scenario.failure);
    return new Response(scenario.code?JSON.stringify({code:scenario.code}):'gateway response',{status:scenario.status});
   }
   if(options.method==='DELETE'){
    deletes++;for(const path of JSON.parse(options.body).prefixes)objects.delete(path);return Response.json({});
   }
   throw Error('Unexpected request '+url);
  },
 });
 const form=new FormData();
 for(const [key,value]of Object.entries({modalidad:'Virtual',nombres:'Persona',apellidos:'Sintética',dni:'81234567',sexo:'F',fecha_nacimiento:'2014-06-15',deporte_id:'D',sede_id:'S',horario_id:'H',apoderado:'Tutor',celular_apoderado:'987654321'}))form.append(key,value);
 const bytes=PNG.sync.write({width:2,height:2,data:Buffer.alloc(16,255)});
 form.append('dni_documento',new Blob([bytes],{type:'image/png'}),'dni.png');
 const response=await handler(new Request('http://synthetic/submit',{method:'POST',headers:{'x-forwarded-for':'127.0.0.1'},body:form}));
 assert.equal(insertions,1);
 assert.equal(deletes,scenario.definitive?1:0);
 assert.equal(objects.size,scenario.definitive?0:1);
 assert.equal(response.status,scenario.status===201?200:scenario.definitive?400:503);
 if(scenario.committed){
  assert.ok(saved?.doc_dni_frente);
  assert.ok(objects.get(saved.doc_dni_frente)?.length,'documento confirmado sigue recuperable');
 }else assert.equal(saved,undefined);
});
