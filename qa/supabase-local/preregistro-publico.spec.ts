import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';
import { cleanHistory } from './preregistro-fixtures';

const base='http://127.0.0.1:54321';
const headers={apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,Authorization:'Bearer '+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!};
// hasta: 1 = datos del alumno, 2 = sede y horario, 3 = resumen listo para enviar.
async function fill(page: import('@playwright/test').Page, hasta = 3) {
  await page.goto('/#prereg');
  await expect(page.locator('#pp_b')).toBeEnabled();
  await page.locator('#pp_n').fill('Persona');
  await page.locator('#pp_a').fill('Sintética');
  await page.locator('#pp_d').fill('80987655');
  await page.locator('#pp_f').fill(`${new Date().getUTCFullYear()-12}-06-15`);
  await page.locator('#pp_ap').fill('Tutor Sintético');
  await page.locator('#pp_c').fill('987654321');
  if (hasta === 1) return;
  await page.locator('#pp_sig').click();
  await page.locator('#pp_m').selectOption('Virtual');
  await page.locator('#pp_dp').selectOption('DEP-LOCAL');
  await page.locator('#pp_sd').selectOption('SED-LOCAL-A');
  await page.locator('#pp_h').selectOption('HOR-LOCAL-A');
  if (hasta === 2) return;
  await page.locator('#pp_sig').click();
}

test('catálogo fallido mantiene bloqueado el envío @preregistro-publico', async ({page})=>{
  await page.route('**/rpc/preregistro_catalogo',route=>route.fulfill({status:503,body:'{}'}));
  await page.goto('/#prereg');
  await expect(page.locator('#pp_b')).toBeDisabled();
  await expect(page.locator('#toast')).toContainText('No se pudo cargar');
});

test('DNI, celular y horario son obligatorios; categoría y sede filtran la oferta @preregistro-publico', async ({page})=>{
  let submissions=0;
  page.on('request',request=>{if(request.url().includes('/functions/v1/preregistro-submit')) submissions++;});
  await fill(page, 1);
  await page.locator('#pp_d').fill('');
  await page.locator('#pp_sig').click();
  await expect(page.locator('#toast')).toContainText('DNI');
  await page.locator('#pp_d').fill('80987655');
  await page.locator('#pp_c').fill('1');
  await page.locator('#pp_sig').click();
  await expect(page.locator('#toast')).toContainText('9 dígitos');
  await page.locator('#pp_c').fill('987654321');
  await page.locator('#pp_sig').click();
  await page.locator('#pp_dp').selectOption('DEP-LOCAL');
  await page.locator('#pp_sd').selectOption('SED-LOCAL-B');
  await expect(page.locator('#pp_h option[value="HOR-LOCAL-A"]')).toHaveCount(0);
  await page.locator('#pp_ant').click();
  await page.locator('#pp_f').fill('1900-01-01');
  await expect(page.locator('#pp_h')).toBeDisabled();
  await page.locator('#pp_sig').click();
  await expect(page.locator('#toast')).toContainText('Solo se aceptan nacidos');
  expect(submissions).toBe(0);
});

test('MIME JPEG falsificado se rechaza en Edge sin guardar @preregistro-publico', async ({page})=>{
  await fill(page);
  await page.locator('#pp_dn').setInputFiles({name:'falso.jpg',mimeType:'image/jpeg',buffer:Buffer.from('<html>falso</html>')});
  await page.locator('#pp_b').click();
  await expect(page.locator('#toast')).toContainText('No se pudo enviar');
  await expect(page.locator('#pp_b')).toBeEnabled();
});

test('formulario público guarda horario y documento privado real y bloquea doble clic @preregistro-publico', async ({page,request})=>{
  const login=await request.post(base+'/auth/v1/token?grant_type=password',{headers,data:{email:process.env.ERP_USER,password:process.env.ERP_PASSWORD}});
  expect(login.ok()).toBeTruthy();
  const token=(await login.json()).access_token;
  const adm={...headers,Authorization:'Bearer '+token};
  let submissions=0;
  page.on('request',r=>{if(r.url().includes('/functions/v1/preregistro-submit')) submissions++;});
  try {
    await fill(page);
    await page.locator('#pp_dn').setInputFiles({name:'dni.png',mimeType:'image/png',buffer:PNG.sync.write(Object.assign(new PNG({width:2,height:2}),{data:Buffer.alloc(16,255)}))});
    await page.locator('#pp_b').evaluate((button: HTMLButtonElement)=>{button.click();button.click();});
    await expect(page.getByRole('heading',{name:'Pre-registro enviado'})).toBeVisible();
    expect(submissions).toBe(1);
    const response=await request.get(base+'/rest/v1/preregistros?dni=eq.80987655',{headers:adm});
    const rows=await response.json();
    expect(rows).toHaveLength(1);
    expect(rows[0].horario_id).toBe('HOR-LOCAL-A');
    expect(rows[0].doc_dni_frente).toMatch(new RegExp('^preregistro/'+rows[0].id+'/dni-\\d{13}\\.png$'));
    const publicResponse=await request.get(base+'/storage/v1/object/public/documentos/'+rows[0].doc_dni_frente,{headers});
    expect(publicResponse.ok()).toBeFalsy();
  } finally {
    if (process.env.CI !== 'true' || process.env.GITHUB_ACTIONS !== 'true') throw Error('Solo fixture efímero');
    const status=JSON.parse(readFileSync(process.env.ERP_LOCAL_STATUS!, 'utf8'));
    expect(status.API_URL).toBe(base);
    const fixtureHeaders={apikey:status.SERVICE_ROLE_KEY,Authorization:'Bearer '+status.SERVICE_ROLE_KEY};
    const result=await request.get(base+'/rest/v1/preregistros?dni=eq.80987655',{headers:adm});
    for(const row of await result.json()) {
      expect(row.apoderado).toBe('Tutor Sintético');
      expect(row.id).toMatch(/^[a-f0-9]{32}$/);
      if(row.doc_dni_frente) {
        expect(row.doc_dni_frente).toContain('preregistro/'+row.id+'/');
        const cleanup=await request.delete(base+'/storage/v1/object/documentos',{headers:fixtureHeaders,data:{prefixes:[row.doc_dni_frente]}});
        expect(cleanup.ok()).toBeTruthy();
      }
      const deletion=await request.delete(base+'/rest/v1/preregistros?id=eq.'+row.id,{headers:fixtureHeaders});
      expect(deletion.ok()).toBeTruthy();
      await cleanHistory([row.doc_dni_frente].filter(Boolean));
    }
    const remaining=await request.get(base+'/rest/v1/preregistros?dni=eq.80987655',{headers:adm});
    expect(await remaining.json()).toEqual([]);
  }
});
