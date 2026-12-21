import { test,expect,type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { PNG } from 'pngjs';
import { fixtureConfig,auth,cleanHistory,cleanSolicitud } from './preregistro-fixtures';
async function login(page:Page){
 await page.goto('/');await page.locator('#lu').fill(process.env.ERP_USER!);await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
 await page.getByRole('button',{name:'Iniciar sesión'}).click();
 await expect(page.getByRole('button',{name:/PRE-REGISTRO/})).toBeVisible();
}
async function openPre(page:Page,dni:string){
 await page.getByRole('button',{name:/PRE-REGISTRO/}).click();
 await expect(page.locator('#pt tr').filter({hasText:dni})).toBeVisible();
 return page.locator('#pt tr').filter({hasText:dni});
}
for(const mode of ['rechazo','conversión','documentos']){
 test(`gestión ADM ${mode}, persistencia, seguridad y limpieza @preregistro-publico`,async({page,request})=>{
  const {base,service,apikey}=fixtureConfig(),adm=await auth(request);
  const id=randomBytes(16).toString('hex'),dni=mode==='rechazo'?'81820001':mode==='conversión'?'81820002':'81820003';
  const path=`preregistro/${id}/dni-1796800000000.png`,temp=`preregistro/${id}/seguro-1796800000000.png`;
  const png=PNG.sync.write(Object.assign(new PNG({width:2,height:2}),{data:Buffer.alloc(16,255)}));
  let aid:string|undefined;
  const get=async(route:string,headers=adm)=>{const r=await request.get(base+'/rest/v1/'+route,{headers});expect(r.ok(),await r.text()).toBeTruthy();return r.json();};
  try{
   expect((await request.post(base+'/storage/v1/object/documentos/'+path,{headers:{...service,'Content-Type':'image/png'},data:png})).ok()).toBeTruthy();
   const row={id,modalidad:'Virtual',nombres:'Persona',apellidos:'Sintética',dni,sexo:'F',fecha_nacimiento:`${new Date().getUTCFullYear()-12}-06-15`,deporte_id:'DEP-LOCAL',sede_id:'SED-LOCAL-A',horario_id:'HOR-LOCAL-A',apoderado:'Tutor Sintético',celular_apoderado:'987654321',doc_dni_frente:path};
   expect((await request.post(base+'/rest/v1/preregistros',{headers:service,data:row})).ok()).toBeTruthy();
   await login(page);
   let tr=await openPre(page,dni);
   if(mode==='rechazo'){
    page.once('dialog',dialog=>dialog.accept());await tr.getByRole('button',{name:'Rechazar',exact:true}).click();
    await expect(tr).toContainText('Rechazada');await page.reload();tr=await openPre(page,dni);await expect(tr).toContainText('Rechazada');
    expect((await get('preregistros?id=eq.'+id))[0]).toMatchObject({estado:'Rechazada',doc_dni_frente:path,alumno_id:null});
    const rpc=await request.post(base+'/rest/v1/rpc/preregistro_convertir',{headers:adm,data:{p_id:id,p_payload:[]}});expect((await rpc.json()).code).toBe('PT409');
   }else if(mode==='conversión'){
    await tr.getByRole('button',{name:'Aceptar',exact:true}).click();
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await expect(page.locator('#m_dni')).toHaveValue(dni);await expect(page.locator('#m_hor')).toHaveValue('HOR-LOCAL-A');
    await page.locator('[data-f=matPaso][data-i="3"]').click();
    await page.locator('#m_cm').fill('10');await page.locator('#m_cmen').fill('20');await page.locator('#m_mes').fill('2');
    // Se pierde la respuesta DESPUÉS de que PostgREST haya confirmado.
    await page.route('**/rpc/preregistro_convertir',async route=>{
     const response=await route.fetch();expect(response.ok(),await response.text()).toBeTruthy();await route.abort('failed');
    },{times:1});
    await page.getByRole('button',{name:'Guardar matrícula',exact:true}).click();
    await expect(page.locator('#toast')).toContainText('Conversión sin confirmar');
    aid=(await get('preregistros?id=eq.'+id))[0].alumno_id;
    expect(aid).toBeTruthy();
    await page.getByRole('button',{name:'Guardar matrícula',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Ficha '+aid,exact:false})).toBeVisible();
    // Reintento desde la pantalla original; la clave es la solicitud, aunque se reserve otro código.
    const replay=await request.post(base+'/rest/v1/rpc/preregistro_convertir',{headers:await auth(request,process.env.ERP_SECOND_ADM!),data:{p_id:id,p_payload:null}});
    expect(await replay.json()).toBe(aid);
    await page.reload();tr=await openPre(page,dni);await expect(tr).toContainText('Aprobada');
    await tr.getByRole('button',{name:'Abrir matrícula',exact:true}).click();await expect(page.getByRole('heading',{name:'Ficha '+aid,exact:false})).toBeVisible();
    expect(await get('alumnos?dni=eq.'+dni)).toHaveLength(1);
    expect(await get('cronograma_cuotas?alumno_id=eq.'+aid+'&order=numero_cuota')).toMatchObject([{numero_cuota:1,monto:20,saldo_pendiente:20},{numero_cuota:2,monto:20,saldo_pendiente:20}]);
    await page.getByRole('button',{name:'Directorio de Alumnos',exact:true}).click();await expect(page.locator('#dt tr').filter({hasText:dni})).toBeVisible();
   }else{
    // Documentos confirmados y referencias históricas no se borran mediante la API ADM.
    expect((await request.delete(base+'/storage/v1/object/documentos',{headers:adm,data:{prefixes:[path]}})).ok()).toBeTruthy();
    expect((await request.get(base+'/storage/v1/object/authenticated/documentos/'+path,{headers:adm})).ok()).toBeTruthy();
    expect((await request.post(base+'/storage/v1/object/documentos/'+temp,{headers:{...adm,'Content-Type':'image/png'},data:png})).ok()).toBeTruthy();
    expect((await request.delete(base+'/storage/v1/object/documentos',{headers:adm,data:{prefixes:[temp]}})).ok()).toBeTruthy();
    expect((await request.get(base+'/storage/v1/object/authenticated/documentos/'+temp,{headers:service})).ok()).toBeFalsy();
   }
   for(const role of ['rec','ent']){
    const denied=await auth(request,role+'@integracion.invalid');
    expect(await get('preregistros?id=eq.'+id,denied)).toEqual([]);
    for(const rpc of ['preregistro_rechazar','preregistro_convertir']){
     const r=await request.post(base+'/rest/v1/rpc/'+rpc,{headers:denied,data:{p_id:id,...(rpc.endsWith('convertir')?{p_payload:null}:{})}});expect((await r.json()).code).toBe('42501');
    }
   }
   for(const headers of [adm,{apikey,Authorization:'Bearer '+apikey}]){
    const deletion=await request.delete(base+'/rest/v1/preregistros?id=eq.'+id,{headers});expect((await deletion.json()).code).toBe('42501');
    const patch=await request.patch(base+'/rest/v1/preregistros?id=eq.'+id,{headers,data:{estado:'Aprobada'}});expect((await patch.json()).code).toBe('42501');
   }
   const anonymous=await request.post(base+'/rest/v1/rpc/preregistro_rechazar',{headers:{apikey,Authorization:'Bearer '+apikey},data:{p_id:id}});expect((await anonymous.json()).code).toBe('42501');
  }finally{
   // Retirada explícita solo de este fixture sintético; credencial solo en worker, nunca en página.
   const rows=await get('preregistros?id=eq.'+id,service);aid=rows[0]?.alumno_id||aid;
   await cleanSolicitud(id);
   if(aid){
    expect(await get('alumnos?id=eq.'+aid,service)).toEqual([]);
    expect(await get('cronograma_cuotas?alumno_id=eq.'+aid,service)).toEqual([]);
   }
   expect((await request.delete(base+'/storage/v1/object/documentos',{headers:service,data:{prefixes:[path,temp]}})).ok()).toBeTruthy();
   await cleanHistory([path,temp]);
   expect(await get('preregistros?id=eq.'+id,service)).toEqual([]);
   expect((await request.get(base+'/storage/v1/object/authenticated/documentos/'+path,{headers:service})).ok()).toBeFalsy();
  }
 });
}
