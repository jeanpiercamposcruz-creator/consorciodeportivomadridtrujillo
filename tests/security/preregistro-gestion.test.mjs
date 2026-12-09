import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source=readFileSync('public/app/05-preregistro-kits.js','utf8');
test('rechazar conserva solicitud/documentos y usa una transición ADM persistida',async()=>{
  const calls=[];
  const sandbox={PRE_OK:/^preregistro\//,programarSondeo:f=>f,confirm:()=>true,PR:[{id:'a'.repeat(32),doc_dni_frente:'preregistro/'+ 'a'.repeat(32)+'/dni-1796800000000.png'}],PRN:1,R:()=>{},toast:()=>{},cargarPre:()=>{},U:{rol:'ADM'},
    sb:async(path,options={})=>{calls.push([path,options]);return {ok:true,text:async()=>'',json:async()=>[]};}};
  vm.createContext(sandbox);
  vm.runInContext(source,sandbox);
  await sandbox.preDel('a'.repeat(32));
  assert.equal(calls.filter(([,o])=>o.method==='DELETE').length,0,'rechazo no es DELETE de solicitud ni documentos');
  assert.ok(calls.some(([p])=>p==='/rest/v1/rpc/preregistro_rechazar'),'transición servidor requerida');
});
test('no oculta solicitud cuando la confirmación administrativa falla',async()=>{
  const file=readFileSync('public/app/14-vistas-horarios.js','utf8');
  const legacy=file.slice(file.indexOf('  if (PREID) {',file.indexOf('async function saveAlu')),file.indexOf('  }\n  sv.then(() => {',file.indexOf('  if (PREID) {',file.indexOf('async function saveAlu')))+4);
  if (!legacy) {
    const sandbox={programarSondeo:f=>f,PREID:'fixture',PRE:{},TB:[],SAVE_OK:true,sb:async()=>{throw Error('Respuesta perdida');},pull:async()=>{},toast:()=>{}};
    vm.createContext(sandbox);vm.runInContext(source,sandbox);
    await sandbox.preregistroConvertir('alumno');
    assert.equal(sandbox.PREID,'fixture');assert.ok(sandbox.PRE);assert.equal(sandbox.SAVE_OK,false);
    return;
  }
  const sandbox={PREID:'fixture',PRE:{},PR:[{id:'fixture'}],PRN:1,sv:Promise.resolve(),SAVE_OK:true,sb:async()=>({ok:false,status:403})};
  vm.createContext(sandbox);vm.runInContext(legacy,sandbox);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sandbox.PR.length,1,'respuesta 403 no puede ocultar la solicitud');
  assert.equal(sandbox.PREID,'fixture','debe conservar identidad de reintento');
});
test('fallo de consulta no vacía el listado ADM confirmado',async()=>{
  const sandbox={programarSondeo:f=>f,U:{rol:'ADM'},PR:[{id:'confirmada'}],PRN:1,V:'pre',R:()=>{},toast:()=>{},sb:async()=>({ok:false,text:async()=>''})};
  vm.createContext(sandbox);vm.runInContext(source,sandbox);
  await sandbox.cargarPre();
  assert.equal(sandbox.PR.length,1,'una lectura fallida no equivale a lista vacía');
  sandbox.PR=null;
  await sandbox.cargarPre();
  assert.match(vm.runInContext('vwPre()',sandbox),/data-f=cargarPre/,'la carga inicial fallida debe ofrecer reintento');
});
test('abrir aprobación de otro ADM actualiza Alumnos antes de renderizar',async()=>{
 const file=readFileSync('public/app/15-acciones.js','utf8');
 const action=file.slice(file.indexOf('  preOk:'),file.indexOf('  preDel:',file.indexOf('  preOk:')));
 const sandbox={PR:[{id:'source',estado:'Aprobada',alumno_id:'canonical'}],U:{rol:'ADM'},S:{alu:[]},ED:null,toast:()=>{},
  pull:async()=>{sandbox.S.alu=[{id:'canonical'}];},R:()=>{assert.ok(sandbox.S.alu.some(a=>a.id===sandbox.ED),'no renderizar ficha ausente en el snapshot');}};
 vm.createContext(sandbox);
 const actions=vm.runInContext('({'+action+'})',sandbox);
 await actions.preOk('source');assert.equal(sandbox.ED,'canonical');
});
test('emisión de planilla anuncia éxito después de sincronizar el formulario',async()=>{
 const file=readFileSync('public/app/13-vistas-personal.js','utf8');
 const action=file.slice(file.indexOf('async function emitirBorradorPlanilla('),file.indexOf('async function pagarPlanilla('));
 const avisos=[];let terminar;
 const sincronizacion=new Promise(resolve=>{terminar=resolve;});
 const sandbox={window:{__ERP_PLANILLA_PREVIEW:{}},toast:mensaje=>avisos.push(mensaje),
 ejecutarPlanillaRpc:async(_nombre,_payload,aviso)=>{if(aviso)avisos.push(aviso);},sincronizarVistaPlanilla:()=>sincronizacion};
 vm.createContext(sandbox);vm.runInContext(action,sandbox);
 const tarea=sandbox.emitirBorradorPlanilla('fixture');
 await new Promise(resolve=>setImmediate(resolve));
 try{assert.equal(avisos.length,0,'el aviso temprano permite editar un formulario que aún será sustituido');}
 finally{terminar();await tarea;}
 assert.deepEqual(avisos,['Planilla emitida y congelada.']);
});
test('horario público permanece preseleccionado al convertir',()=>{
 const file=readFileSync('public/app/14-vistas-horarios.js','utf8');
 const action=file.slice(file.indexOf('function upHor()'),file.indexOf('/* Asigna el tramo',file.indexOf('function upHor()')));
 let selected;
 const category={classList:{toggle:()=>{}}},horario={innerHTML:''};
 const values={m_nac:'2014-06-15',m_sed:'sede',m_dep:'deporte',m_hor:''};
 const sandbox={ED:null,PRE:{horario_id:'oferta-publica'},S:{hor:[{id:'oferta-publica',est:'Activo',sede:'sede',dep:'deporte',cat:2014}]},
 v:key=>values[key],$:selector=>selector==='#m_cat'?category:horario,catOk:()=>true,age:()=>12,DIAS:[],esc:x=>x,o:(_options,value)=>{selected=value;return'';}};
 vm.createContext(sandbox);vm.runInContext(action,sandbox);sandbox.upHor();
 assert.equal(selected,'oferta-publica','la oferta elegida por el apoderado no debe perderse en ADM');
});
