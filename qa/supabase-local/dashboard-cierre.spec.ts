import { expect, test, type Page } from '@playwright/test';

const tag = { tag: '@dashboard-gerencial' };
const hoy = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
const m2 = `${hoy.year}-${hoy.month}`;
const mesAnterior = (n: number) => new Date(Date.UTC(+hoy.year, +hoy.month - 1 - n, 1)).toISOString().slice(0, 7);
const m1 = mesAnterior(1), vacio = mesAnterior(2);
const centimos = (valor: string) => Math.round(Number(valor.replace(/[^0-9.-]/g, '')) * 100);
type Cache = { revision: number; pendiente: boolean; error: boolean; devengo?: number; sedes: [string, number][] };
type Diagnostico = { estadoPlanillasQA: (mes: string) => Cache; esperarPlanillasQA: () => Promise<void> };
const cache = (page: Page) => page.evaluate(mes => (window as unknown as { __ERP_QA_GERENCIAL__: Diagnostico }).__ERP_QA_GERENCIAL__.estadoPlanillasQA(mes), m2);
async function login(page: Page) {
  await page.goto('/');
  await expect(page.locator('#lu')).toBeVisible();
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page.getByText('Alumnos activos', { exact: true })).toBeVisible({ timeout: 60000 });
}
async function abrir(page: Page, vista: string) {
  const menu = page.locator('button[data-f=go][data-i=home]');
  if (await menu.count()) await menu.first().click();
  await page.locator(`button.si[data-f=nav][data-i=${vista}]`).click();
}
async function listo(page: Page) {
  await expect(page.getByRole('link', { name: 'Descargar TSV', exact: true })).toBeVisible({ timeout: 30000 });
}
async function periodo(page: Page, mes: string) {
  await listo(page);
  await page.locator('[data-ch=setGMy]').selectOption(mes.slice(0, 4));
  await listo(page);
  await page.locator('[data-ch=setGMm]').selectOption(mes.slice(5));
  await listo(page);
}
async function tsv(page: Page) {
  const promesa = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar TSV', exact: true }).click();
  const descarga = await promesa;
  const stream = await descarga.createReadStream();
  if (!stream) throw new Error('No se pudo leer TSV.');
  const partes: Buffer[] = [];
  for await (const p of stream) partes.push(Buffer.from(p));
  return Buffer.concat(partes).toString('utf8').replace(/^\uFEFF/, '');
}
// Oráculo independiente en enteros: [ingresos, alquiler, planilla, kits, otros, utilidad].
// Los ingresos NO incluyen la devolución de S/40 de planilla: el egreso ya se excluye por devengo.
const esperados: Record<string, Record<string, number[]>> = {
  [m1]: {
    'Cierre A': [10000+5005+501+703, 3001, 5000, 2002, 1102+301, 4803],
    'Cierre B': [9000+6007+602+804, 4002, 5001, 2503, 1203+402, 3302],
    'Total global': [32622, 9003, 10001, 4505, 3008, 6105], // incluye alquiler legacy S/20
  },
  [m2]: {
    'Cierre A': [6002+3003+501+703, 3001, 0, 1001, 1001+1102+301, 3803],
    'Cierre B': [7003+4004+602+804, 4002, 0, 1502, 2002+1203+402, 3302],
    'Total global': [22622, 21003, 0, 2503, 6011, -6895], // alquileres ajenos: 20+120
  },
  [vacio]: { 'Cierre A': [0,0,0,0,0,0], 'Cierre B': [0,0,0,0,0,0], 'Total global': [0,10000,0,0,0,-10000] },
};

test('Cierre integral multisede/multimes: fuentes persistidas, tabla, gráficos, acumulado y exportaciones exactas', tag, async ({ page, request }) => {
  test.setTimeout(120000);
  await login(page);
  // Comprueba además las cuotas persistidas, no solo los movimientos de Caja.
  const auth = await request.post(process.env.NEXT_PUBLIC_SUPABASE_URL! + '/auth/v1/token?grant_type=password', {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! }, data: { email: process.env.ERP_USER, password: process.env.ERP_PASSWORD },
  });
  expect(auth.ok()).toBeTruthy();
  const { access_token } = await auth.json();
  const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: 'Bearer '+access_token };
  const cuotas = await request.get(process.env.NEXT_PUBLIC_SUPABASE_URL!+'/rest/v1/cronograma_cuotas?alumno_id=like.QA-CIERRE-ALU-*&order=alumno_id,numero_cuota', { headers });
  expect(cuotas.ok()).toBeTruthy();
  expect((await cuotas.json()).map((x: { monto_abonado: number; saldo_pendiente: number }) => [x.monto_abonado,x.saldo_pendiente])).toEqual([[80,0],[50.01,29.99],[90,0],[40.01,49.99]]);
  const financiero=await request.post(process.env.NEXT_PUBLIC_SUPABASE_URL!+'/rest/v1/rpc/erp_dashboard_planillas', { headers, data: { p_mes:m2+'-01' } });
  expect(financiero.ok()).toBeTruthy();
  const resumen=await financiero.json();
  expect([resumen.devengo,resumen.ajustes_contables,resumen.efectivo_egresos_transaccionales,resumen.efectivo_recuperaciones,resumen.saldo_actual].map(Number)).toEqual([0,-100.01,40,40,100.01]);
  // El ajuste conserva exactamente la imputación original, incluido el céntimo residual.
  expect(resumen.devengo_sedes.filter((x: {sede_id:string})=>x.sede_id.startsWith('SED-QA-CIERRE-')).map((x: {sede_id:string;monto:number})=>[x.sede_id,Number(x.monto)])).toEqual([['SED-QA-CIERRE-A',0],['SED-QA-CIERRE-B',0]]);
  await abrir(page, 'ger');
  const acumulado: Record<string, number> = { 'Cierre A':0, 'Cierre B':0, 'Total global':0 };
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (items: ClipboardItem[]) => {
    (window as unknown as { __cierreExcel: string }).__cierreExcel = await (await items[0].getType('text/plain')).text();
  } } }));
  for (const mes of [vacio, m1, m2]) {
    await periodo(page, mes);
    await page.locator('[data-ch=setGers]').selectOption('*');
    const texto = await tsv(page);
    await page.getByRole('button', { name: 'Copiar para Excel', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __cierreExcel: string }).__cierreExcel)).toBe(texto);
    const filas = texto.split('\n').map(x=>x.split('\t'));
    for(const [nombre, valores] of Object.entries(esperados[mes])) {
      const fila = filas.find(x=>x[1]===nombre);
      expect(fila, `${mes} ${nombre}`).toBeTruthy();
      const observado = fila!.slice(2).map(centimos);
      expect(observado, `${mes} ${nombre}`).toEqual(valores);
      expect(observado.map((x,i)=>x-valores[i])).toEqual([0,0,0,0,0,0]);
      if(mes!==vacio) acumulado[nombre]+=observado[5];
      console.log(`CIERRE_IMPORTES ${JSON.stringify({mes,sede:nombre,esperado:valores,observado,diferencias:observado.map((x,i)=>x-valores[i])})}`);
      if(nombre!=='Total global') {
        const filaTabla=page.getByRole('row').filter({has:page.getByRole('cell',{name:nombre,exact:true})});
        expect((await filaTabla.locator('td').allInnerTexts()).slice(1,7).map(centimos)).toEqual(valores);
      }
    }
    expect(centimos(await page.getByText(/Utilidad neta total del mes:/).innerText())).toBe(esperados[mes]['Total global'][5]);
    for(const [sede,nombre] of [['*','Total global'],['SED-QA-CIERRE-A','Cierre A'],['SED-QA-CIERRE-B','Cierre B']]) {
      await page.locator('[data-ch=setGers]').selectOption(sede);
      const titulo=(await page.locator(`svg[aria-label="Utilidad neta por mes"] g[data-i="${mes}"] title`).textContent())!;
      expect(centimos(titulo.slice(titulo.indexOf(':')+1))).toBe(esperados[mes][nombre][5]);
      const mats=(await page.locator(`svg[aria-label="Matrículas registradas por mes"] g[data-i="${mes}"] title`).textContent())!;
      expect(mats).toMatch(new RegExp(`: ${mes===m1?(sede==='*'?2:1):(mes===m2 && sede==='*'?2:0)} matrículas$`));
      if(sede!=='*') {
        const filtradas=(await tsv(page)).split('\n').map(x=>x.split('\t'));
        expect(filtradas[1].slice(2).map(centimos)).toEqual(esperados[mes][nombre]);
        expect(filtradas[2].slice(2).map(centimos)).toEqual(esperados[mes][nombre]);
      }
    }
  }
  expect(acumulado).toEqual({'Cierre A':8606,'Cierre B':6604,'Total global':-790});
  // El acumulado se contrasta también contra la suma de las barras, por sede/global.
  for(const [sede,nombre] of [['*','Total global'],['SED-QA-CIERRE-A','Cierre A'],['SED-QA-CIERRE-B','Cierre B']]) {
    await page.locator('[data-ch=setGers]').selectOption(sede);
    let observado=0;
    for(const mes of [m1,m2]) {
      const titulo=(await page.locator(`svg[aria-label="Utilidad neta por mes"] g[data-i="${mes}"] title`).textContent())!;
      observado+=centimos(titulo.slice(titulo.indexOf(':')+1));
    }
    expect(observado).toBe(acumulado[nombre]);
    console.log(`CIERRE_ACUMULADO ${nombre}: esperado=${acumulado[nombre]} observado=${observado} diferencia=0 céntimos`);
  }
});

test('Conciliación rechaza diferencias de +1 y -1 céntimo y acepta exactamente cero', tag, async ({ page }) => {
  test.setTimeout(120000);
  let diferencia=1;
  await page.route('**/rest/v1/rpc/erp_dashboard_planillas', async route => {
    const delta=diferencia;
    const respuesta=await route.fetch();
    const datos=await respuesta.json();
    if(route.request().postDataJSON().p_mes===m2+'-01') datos.devengo=(Math.round(Number(datos.devengo)*100)+delta)/100;
    await route.fulfill({response:respuesta,json:datos});
  });
  const esperarConsultas=()=>page.evaluate(()=>(window as unknown as { __ERP_QA_GERENCIAL__: Diagnostico }).__ERP_QA_GERENCIAL__.esperarPlanillasQA());
  const bloqueado=async()=>{
    await expect(page.getByText(/cifras definitivas y exportaciones están bloqueadas/)).toBeVisible({timeout:30000});
    await expect(page.getByRole('link',{name:'Descargar TSV',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Copiar para Excel',exact:true})).toHaveCount(0);
    await esperarConsultas();
  };
  await login(page);
  await abrir(page,'ger');
  await bloqueado();
  const reintentar=async()=>{
    const revision=(await cache(page)).revision;
    await page.getByRole('button',{name:'Reintentar consulta financiera',exact:true}).click();
    await expect.poll(async()=>(await cache(page)).revision,{timeout:30000}).toBeGreaterThan(revision);
    await esperarConsultas();
  };
  diferencia=-1;
  await reintentar();
  await bloqueado();
  diferencia=0;
  await reintentar();
  await listo(page);
});

// Pantalla de planillas simplificada: ya no existen los formularios de emitir/recuperar/anular.
test.skip('Caché financiera se actualiza al emitir, pagar, recuperar y anular desde UI sin recarga', tag, async ({ page }) => {
  test.setTimeout(120000);
  await login(page);
  await abrir(page,'ger');
  await periodo(page,m2);
  const inicio=await page.evaluate(()=>performance.timeOrigin);
  const navegaciones: string[]=[];
  page.on('framenavigated',frame=>{if(frame===page.mainFrame()) navegaciones.push(frame.url());});
  const inicial=await cache(page);
  expect(inicial.error).toBe(false);
  let revision=inicial.revision;
  const verificar=async (devengo: number, a: number, b: number) => {
    await expect.poll(async()=>{
      const c=await cache(page);
      return [c.revision>revision,c.pendiente,c.error,Math.round((c.devengo||0)*100),Math.round((c.sedes.find(x=>x[0]==='SED-QA-CIERRE-A')?.[1]||0)*100),Math.round((c.sedes.find(x=>x[0]==='SED-QA-CIERRE-B')?.[1]||0)*100)];
    }).toEqual([true,false,false,devengo,a,b]);
    revision=(await cache(page)).revision;
    expect(await page.evaluate(()=>performance.timeOrigin)).toBe(inicio);
    expect(navegaciones).toEqual([]);
  };
  const comprobarVista = async (extras: number[]) => {
    await abrir(page,'ger');
    await listo(page);
    await page.locator('[data-ch=setGers]').selectOption('*');
    const filas=(await tsv(page)).split('\n').map(x=>x.split('\t'));
    const totalEsperado=[...esperados[m2]['Total global']];
    totalEsperado[2]+=extras[0]+extras[1]; totalEsperado[5]-=extras[0]+extras[1];
    expect(filas.find(x=>x[1]==='Total global')!.slice(2).map(centimos)).toEqual(totalEsperado);
    for(const [i,nombre] of ['Cierre A','Cierre B'].entries()) {
      const esperado=[...esperados[m2][nombre]];
      esperado[2]+=extras[i]; esperado[5]-=extras[i];
      expect(filas.find(x=>x[1]===nombre)!.slice(2).map(centimos)).toEqual(esperado);
      await page.locator('[data-ch=setGers]').selectOption('SED-QA-CIERRE-'+['A','B'][i]);
      const titulo=(await page.locator(`svg[aria-label="Utilidad neta por mes"] g[data-i="${m2}"] title`).textContent())!;
      expect(centimos(titulo.slice(titulo.indexOf(':')+1))).toBe(esperado[5]);
    }
    await abrir(page,'personal');
    await page.locator('[data-f=perTab][data-i=p]').click();
    await expect(page.locator('#pp_pago_planilla')).toBeVisible();
  };
  await abrir(page,'personal');
  await page.locator('[data-f=perTab][data-i=p]').click();
  const row=page.locator('#per_pay_data tbody tr').filter({hasText:'QA-CIERRE-INTERACTIVO'});
  await expect(row).toBeVisible();
  const emitir=row.locator('[data-f=planillaEmitir]');
  const id=(await emitir.getAttribute('data-i'))!;
  await emitir.click();
  await verificar(3001,1500,1501);
  await expect(page.locator('#pp_pago_planilla option[value="'+id+'"]')).toHaveCount(1);
  await comprobarVista([1500,1501]);
  await page.locator('#pp_pago_planilla').selectOption(id);
  await page.locator('#pp_pago_monto').fill('10.01');
  await page.locator('#pp_pago_sede').selectOption('SED-QA-CIERRE-A');
  await page.locator('#pp_pago_ref').fill('QA Cierre interactivo pago');
  await page.locator('[data-f=planillaPagar]').click();
  await verificar(3001,1500,1501);
  await expect(row).toContainText('Parcialmente pagada');
  await comprobarVista([1500,1501]);
  const pagos=page.locator('#pp_reversion_pago option');
  const opcion=await pagos.evaluateAll((opciones,idPlanilla)=>opciones.find(x=>x.textContent?.includes(idPlanilla))?.getAttribute('value'),id);
  expect(opcion).toBeTruthy();
  await page.locator('#pp_reversion_pago').selectOption(opcion!);
  await page.locator('#pp_reversion_motivo').fill('QA recuperación efectiva');
  await page.locator('#pp_reversion_ref').fill('QA comprobante recuperación');
  await page.locator('button[data-f=planillaRevertir]').filter({hasText:'Registrar recuperación'}).click();
  await verificar(3001,1500,1501);
  await expect(row).toContainText('Emitida');
  await expect(page.locator('#pp_anular_id option[value="'+id+'"]')).toHaveCount(1);
  await comprobarVista([1500,1501]);
  await page.locator('#pp_anular_id').selectOption(id);
  await page.locator('#pp_anular_motivo').fill('QA cierre definitivo');
  await page.locator('[data-f=planillaAnular]').click();
  await verificar(0,0,0);
  await expect(row).toContainText('Anulada');
  await abrir(page,'ger');
  await listo(page);
  await page.locator('[data-ch=setGers]').selectOption('*');
  const fila=(await tsv(page)).split('\n').map(x=>x.split('\t')).find(x=>x[1]==='Cierre A')!;
  expect(fila.slice(2).map(centimos)).toEqual(esperados[m2]['Cierre A']);
  expect(navegaciones).toEqual([]);
  console.log('CIERRE_CACHE emisión/pago/recuperación/anulación: revisiones nuevas, devengo 30.01/30.01/30.01/0.00, reparto 15.00+15.01, sin navegación ni recarga.');
});
