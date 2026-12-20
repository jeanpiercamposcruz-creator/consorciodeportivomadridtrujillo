import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
const {Client}=createRequire(import.meta.url)('pg');
const url=process.env.ERP_SQL_TEST_URL;
if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||url!=='postgresql://postgres:postgres@127.0.0.1:54322/postgres') throw Error('Solo Actions efímero');
const [db,a,b]=Array.from({length:3},()=>new Client({connectionString:url}));
for(const [i,c] of [db,a,b].entries()) c.on('error',error=>console.error('Conexión SQL R2 '+i+': '+error.message));
await Promise.all([db,a,b].map(c=>c.connect()));
const status=JSON.parse(readFileSync(process.env.ERP_LOCAL_STATUS,'utf8'));
assert.equal(status.API_URL,'http://127.0.0.1:54321');
const service={apikey:status.SERVICE_ROLE_KEY,Authorization:'Bearer '+status.SERVICE_ROLE_KEY};
const png=PNG.sync.write({width:2,height:2,data:Buffer.alloc(16,255)});
async function upload(path,bucket='documentos'){
 const response=await fetch(status.API_URL+'/storage/v1/object/'+bucket+'/'+path,{method:'POST',headers:{...service,'Content-Type':'image/png'},body:png});
 assert.ok(response.ok,await response.text());
}
const ids=[],alumnos=[],paths=[];
const year=new Date().getUTCFullYear(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date());
let n=0;
const check=(value,label)=>{assert.ok(value,label);console.log('OK ADM SQL: '+label);};
async function seed(){
 const id=randomBytes(16).toString('hex'),dni=String(81810000+(++n));ids.push(id);
 const path=`preregistro/${id}/dni-1796800000000.png`;paths.push(path);
 await upload(path);
 await db.query(`INSERT INTO public.preregistros(id,modalidad,nombres,apellidos,dni,sexo,fecha_nacimiento,deporte_id,sede_id,horario_id,apoderado,celular_apoderado,doc_dni_frente)
 VALUES($1,'Virtual','Persona','Sintética',$2,'F',$3,'DEP-LOCAL','SED-LOCAL-A','HOR-LOCAL-A','Tutor Sintético','987654321',$4)`,[id,dni,`${year-12}-06-15`,path]);
 return (await db.query('SELECT * FROM public.preregistros WHERE id=$1',[id])).rows[0];
}
async function payload(p){
 const sample=(await db.query("SELECT to_jsonb(a) j FROM public.alumnos a WHERE id='SINT-01'")).rows[0].j;
 const id='QA-PRE-R2-'+randomBytes(5).toString('hex');alumnos.push(id);
 const student={...sample,id,nombres:p.nombres,apellidos:p.apellidos,dni:p.dni,sexo:p.sexo,fecha_nacimiento:`${year-12}-06-15`,sede_id:p.sede_id,deporte_id:p.deporte_id,horario_id:p.horario_id,
 costo_matricula:10,costo_mensualidad:20,meses:2,monto_pagado:0,fecha_registro:today,doc_dni_frente:p.doc_dni_frente,doc_seguro:p.doc_seguro,doc_ficha:p.doc_ficha,foto:p.foto,qr_token:randomBytes(8).toString('hex'),monto_pagar_hoy:0};
 const cuotas=[1,2].map(numero=>({id:randomUUID(),alumno_id:id,numero_cuota:numero,fecha_vencimiento:today,monto:20,monto_abonado:0,saldo_pendiente:20,estado:'Pendiente'}));
 return [{name:'alumnos',insert:[student]},{name:'cronograma_cuotas',insert:cuotas},{name:'caja_movimientos',insert:[]}];
}
async function asRole(c,uid,role='authenticated'){
 await c.query('SET ROLE '+role);
 await c.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[uid,role]);
}
async function error(c,sql,args,code){
 const result=await c.query(sql,args).then(()=>null,e=>e.code);assert.equal(result,code);
}
try{
 const adm=(await db.query("SELECT user_id FROM public.perfiles WHERE rol='ADM' ORDER BY user_id")).rows;
 await asRole(a,adm[0].user_id);await asRole(b,adm[1].user_id);
 // Dos identidades y conexiones reales: la segunda espera el bloqueo de la solicitud.
 const p=await seed(),pa=await payload(p),pb=await payload(p);
 pb[0].insert[0].costo_matricula=99;
 await a.query('BEGIN');
 const first=(await a.query('SELECT public.preregistro_convertir($1,$2) id',[p.id,JSON.stringify(pa)])).rows[0].id;
 let finished=false;
 const second=b.query('SELECT public.preregistro_convertir($1,$2) id',[p.id,JSON.stringify(pb)]).finally(()=>{finished=true;});
 for(let i=0;i<100;i++){
  const waiting=(await db.query("SELECT count(*)::int n FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock'",[b.processID])).rows[0].n;
  if(waiting)break;
  if(i===99)throw Error('No se observó espera concurrente');
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 check(!finished,'ADM 2 espera el bloqueo de ADM 1');
 await a.query('COMMIT');
 assert.equal((await second).rows[0].id,first);
 assert.equal((await a.query('SELECT public.preregistro_convertir($1,$2) id',[p.id,'null'])).rows[0].id,first);
 assert.equal(Number((await db.query('SELECT costo_matricula FROM public.alumnos WHERE id=$1',[first])).rows[0].costo_matricula),10);
 check((await db.query('SELECT count(*)::int n FROM public.alumnos WHERE dni=$1',[p.dni])).rows[0].n===1,'una matrícula ante concurrencia y pérdida de respuesta');
 check((await db.query('SELECT count(*)::int n FROM public.cronograma_cuotas WHERE alumno_id=$1',[first])).rows[0].n===2,'dos cuotas persistidas, sin duplicación');
 const state=(await db.query('SELECT * FROM public.preregistros WHERE id=$1',[p.id])).rows[0];
 check(state.estado==='Aprobada'&&state.alumno_id===first&&state.gestionado_por===adm[0].user_id,'gestión ADM persistida y atribuida');
 await error(b,'SELECT public.preregistro_rechazar($1)',[p.id],'PT409');
 // Pago y cuota parcial en la MISMA conversión: validar constraints diferidos antes del rollback.
 const paid=await seed(),pp=await payload(paid),paidId=pp[0].insert[0].id;
 pp[0].insert[0].monto_pagado=15;
 Object.assign(pp[1].insert[0],{monto_abonado:5,saldo_pendiente:15,estado:'Parcial'});
 pp[2].insert=[{id:randomUUID(),fecha:today,sede_id:'SED-LOCAL-A',tipo:'I',concepto:'Matrícula / mensualidad',detalle:paidId,monto:15,
 origen:'matricula:'+paidId+'|aplicacion:'+encodeURIComponent(JSON.stringify([{tipo:'matricula',monto:10},{tipo:'cuota',numero:1,monto:5}]))}];
 await a.query('BEGIN');
 await a.query('SELECT public.preregistro_convertir($1,$2)',[paid.id,JSON.stringify(pp)]);
 await a.query('SET CONSTRAINTS ALL IMMEDIATE');
 assert.equal(Number((await a.query('SELECT monto_pagado FROM public.alumnos WHERE id=$1',[paidId])).rows[0].monto_pagado),15);
 assert.equal(Number((await a.query('SELECT sum(monto) total FROM public.caja_movimientos WHERE detalle=$1',[paidId])).rows[0].total),15);
 await a.query('ROLLBACK');
 check(!(await db.query('SELECT 1 FROM public.alumnos WHERE id=$1',[paidId])).rowCount,'conversión con pago/cuota parcial validada y revertida sin tocar ledger histórico');
 // Fuente histórica incompleta: completar alumno sin reescribir solicitud ni exigir horario histórico.
 const legacy=await seed();
 await db.query('UPDATE public.preregistros SET dni=NULL,fecha_nacimiento=NULL,horario_id=NULL WHERE id=$1',[legacy.id]);
 const lp=await payload({...legacy,dni:'81819999'});
 await a.query('BEGIN');
 await a.query('SELECT public.preregistro_convertir($1,$2)',[legacy.id,JSON.stringify(lp)]);
 await a.query('SET CONSTRAINTS ALL IMMEDIATE');
 const source=(await a.query('SELECT dni,fecha_nacimiento,horario_id FROM public.preregistros WHERE id=$1',[legacy.id])).rows[0];
 assert.deepEqual(source,{dni:null,fecha_nacimiento:null,horario_id:null});
 await a.query('ROLLBACK');
 check(true,'fuente histórica con NULL conservada; alumno completado con horario válido');
 // Error de dominio en un hijo: la transacción no puede dejar al alumno ni cambiar la solicitud.
 const invalid=await seed(),bad=await payload(invalid);bad[1].insert[1].monto=-1;
 await error(a,'SELECT public.preregistro_convertir($1,$2)',[invalid.id,JSON.stringify(bad)],'23514');
 check(!(await db.query('SELECT 1 FROM public.alumnos WHERE dni=$1',[invalid.dni])).rowCount,'rollback integral al rechazar cuota inválida');
 check((await db.query('SELECT estado FROM public.preregistros WHERE id=$1',[invalid.id])).rows[0].estado==='Pendiente','rollback conserva solicitud pendiente');
 const foreign=await payload(invalid);foreign.push({name:'sedes',insert:[]});
 await error(a,'SELECT public.preregistro_convertir($1,$2)',[invalid.id,JSON.stringify(foreign)],'22023');
 const docs=await payload(invalid);docs[0].insert[0].doc_dni_frente=paths[0];
 await error(a,'SELECT public.preregistro_convertir($1,$2)',[invalid.id,JSON.stringify(docs)],'23514');
 // Existencia y correspondencia se comprueban contra objetos reales del stack,
 // incluso cuando alumno y fuente repiten la misma referencia falsa.
 const documentSource=await seed();
 async function changeDocs(dni,seguro=null,ficha=null){
  await db.query('UPDATE public.preregistros SET doc_dni_frente=$2,doc_seguro=$3,doc_ficha=$4 WHERE id=$1',[documentSource.id,dni,seguro,ficha]);
  return (await db.query('SELECT * FROM public.preregistros WHERE id=$1',[documentSource.id])).rows[0];
 }
 async function rejectedDocs(source,label,mutate=()=>{}){
  const lot=await payload(source);mutate(lot[0].insert[0]);
  await error(a,'SELECT public.preregistro_convertir($1,$2)',[source.id,JSON.stringify(lot)],'23514');
  assert.equal((await db.query('SELECT estado FROM public.preregistros WHERE id=$1',[source.id])).rows[0].estado,'Pendiente');
  assert.equal((await db.query('SELECT 1 FROM public.alumnos WHERE id=$1',[lot[0].insert[0].id])).rowCount,0);
  assert.equal((await db.query('SELECT 1 FROM public.cronograma_cuotas WHERE alumno_id=$1',[lot[0].insert[0].id])).rowCount,0);
  check(true,label+' sin matrícula parcial ni cambio de fuente');
 }
 await rejectedDocs(await changeDocs(`preregistro/${documentSource.id}/dni-1796800000001.png`),'referencia inexistente aunque alumno y fuente coincidan');
 await rejectedDocs(await changeDocs(p.doc_dni_frente),'objeto existente de otra solicitud');
 for(const field of ['doc_seguro','doc_ficha']){
  // El constraint histórico ya impide forjar el tipo en la fuente: conservarlo.
  await error(db,`UPDATE public.preregistros SET ${field}=$2 WHERE id=$1`,[documentSource.id,documentSource.doc_dni_frente],'23514');
  await rejectedDocs(await changeDocs(documentSource.doc_dni_frente),'DNI existente propuesto como '+field,student=>{student[field]=documentSource.doc_dni_frente;});
 }
 // Otro bucket no satisface la referencia al bucket privado documentos.
 const missing=`preregistro/${documentSource.id}/dni-1796800000002.png`;
 const bucket=await fetch(status.API_URL+'/storage/v1/bucket',{method:'POST',headers:{...service,'Content-Type':'application/json'},body:JSON.stringify({id:'qa-otro-bucket',name:'qa-otro-bucket',public:false})});
 assert.ok(bucket.ok,await bucket.text());
 try{await upload(missing,'qa-otro-bucket');await rejectedDocs(await changeDocs(missing),'nombre existente solo en otro bucket');}
 finally{
  const removal=await fetch(status.API_URL+'/storage/v1/object/qa-otro-bucket',{method:'DELETE',headers:{...service,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[missing]})});
  assert.ok(removal.ok,await removal.text());
  const drop=await fetch(status.API_URL+'/storage/v1/bucket/qa-otro-bucket',{method:'DELETE',headers:service});assert.ok(drop.ok,await drop.text());
 }
 // NULL/vacío y nombres históricos no requieren documentos opcionales ficticios.
 async function acceptedDocs(source,label,mutate=()=>{}){
  const lot=await payload(source),student=lot[0].insert[0];mutate(student);
  await a.query('BEGIN');
  try{
   await a.query('SELECT public.preregistro_convertir($1,$2)',[source.id,JSON.stringify(lot)]);
   await a.query('SET CONSTRAINTS ALL IMMEDIATE');
   const actual=(await a.query('SELECT doc_dni_frente,doc_seguro,doc_ficha FROM public.alumnos WHERE id=$1',[student.id])).rows[0];
   assert.deepEqual(actual,{doc_dni_frente:student.doc_dni_frente,doc_seguro:student.doc_seguro,doc_ficha:student.doc_ficha});
   const original=(await a.query('SELECT doc_dni_frente,doc_seguro,doc_ficha FROM public.preregistros WHERE id=$1',[source.id])).rows[0];
   assert.deepEqual(original,{doc_dni_frente:source.doc_dni_frente,doc_seguro:source.doc_seguro,doc_ficha:source.doc_ficha});
   check(true,label);
  }finally{await a.query('ROLLBACK');}
 }
 await acceptedDocs(await changeDocs(null),'opcional NULL sin referencia inventada');
 await acceptedDocs(await changeDocs(null),'opcionales vacíos en payload sobre fuente NULL sin referencia inventada',student=>{student.doc_dni_frente='';student.doc_seguro='';student.doc_ficha='';});
 const legacyPrefix=`preregistro/${documentSource.id}/dni-123.png`;paths.push(legacyPrefix);await upload(legacyPrefix);
 await acceptedDocs(await changeDocs(legacyPrefix),'timestamp histórico sin exigir formato nuevo');
 for(const type of ['seguro','ficha']){const path=`preregistro/${documentSource.id}/${type}-1796800000000.png`;paths.push(path);await upload(path);}
 const full=await changeDocs(documentSource.doc_dni_frente,paths.at(-2),paths.at(-1));
 await acceptedDocs(full,'tres documentos presentes y correspondientes conservados');
 const bytes=await fetch(status.API_URL+'/storage/v1/object/authenticated/documentos/'+full.doc_dni_frente,{headers:service});
 assert.ok(bytes.ok);assert.deepEqual(Buffer.from(await bytes.arrayBuffer()),png);
 check(true,'bytes originales siguen recuperables tras validaciones y rollback');
 // Rechazar frente a convertir: el rechazo confirmado gana y no hay escritura parcial.
 const rejected=await seed(),rp=await payload(rejected);
 await a.query('BEGIN');await a.query('SELECT public.preregistro_rechazar($1)',[rejected.id]);
 const competing=b.query('SELECT public.preregistro_convertir($1,$2)',[rejected.id,JSON.stringify(rp)]).then(()=>null,e=>e.code);
 await a.query('COMMIT');assert.equal(await competing,'PT409');
 assert.equal((await a.query('SELECT public.preregistro_rechazar($1) estado',[rejected.id])).rows[0].estado,'Rechazada');
 check((await db.query('SELECT doc_dni_frente FROM public.preregistros WHERE id=$1',[rejected.id])).rows[0].doc_dni_frente===rejected.doc_dni_frente,'rechazo idempotente conserva documento');
 for(const role of ['REC','ENT']){
  const uid=(await db.query('SELECT user_id FROM public.perfiles WHERE rol=$1',[role])).rows[0].user_id;
  await b.query('RESET ROLE');await asRole(b,uid);
  for(const [sql,args] of [['SELECT public.preregistro_convertir($1,$2)',[p.id,'null']],['SELECT public.preregistro_rechazar($1)',[p.id]]]) await error(b,sql,args,'42501');
  await error(b,'SELECT public.documento_temporal_eliminable($1)',[p.doc_dni_frente],'42501');
  check(!(await b.query('SELECT * FROM public.preregistros')).rowCount,role+' sin lectura RLS');
  await error(b,'UPDATE public.preregistros SET estado=\'Pendiente\' WHERE id=$1',[p.id],'42501');
 }
 // Contexto transaccional igual al de PostgREST; cada denegación revierte a savepoint.
 await db.query('BEGIN');
 await db.query('SET LOCAL ROLE anon');
 await db.query("SELECT set_config('request.jwt.claim.role','anon',true)");
 for(const [sql,args] of [['SELECT public.preregistro_convertir($1,$2)',[p.id,'null']],['SELECT public.preregistro_rechazar($1)',[p.id]]]){
  await db.query('SAVEPOINT denegado');
  await error(db,sql,args,'42501');
  await db.query('ROLLBACK TO denegado');
 }
 await db.query('ROLLBACK');
 check((await a.query('SELECT public.documento_temporal_eliminable($1) ok',[p.doc_dni_frente])).rows[0].ok===false,'documento confirmado protegido');
 check((await a.query('SELECT public.documento_temporal_eliminable($1) ok',['preregistro/temporal/dni-1796800000000.png'])).rows[0].ok===true,'temporal sin confirmación eliminable por ADM');
 await error(a,'DELETE FROM public.preregistros WHERE id=$1',[p.id],'42501');
 console.log('OK preregistro-gestion: concurrencia, idempotencia, rollback, Auth/RLS/SQLSTATE y conservación');
}finally{
 await Promise.all([a,b].map(c=>c.query('ROLLBACK').catch(()=>{})));
 await db.query('BEGIN');
 await db.query('DELETE FROM public.preregistros WHERE id=ANY($1)',[ids]);
 await db.query('DELETE FROM public.cronograma_cuotas WHERE alumno_id=ANY($1)',[alumnos]);
 await db.query('DELETE FROM public.alumnos WHERE id=ANY($1)',[alumnos]);
 // Incluye rutas falsas conservadas por el fixture UPDATE, sin tocar otras rutas.
 await db.query("DELETE FROM private.documentos_confirmados WHERE ruta=ANY($1) OR split_part(ruta,'/',2)=ANY($2)",[paths,ids]);
 await db.query('COMMIT');
 assert.equal((await db.query('SELECT 1 FROM public.preregistros WHERE id=ANY($1)',[ids])).rowCount,0);
 assert.equal((await db.query('SELECT 1 FROM public.alumnos WHERE id=ANY($1)',[alumnos])).rowCount,0);
 assert.equal((await db.query('SELECT 1 FROM public.cronograma_cuotas WHERE alumno_id=ANY($1)',[alumnos])).rowCount,0);
 assert.equal((await db.query('SELECT 1 FROM private.documentos_confirmados WHERE ruta=ANY($1)',[paths])).rowCount,0);
 const removal=await fetch(status.API_URL+'/storage/v1/object/documentos',{method:'DELETE',headers:{...service,'Content-Type':'application/json'},body:JSON.stringify({prefixes:paths})});
 assert.ok(removal.ok,await removal.text());
 assert.equal((await db.query("SELECT 1 FROM storage.objects WHERE bucket_id='documentos' AND name=ANY($1)",[paths])).rowCount,0);
 console.log('PREREGISTRO_R2_RESIDUOS 0');
 await Promise.all([db,a,b].map(c=>c.end()));
}
