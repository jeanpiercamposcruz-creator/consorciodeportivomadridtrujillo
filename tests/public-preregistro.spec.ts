import { test, expect } from '@playwright/test';
const url=process.env.ERP_URL;
test.skip(!url,'Requiere ERP_URL con el backend de la revisión');

test('un fallo del envío restaura el formulario sin escrituras directas desde navegador @preregistro-publico',async({browser})=>{
  const page=await browser.newPage();
  let submitted=0, directWrites=0;
  page.on('request',request=>{
    if(request.method()==='POST' && /\/storage\/v1\/object\/|\/rest\/v1\/preregistros/.test(request.url())) directWrites++;
  });
  const year=new Date().getUTCFullYear()-12;
  await page.route('**/rpc/preregistro_catalogo',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{horario_id:'HOR-QA',deporte_id:'DEP-QA',deporte:'Deporte sintético',sede_id:'SED-QA',sede:'Sede sintética',categoria:year,dia:'1',inicio:'16:00',fin:'17:00'}])}));
  await page.route('**/functions/v1/preregistro-submit',route=>{submitted++;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'No se pudo enviar'})});});
  try {
    await page.goto(new URL('#prereg',url).toString());
    await expect(page.locator('#pp_b')).toBeEnabled();
    for(const [id,value] of [['pp_n','Persona'],['pp_a','Sintética'],['pp_d','12345678'],['pp_ap','Tutor Sintético'],['pp_c','987654321'],['pp_f',`${year}-06-15`]]) await page.locator('#'+id).fill(value);
    await page.locator('#pp_sig').click();
    await page.locator('#pp_m').selectOption('Virtual');
    await page.locator('#pp_dp').selectOption('DEP-QA');
    await page.locator('#pp_sd').selectOption('SED-QA');
    await page.locator('#pp_h').selectOption('HOR-QA');
    await page.locator('#pp_sig').click();
    await page.locator('#pp_b').click();
    await expect(page.locator('#toast')).toContainText('No se pudo enviar');
    await expect(page.locator('#pp_b')).toBeEnabled();
    expect(submitted).toBe(1);
    expect(directWrites).toBe(0);
  } finally {await page.close();}
});

test('cleanup exige JWT y la clave anon no autoriza eliminar documentos @preregistro-publico',async({request})=>{
  const endpoint=process.env.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/preregistro-cleanup';
  const noJwt=await request.post(endpoint,{data:{prefixes:['preregistro/'+ 'a'.repeat(32)+'/dni-1796800000000.jpg']}});
  expect(noJwt.status()).toBe(401);
  const denied=await request.post(endpoint,{headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,Authorization:'Bearer '+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},data:{prefixes:['preregistro/'+ 'a'.repeat(32)+'/dni-1796800000000.jpg']}});
  expect(denied.status()).toBe(403);
});
