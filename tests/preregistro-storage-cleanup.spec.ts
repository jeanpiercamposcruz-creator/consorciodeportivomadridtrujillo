import { test, expect } from '@playwright/test';

const url = process.env.ERP_URL;

test.skip(!url, 'La prueba requiere ERP_URL y Supabase QA configurado en el build');

test('sube un documento privado y la Edge Function lo elimina en QA', async ({ browser }) => {
  const page = await browser.newPage();
  let ruta = '';
  let limpiezaConfirmada = false;

  try {
    await page.goto(new URL('#prereg', url!).toString(), { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Pre-registro de alumno' }).waitFor();
    const result = await page.evaluate(async () => {
      const config = (window as unknown as {
        __ERP_CONFIG__?: { supabaseUrl: string; supabaseKey: string };
      }).__ERP_CONFIG__;
      if (!config) throw new Error('No se cargó la configuración pública de Supabase');

      const id = crypto.randomUUID().replace(/-/g, '');
      const ruta = 'preregistro/' + id + '/dni-' + Date.now() + '.jpg';
      const base = config.supabaseUrl.replace(/\/+$/, '');
      const headers = {
        apikey: config.supabaseKey,
        Authorization: 'Bearer ' + config.supabaseKey,
        'Content-Type': 'image/jpeg',
      };
      const subida = await fetch(base + '/storage/v1/object/documentos/' + ruta, {
        method: 'POST',
        headers,
        body: new Blob(['QA temporal'], { type: 'image/jpeg' }),
      });
      if (!subida.ok) return { ruta, subida: subida.status, limpieza: 0, cuerpo: null };

      const limpieza = await fetch(base + '/functions/v1/preregistro-cleanup', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [ruta] }),
      });
      const cuerpo = await limpieza.json().catch(() => null);
      return { ruta, subida: subida.status, limpieza: limpieza.status, cuerpo };
    });

    ruta = result.ruta;
    expect(result.subida).toBe(200);
    expect(result.limpieza).toBe(200);
    expect(result.cuerpo).toEqual({ deleted: 1 });
    limpiezaConfirmada = true;
  } finally {
    if (ruta && !limpiezaConfirmada) {
      await page.evaluate(async (rutaQA) => {
        const config = (window as unknown as {
          __ERP_CONFIG__?: { supabaseUrl: string; supabaseKey: string };
        }).__ERP_CONFIG__;
        if (!config) return;
        const headers = {
          apikey: config.supabaseKey,
          Authorization: 'Bearer ' + config.supabaseKey,
          'Content-Type': 'application/json',
        };
        await fetch(config.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/preregistro-cleanup', {
          method: 'POST',
          headers,
          body: JSON.stringify({ prefixes: [rutaQA] }),
        }).catch(() => undefined);
      }, ruta).catch(() => undefined);
    }
    await page.close();
  }
});
