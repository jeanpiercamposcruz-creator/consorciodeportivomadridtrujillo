import { test, expect, type Page } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';

const url = process.env.ERP_URL;
const usuario = process.env.ERP_USER;
const segundoUsuario = process.env.ERP_SECOND_ADM;
const password = process.env.ERP_PASSWORD;
const e2eConfigurado = Boolean(url && usuario && password);

test.describe('Pruebas funcionales del ERP Consorcio Deportivo', () => {
  test.describe.configure({
    mode: process.env.NEXT_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:54321' ? 'default' : 'serial',
  });
  // En CI sin credenciales de QA, omite las pruebas autenticadas de forma explícita.
  // Nunca se deben guardar credenciales dentro del repositorio.
  test.skip(
    !e2eConfigurado,
    'Pruebas E2E omitidas: configura ERP_URL, ERP_USER y ERP_PASSWORD como secretos de GitHub Actions.'
  );

  let page: Page;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120000);
    if (!url || !usuario || !password) return;

    const diagnosticos: string[] = [];
    page = await browser.newPage();
    page.on('pageerror', (e) => {
      diagnosticos.push('pageerror: ' + e.message);
      console.log('ERP pageerror:', e.stack || e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') diagnosticos.push('console: ' + m.text());
    });
    page.on('requestfailed', (r) =>
      diagnosticos.push('request: ' + r.url() + ' -> ' + (r.failure()?.errorText || 'falló'))
    );
    page.on('response', (r) => {
      if (r.status() >= 500) diagnosticos.push('response: HTTP ' + r.status() + ' ' + r.url());
    });
    // Integración real: no simular perfil, permisos ni datos de Supabase QA.
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const app = document.querySelector('#app');
      const texto = app?.textContent || '';
      return texto.includes('Usuario') || texto.includes('No se pudo cargar') ||
        texto.includes('Error de configuración');
    }, null, { timeout: 30000 });

    const inicio = await page.locator('#app').innerText();
    if (!inicio.includes('Usuario')) {
      throw new Error('El ERP no terminó de iniciar. Pantalla: ' + inicio +
        '. Diagnóstico: ' + diagnosticos.join(' | '));
    }

    const dashboard = page.getByText('Alumnos activos');
    await page.locator('#lu').fill(usuario);
    await page.locator('#lp').fill(password);
    await page.getByRole('button', { name: /Iniciar sesión/i }).click();
    // doLogin2 captura ambas credenciales de forma síncrona antes del primer
    // await; limpiarlas evita que los traces/reportes de CI las adjunten.
    await page.locator('#lu').fill('');
    await page.locator('#lp').fill('');
    await expect(page.locator('#lp')).toHaveValue('');
    try {
      await expect(dashboard).toBeVisible({ timeout: 90000 });
    } catch (error) {
      const aviso = await page.locator('#toast').innerText().catch(() => '');
      await expect(page.getByRole('button', { name: /Iniciar sesión/i })).toBeEnabled({ timeout: 5000 });
      throw new Error('El acceso QA no llegó al dashboard en una única sesión de prueba. ' +
        'El formulario recuperó el estado de login. Aviso: ' + aviso +
        '. Diagnóstico: ' + diagnosticos.join(' | ') + '. Error: ' + String(error));
    }
  });

  test.afterAll(async () => {
    await page?.close();
  });

  const cerrarDialogoResidual = async () => {
    // Los comprobantes usan #mod y su botón de cierre data-f="cl".
    // Resolverlo por selector evita depender del nombre accesible del botón.
    const modal = page.locator('#mod');
    if (await modal.isVisible().catch(() => false)) {
      const cerrarModal = modal.locator('button[data-f="cl"]');
      if (await cerrarModal.isVisible().catch(() => false)) {
        await cerrarModal.click();
        await expect(modal).toBeHidden({ timeout: 8000 });
      }
    }
    const dialogo = page.getByRole('dialog').first();
    if (await dialogo.isVisible().catch(() => false)) {
      const cerrar = dialogo.getByRole('button', { name: 'Cerrar', exact: true });
      if (await cerrar.isVisible().catch(() => false)) {
        await cerrar.click();
        await expect(dialogo).toBeHidden({ timeout: 8000 });
      }
    }
  };

  // La navegación es idempotente y espera a que desaparezcan overlays
  // transitorios de guardado antes de pulsar Cancelar o cambiar de módulo.
  const irDirectorio = async () => {
    await cerrarDialogoResidual();
    await expect(page.locator('#toast.show')).toHaveCount(0, { timeout: 10000 });
    // Un comprobante puede aparecer mientras esperamos a que se retire el aviso de guardado.
    await cerrarDialogoResidual();
    const encabezado = page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true });
    if (!(await encabezado.isVisible().catch(() => false))) {
      const salir = page.locator('button[data-i="dir"][data-f="go"]:visible').first();
      if (await salir.isVisible().catch(() => false) && await salir.isEnabled()) {
        await salir.click();
      } else {
        const acceso = page.locator('button[data-i="dir"][data-f="nav"]:visible')
          .or(page.getByRole('button', { name: 'Directorio de Alumnos', exact: true }).filter({ visible: true }))
          .first();
        await expect(acceso).toBeVisible({ timeout: 10000 });
        await expect(acceso).toBeEnabled({ timeout: 10000 });
        await acceso.click();
      }
    }
    await expect(encabezado).toBeVisible({ timeout: 10000 });
  };

  const guardarMatriculaConfirmada = async () => {
    const [respuesta] = await Promise.all([
      page.waitForResponse((r) =>
        new URL(r.url()).pathname === '/rest/v1/rpc/erp_persistir_lote' &&
        r.request().method() === 'POST', { timeout: 15000 }),
      page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click({ timeout: 10000 }),
    ]);
    expect(respuesta.ok(), await respuesta.text()).toBe(true);
  };

  test.beforeEach(async () => {
    await cerrarDialogoResidual();
  });

  test.afterEach(async () => {
    await cerrarDialogoResidual();
  });


  test('Probar modulo de Alumnos activos', { tag: '@matriculas' }, async () => {
    await expect(page.getByText('Alumnos activos')).toBeVisible();
  });

  test('Validar formulario de nueva matrícula sin guardar datos', { tag: '@matriculas' }, async () => {
    // El inicio es el dashboard. Entramos al módulo Directorio de Alumnos desde su acceso directo.
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Nueva matrícula/i }).click();

    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await expect(page.locator('#m_nom')).toBeVisible();
    await expect(page.locator('#m_ape')).toBeVisible();
    await expect(page.locator('#m_dni')).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await expect(page.locator('#m_sed')).toBeVisible();
    await expect(page.locator('#m_dep')).toBeVisible();

    // El formulario vacío debe mostrar validación y no crear ningún registro.
    await page.getByRole('button', { name: 'Guardar matrícula' }).click();
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).not.toBeEmpty();
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
  });

  test('Persistir matrícula, distribución de abonos y Caja en Supabase QA', { tag: '@matriculas' }, async () => {
    test.setTimeout(90000);
    const dni = String(randomInt(10_000_000, 99_999_999));
    type ResultadoMatriculaQA = {
      alumno: { id: string; monto_pagado: number | string };
      cuotas: Array<{ numero_cuota: number; monto: number | string; monto_abonado: number | string; saldo_pendiente: number | string; estado: string }>;
      caja: { tipo: string; monto: number | string; origen: string };
      allocation: Array<{ destino: string; cuota: number; monto: number }>;
      restored: { pagado: number | string; cuotas: Array<{ n: number; abonado: number; saldo: number; estado: string }>; caja: Array<{ monto: number }> };
    };
    type HerramientaMatriculaQA = {
      prepararIdMatricula: (dni: string) => Promise<string>;
      verificarMatriculaCompleta: (dni: string) => Promise<ResultadoMatriculaQA>;
      cleanupMatricula: (dni: string) => Promise<{ removed: boolean }>;
    };
    try {
      const preparado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaMatriculaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitada la herramienta de matrícula en Supabase QA.');
        return api.prepararIdMatricula(d);
      }, dni);
      expect(preparado).toBe('RPC');

      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Nueva matrícula/i }).click();
      await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

      const anioNacimiento = 2014; // HOR-0001: sede SED-CSJ, deporte DEP-FUT y categoría 2014.
      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nom').fill('QA');
      await page.locator('#m_ape').fill('Persistencia');
      await page.locator('#m_dni').fill(dni);
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_sed').selectOption('SED-CSJ');
      await page.locator('#m_dep').selectOption('DEP-FUT');
      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nac').fill(anioNacimiento + '-06-15');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await expect(page.locator('#m_hor option[value="HOR-0001"]')).toHaveCount(1);
      // Mantener el selector vacío para comprobar que el formulario bloquea una nueva matrícula sin horario.
      await page.locator('#m_hor').selectOption('');
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_cm').fill('50');
      await page.locator('#m_cmen').fill('90');
      await page.locator('#m_mes').fill('2');
      await page.locator('#m_pag').fill('230');
      await page.getByRole('button', { name: 'Guardar matrícula' }).click();
      await expect(page.locator('#toast')).toContainText('Selecciona un horario válido');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_hor').selectOption('HOR-0001');
      await page.locator('button[data-f="matPay"]').evaluate((element) => {
        const button = element as HTMLButtonElement;
        // Simula dos eventos de clic seguidos incluso si el primer evento ya deshabilitó el botón.
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      try {
        await expect(page.locator('#toast')).toContainText('Matrícula guardada', { timeout: 20000 });
      } catch (error) {
        const diagnostico = await page.evaluate(() => ({
          nombres: (document.querySelector('#m_nom') as HTMLInputElement | null)?.value ?? null,
          apellidos: (document.querySelector('#m_ape') as HTMLInputElement | null)?.value ?? null,
          dni: (document.querySelector('#m_dni') as HTMLInputElement | null)?.value ?? null,
          toast: document.querySelector('#toast')?.textContent ?? null,
          ultimoError: (window as Window & { __ERP_QA_LAST_SAVE_ERROR__?: string }).__ERP_QA_LAST_SAVE_ERROR__ ?? null,
          persistencia: (window as Window & { __ERP_QA_LAST_PERSISTENCIA_DIAG__?: unknown }).__ERP_QA_LAST_PERSISTENCIA_DIAG__ ?? null,
        }));
        throw new Error('La matrícula QA no se confirmó. Diagnóstico: ' + JSON.stringify(diagnostico) + '. ' + String(error));
      }

      const verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaMatriculaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de matrícula QA.');
        return api.verificarMatriculaCompleta(d);
      }, dni);
      expect(Number(verificado.alumno.monto_pagado)).toBe(230);
      expect(verificado.cuotas).toHaveLength(2);
      expect(verificado.cuotas.every((x) =>
        Number(x.monto) === 90 && Number(x.monto_abonado) === 90 &&
        Number(x.saldo_pendiente) === 0 && x.estado === 'Pagada'
      )).toBeTruthy();
      expect(verificado.caja.tipo).toBe('I');
      expect(Number(verificado.caja.monto)).toBe(230);
      expect(verificado.allocation).toEqual([
        { destino: 'Matrícula', cuota: 0, monto: 50 },
        { destino: 'Cuota', cuota: 1, monto: 90 },
        { destino: 'Cuota', cuota: 2, monto: 90 },
      ]);
      expect(Number(verificado.restored.pagado)).toBe(230);
      expect(verificado.restored.cuotas).toHaveLength(2);
      expect(verificado.restored.caja).toHaveLength(1);

      // El comprobante se abre después de confirmar Caja; cerrarlo antes de la siguiente prueba
      // evita que su overlay intercepte la navegación cuando el pago termina de forma asíncrona.
      const recibo = page.locator('#mod');
      await expect(recibo).toBeVisible({ timeout: 10000 });
      await recibo.locator('button[data-f="cl"]').click();
      await expect(recibo).toBeHidden();
    } finally {
      const limpieza = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaMatriculaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de matrícula QA.');
        return api.cleanupMatricula(d);
      }, dni);
      expect(limpieza.removed).toBe(true);
    }
  });

  test('Reservar identificadores de matrícula únicos bajo concurrencia en Supabase QA', { tag: '@matriculas' }, async () => {
    type HerramientaIdsQA = {
      probarIdsMatriculaConcurrentes: () => Promise<{ ids: string[]; unique: number }>;
    };
    const resultado = await page.evaluate(async () => {
      const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaIdsQA }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está habilitada la prueba de IDs de matrícula en Supabase QA.');
      return api.probarIdsMatriculaConcurrentes();
    });
    expect(resultado.ids).toHaveLength(2);
    expect(resultado.unique).toBe(2);
    expect(new Set(resultado.ids).size).toBe(2);
    const prefijo = String(new Date().getFullYear()).slice(-2);
    for (const id of resultado.ids) {
      expect(id).toMatch(new RegExp('^' + prefijo + '[0-9]{4}' + '$'));
    }
  });

  test('Rechazar nombres inválidos sin guardar matrícula', { tag: '@matriculas' }, async () => {
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Nueva matrícula/i }).click();

    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nom').fill('123');
    await page.locator('#m_ape').fill('Prueba QA');
    await page.getByRole('button', { name: 'Guardar matrícula' }).click();

    await expect(page.locator('#toast')).toContainText('Nombres o apellidos inválidos');
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await expect(page.locator('#m_nom')).toHaveValue('123');

    // Salimos sin guardar: la prueba no crea ni modifica alumnos.
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });


  test('Rechazar fecha de nacimiento fuera de rango y monto de matrícula inválido', { tag: '@matriculas' }, async () => {
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Nueva matrícula/i }).click();
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nom').fill('Prueba');
    await page.locator('#m_ape').fill('QA');
    await page.locator('#m_nac').fill('1900-01-01');
    await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Fecha de nacimiento fuera del rango');
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nac').fill('2016-01-01');
    await page.locator('[data-f=matPaso][data-i="3"]').click();
    await page.locator('#m_cm').fill('100000');
    await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Monto inválido');
    await page.locator('[data-f=matPaso][data-i="3"]').click();
    await expect(page.locator('#m_cm')).toHaveValue('100000');

    // Un abono diario negativo nunca debe reducir el total pagado ni disparar una reversión.
    await page.locator('#m_cm').fill('50');
    await page.locator('#m_hoy').fill('-10');
    await expect(page.locator('#m_hoy')).toHaveValue('0');
    await expect(page.locator('#m_pag')).toHaveValue('0');
    await expect(page.locator('#toast')).toContainText('El monto a pagar hoy no puede ser negativo');

    // Cancelar descarta los datos inválidos; no se crea una matrícula ni un movimiento de caja.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });

  test('Rechazar DNI duplicado sin guardar matrícula', { tag: '@matriculas' }, async () => {
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();

    const dniExistente = await page.locator('#dt table tr').evaluateAll((rows) => {
      for (const row of rows.slice(1)) {
        const dni = row.querySelectorAll('td')[2]?.textContent?.trim() || '';
        if (/^\d{8}$/.test(dni)) return dni;
      }
      return '';
    });
    expect(dniExistente).toMatch(/^\d{8}$/);

    await page.getByRole('button', { name: /Nueva matrícula/i }).click();
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nom').fill('Prueba');
    await page.locator('#m_ape').fill('QA');
    await page.locator('#m_dni').fill(dniExistente);
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await page.locator('#m_sed').selectOption('SED-CSJ');
    await page.locator('#m_dep').selectOption('DEP-FUT');
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nac').fill('2014-06-15');
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await expect(page.locator('#m_hor option[value="HOR-0001"]')).toHaveCount(1);
    await page.locator('#m_hor').selectOption('HOR-0001');
    await page.getByRole('button', { name: 'Guardar matrícula' }).click();

    await expect(page.locator('#toast')).toContainText('Ese DNI ya está registrado');
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

    // Cancelar sale del formulario; no se crea ni modifica ningún registro.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });

  test('Filtrar alumnos por estado y restablecer filtros', { tag: '@matriculas' }, async () => {
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();

    const filas = page.locator('#dt table tr');
    const cantidadInicial = await filas.count();
    await page.getByLabel('Estado').selectOption('Activo');

    const estadosVisibles = await filas.evaluateAll((rows) =>
      rows.slice(1).map((row) => row.querySelectorAll('td')[7]?.textContent?.trim() || '')
        .filter(Boolean)
    );
    expect(estadosVisibles.length).toBeGreaterThan(0);
    expect(estadosVisibles.every((estado) => estado === 'Activo')).toBeTruthy();

    await page.getByRole('button', { name: 'Limpiar filtros', exact: true }).click();
    await expect(page.getByLabel('Estado')).toHaveValue('');
    await expect(filas).toHaveCount(cantidadInicial);
  });

  test('Buscar alumnos sin modificar registros', { tag: '@matriculas' }, async () => {
    // Volvemos al directorio desde el menú lateral; la búsqueda solo filtra la vista.
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();

    // La función tbl() coloca también el encabezado dentro de tbody; contamos todas las filas.
    const filasTabla = page.locator('#dt table tr');
    const buscador = page.getByPlaceholder('Ej. Luis, 71234567 o 260001', { exact: true });
    await expect(buscador).toHaveCount(1);
    await expect(buscador).toBeVisible();

    const cantidadInicial = await filasTabla.count();
    expect(cantidadInicial).toBeGreaterThan(2);

    await buscador.fill('QA_BUSQUEDA_SIN_RESULTADOS_938472');
    await expect(buscador).toHaveValue('QA_BUSQUEDA_SIN_RESULTADOS_938472');
    // Dos filas esperadas: encabezado y mensaje "Sin registros todavía".
    await expect(filasTabla).toHaveCount(2);
    await expect(page.getByText('Sin registros todavía.', { exact: true })).toBeVisible();

    await buscador.fill('');
    await expect(filasTabla).toHaveCount(cantidadInicial);
    await expect(page.getByText('Buscar por nombre, DNI o código', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Sede')).toBeVisible();
    await expect(page.getByLabel('Deporte')).toBeVisible();
    await expect(page.getByLabel('Estado')).toBeVisible();
  });

  test('Abrir ficha de alumno y cancelar sin guardar cambios', { tag: '@matriculas' }, async () => {
    const encabezadoDirectorio = page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true });
    if (!(await encabezadoDirectorio.isVisible())) {
      await irDirectorio();
    }
    await expect(encabezadoDirectorio).toBeVisible();

    const primeraFila = page.locator('#dt table tr').nth(1);
    const codigo = (await primeraFila.locator('td').first().innerText()).trim();
    expect(codigo).not.toBe('');
    await primeraFila.getByRole('button', { name: 'Abrir', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Ficha ' + codigo, exact: false })).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await expect(page.locator('#m_nom')).toBeVisible();
    await expect(page.locator('#m_nom')).not.toHaveValue('');
    await expect(page.locator('#m_ape')).toBeVisible();
    await expect(page.locator('#m_ape')).not.toHaveValue('');
    await expect(page.locator('#m_dni')).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await expect(page.locator('#m_sed')).toBeVisible();
    await expect(page.locator('#m_dep')).toBeVisible();

    // Cancelar vuelve al directorio; no se pulsa Guardar matrícula.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });

  test('Navegar al modulo de Sedes y Alquileres', async () => {
    // El menú y el encabezado pueden compartir el mismo texto.
    // Selecciona la primera coincidencia para navegar y valida el encabezado por rol.
    await page.getByText('Sedes y Alquileres', { exact: true }).first().click();

    await expect(
      page.getByRole('heading', { name: 'Sedes y Alquileres', exact: true })
    ).toBeVisible();
  });

  test('Consultar sedes, buscar y revisar pestañas sin modificar datos', async () => {
    await page.getByText('Sedes y Alquileres', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Sedes y Alquileres', exact: true })).toBeVisible();

    const buscador = page.getByPlaceholder('Buscar por código, nombre o dirección...', { exact: true });
    const filas = page.locator('#sed_t table tr');
    await expect(buscador).toBeVisible();
    const cantidadInicial = await filas.count();
    expect(cantidadInicial).toBeGreaterThan(2);

    await buscador.fill('QA_SEDE_INEXISTENTE_9342');
    await expect(filas).toHaveCount(2);
    await expect(page.getByText('Sin registros todavía.', { exact: true })).toBeVisible();

    await buscador.fill('');
    await expect(filas).toHaveCount(cantidadInicial);

    await page.locator('button[data-f="sedTab"][data-i="c"]').click();
    await expect(page.getByRole('heading', { name: 'Nuevo contrato de alquiler', exact: true })).toBeVisible();

  });

  test('Consultar personal, buscar y revisar pestañas sin modificar datos', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();

    const buscador = page.getByPlaceholder('Buscar por DNI, nombre, cargo o especialidad...', { exact: true });
    const filas = page.locator('#per_t table tr');
    await expect(buscador).toBeVisible();
    const cantidadInicial = await filas.count();
    expect(cantidadInicial).toBeGreaterThan(2);

    await buscador.fill('QA_PERSONAL_INEXISTENTE_9342');
    await expect(filas).toHaveCount(2);
    await expect(page.getByText('Sin registros todavía.', { exact: true })).toBeVisible();

    await buscador.fill('');
    await expect(filas).toHaveCount(cantidadInicial);

    await page.locator('button[data-f="perTab"][data-i="c"]').click();
    await expect(page.getByRole('heading', { name: 'Contratos del personal', exact: true })).toBeVisible();

    await page.locator('button[data-f="go"][data-i="home"]').last().click();
    await expect(page.getByRole('heading', { name: /^Hola, / })).toBeVisible();
  });

  // Pantalla de planillas simplificada: se retiraron los formularios de vigencias/borradores/reversiones.
  test.skip('Mostrar los cinco estados de ciclo de vida de planillas @personal-planillas', async () => {
    test.setTimeout(120000);
    const etiquetas = await page.evaluate(() => eval(`(() => {
      const planillas = [
        { estado: 'BORRADOR', devengo: null, pagado_neto: 0, saldo: null, personal_id: 'QA-1' },
        { estado: 'EMITIDA', devengo: 100, pagado_neto: 0, saldo: 100, personal_id: 'QA-2' },
        { estado: 'EMITIDA', devengo: 100, pagado_neto: 40, saldo: 60, personal_id: 'QA-3' },
        { estado: 'EMITIDA', devengo: 100, pagado_neto: 100, saldo: 0, personal_id: 'QA-4' },
        { estado: 'ANULADA', devengo: 100, pagado_neto: 0, saldo: 0, personal_id: 'QA-5' },
      ];
      const el = document.createElement('div'); el.innerHTML = tablaConciliacion({ planillas });
      const estado = [...el.querySelectorAll('tr:first-child th')].findIndex((th) => th.innerText.trim() === 'Estado');
      return [...el.querySelectorAll('tbody tr')].slice(1).map((tr) => tr.cells[estado].innerText.trim());
    })()`));
    expect(etiquetas).toEqual(['Borrador · sin devengo', 'Emitida', 'Parcialmente pagada', 'Pagada', 'Anulada']);
  });

  // Pantalla de planillas simplificada: se retiraron los formularios de vigencias/borradores/reversiones.
  test.skip('Las claves de operación se mantienen entre recargas y se aíslan por cuenta y backend @personal-planillas', async ({ browser }) => {
    test.setTimeout(120000);
    const operacion = () => page.evaluate(() => eval(`idOperacionPlanilla('pago', '["planilla-QA",1,"2026-12-08","SED-QA","REF-QA"]')`));
    const reversion = () => page.evaluate(() => eval(`idOperacionPlanilla('reversion', '["pago-QA","2026-12-08","motivo QA","REC-QA"]')`));
    const original = await operacion();
    const originalReversion = await reversion();
    expect(original).toMatch(/^[0-9a-f-]{36}$/i);
    expect(originalReversion).toMatch(/^[0-9a-f-]{36}$/i);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 30000 });
    expect(await operacion()).toBe(original);
    expect(await reversion()).toBe(originalReversion);
    const nuevaContexto = await browser.newContext();
    const nuevaPestana = await nuevaContexto.newPage();
    await nuevaPestana.goto(url!, { waitUntil: 'domcontentloaded' });
    await nuevaPestana.locator('#lu').fill(usuario!);
    await nuevaPestana.locator('#lp').fill(password!);
    await nuevaPestana.getByRole('button', { name: /Iniciar sesión/i }).click();
    await nuevaPestana.locator('#lu').fill('');
    await nuevaPestana.locator('#lp').fill('');
    await expect(nuevaPestana.getByText('Alumnos activos')).toBeVisible({ timeout: 30000 });
    expect(await nuevaPestana.evaluate(() => eval(`idOperacionPlanilla('pago', '["planilla-QA",1,"2026-12-08","SED-QA","REF-QA"]')`))).toBe(original);
    expect(await nuevaPestana.evaluate(() => eval(`idOperacionPlanilla('reversion', '["pago-QA","2026-12-08","motivo QA","REC-QA"]')`))).toBe(originalReversion);
    await nuevaContexto.close();
    const ambitos = await page.evaluate(() => eval(`Promise.all([
      derivarIdOperacionPlanilla('https://qa-a.invalid', 'usuario-a', 'pago', 'misma solicitud'),
      derivarIdOperacionPlanilla('https://qa-a.invalid', 'usuario-b', 'pago', 'misma solicitud'),
      derivarIdOperacionPlanilla('https://qa-b.invalid', 'usuario-a', 'pago', 'misma solicitud'),
    ])`)).then(([usuario, otroUsuario, otroBackend]) => ({ usuario, otroUsuario, otroBackend }));
    expect(ambitos.usuario).not.toBe(ambitos.otroUsuario);
    expect(ambitos.usuario).not.toBe(ambitos.otroBackend);
  });

  // Pantalla de planillas simplificada: se retiraron los formularios de vigencias/borradores/reversiones.
  test.skip('Emisión, pago y reversión desde la interfaz persisten tras recargar @personal-planillas', async () => {
    test.setTimeout(120000);
    page.setDefaultTimeout(10000);
    console.log('Ronda 5B UI: abriendo Personal y Planillas');
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await page.locator('button[data-f="perTab"][data-i="p"]').click();
    await expect(page.locator('#pp_persona')).toBeVisible();
    console.log('Ronda 5B UI: formulario de planillas visible');
    await page.locator('#pp_persona').selectOption('ZZ-PER-REPORTES');
    await page.locator('button[data-f="planillaTarifa"]').click();
    await expect(page.locator('#toast')).toContainText('Ingresa tarifa por hora');
    await page.locator('#pp_modalidad').selectOption('SUELDO_FIJO');
    await page.locator('#pp_fijo').fill('100');
    await page.locator('button[data-f="planillaTarifa"]').click();
    await expect(page.locator('#toast')).toContainText('Vigencia tarifaria registrada');
    await page.locator('#pp_prorratear').check();
    await page.locator('#pp_asignaciones input[type="checkbox"][data-sede="SED-LOCAL-LEGADO"]').check();
    await page.locator('#pp_asignaciones input[data-porcentaje="SED-LOCAL-LEGADO"]').fill('100');
    await page.locator('button[data-f="planillaCrear"]').click();
    await expect(page.locator('#toast')).toContainText('Borrador guardado en Supabase');
    await expect(page.locator('#per_pay_data')).toContainText('Borrador · sin devengo');
    console.log('Ronda 5B UI: borrador creado');
    const idPlanilla = await page.locator('button[data-f="planillaCalcular"]').getAttribute('data-i');
    expect(idPlanilla).toBeTruthy();
    await page.locator('button[data-f="planillaCalcular"]').click();
    await expect(page.locator('#per_pay_data')).toContainText('Vista previa calculada');
    await page.locator('button[data-f="planillaEmitir"]').last().click();
    await expect(page.locator('#toast')).toContainText('Planilla emitida y congelada');
    console.log('Ronda 5B UI: planilla emitida');

    const fechaParts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
    const fecha = `${fechaParts.year}-${fechaParts.month}-${fechaParts.day}`;
    await page.locator('#pp_pago_monto').fill('1.00');
    await page.locator('#pp_pago_fecha').fill(fecha);
    await page.locator('#pp_pago_sede').selectOption('SED-LOCAL-LEGADO');
    await page.locator('#pp_pago_ref').fill('QA-UI-PLANILLA');
    await page.locator('#pp_pago_planilla').selectOption(idPlanilla!);
    const solicitudesPago: Array<{ p_operacion_id: string }> = [];
    let perderPrimeraRespuesta = true;
    await page.route('**/rest/v1/rpc/erp_pagar_planilla', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      solicitudesPago.push(route.request().postDataJSON() as { p_operacion_id: string });
      const respuesta = await route.fetch();
      if (perderPrimeraRespuesta) {
        perderPrimeraRespuesta = false;
        await route.abort('failed');
      } else {
        await route.fulfill({ response: respuesta });
      }
    });
    console.log('Ronda 5B UI: enviando pago cuyo primer resultado se perderá');
    await page.locator('#per_pay_data button[data-f="planillaPagar"]').click({ timeout: 10000 });
    await expect(page.locator('#toast')).toContainText('Failed to fetch');
    console.log('Ronda 5B UI: confirmada la pérdida de respuesta del primer pago');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 30000 });
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await page.locator('button[data-f="perTab"][data-i="p"]').click();
    await page.locator('button[data-f="planillaCargar"]').click();
    await expect(page.locator('#pp_pago_planilla')).toBeVisible();
    await page.locator('#pp_pago_planilla').selectOption(idPlanilla!);
    await page.locator('#pp_pago_monto').fill('1.00');
    await page.locator('#pp_pago_fecha').fill(fecha);
    await page.locator('#pp_pago_sede').selectOption('SED-LOCAL-LEGADO');
    await page.locator('#pp_pago_ref').fill('QA-UI-PLANILLA');
    await page.locator('#per_pay_data button[data-f="planillaPagar"]').click({ timeout: 10000 });
    await expect(page.locator('#toast')).toContainText('Pago registrado junto con su egreso de Caja');
    console.log('Ronda 5B UI: reintento idempotente confirmado');
    expect(solicitudesPago).toHaveLength(2);
    expect(solicitudesPago[0].p_operacion_id).toBe(solicitudesPago[1].p_operacion_id);
    await expect(page.locator('#per_pay_data')).toContainText('Parcialmente pagada');
    await expect(page.locator('#per_pay_data tr').filter({ hasText: 'QA-UI-PLANILLA' })).toHaveCount(1);
    await page.locator('#pp_reversion_fecha').fill(fecha);
    await page.locator('#pp_reversion_motivo').fill('Devolución UI QA');
    await page.locator('#pp_reversion_ref').fill('REC-UI-PLANILLA');
    await page.locator('#per_pay_data tr').filter({ hasText: 'QA-UI-PLANILLA' })
      .locator('button[data-f="planillaRevertir"]').click();
    await expect(page.locator('#toast')).toContainText('Recuperación registrada en Caja con su evidencia');
    await expect(page.locator('#per_pay_data')).toContainText('Recuperación');
    await expect(page.locator('#per_pay_data')).toContainText('Emitida');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 30000 });
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await page.locator('button[data-f="perTab"][data-i="p"]').click();
    await page.locator('button[data-f="planillaCargar"]').click();
    await expect(page.locator('#per_pay_data')).toContainText('Emitida');
    await expect(page.locator('#per_pay_data')).toContainText('Recuperación');
  });

  test('Crear, editar y recuperar contrato del personal desde Supabase QA', async () => {
    type ContratoEsperadoQA = {
      tipo: string;
      inicio: string;
      fin: string;
      precio: number;
      sueldo: number;
      jornada: string;
    };
    type DatosAsignacionPersonalQA = {
      personalId: string;
      sedeId: string;
      horarioId: string;
      horarioTemporalId: string;
      diaSemana: number;
      grupo: string;
      fecha: string;
      tarifa: number;
      horasHorario: number;
      sedeLinkId: string;
      horarioLinkId: string;
      asistenciaId: string;
    };
    type HerramientasContratoQA = {
      prepararPersonalContratoQA: (dni: string) => Promise<{ dni: string; preparado: boolean }>;
      verificarPersonalContratoQA: (
        dni: string,
        esperado: ContratoEsperadoQA
      ) => Promise<{ id: string; database: Record<string, unknown>; restored: Record<string, unknown> }>;
      asignarHorarioPersonalQA: (dni: string) => Promise<DatosAsignacionPersonalQA>;
      verificarAsistenciaPersonalQA: (
        datos: DatosAsignacionPersonalQA,
        asistio: boolean,
        recargar?: boolean
      ) => Promise<{ database: Record<string, unknown>; restored: Record<string, unknown> }>;
      cleanupPersonalContratoQA: (
        dni: string,
        extras?: DatosAsignacionPersonalQA | null
      ) => Promise<{ removed: boolean }>;
    };

    test.setTimeout(120000);
    const dni = String(randomInt(10000000, 99999999));
    const fechaInicio = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
    }).format(new Date());
    await page.evaluate(async (d) => {
      const api = (window as unknown as {
        __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
      }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No están disponibles las herramientas QA de contratos.');
      return api.prepararPersonalContratoQA(d);
    }, dni);

    let asignacion: DatosAsignacionPersonalQA | null = null;
    try {
      await page.getByText('Personal y Planillas', { exact: true }).first().click();
      await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
      await page.locator('button[data-f="perTab"][data-i="d"]').click();
      await expect(page.locator('#p_d')).toBeVisible();

      await page.locator('#p_d').fill(dni);
      await page.locator('#p_n').fill('QA Contrato Temporal');
      await page.locator('#p_r').selectOption('ENT');
      await page.locator('#p_tc').selectOption('Planilla');
      await page.locator('#p_fi').fill(fechaInicio);
      await page.locator('#p_ff').fill('2030-12-31');
      await page.locator('#p_sf').fill('250.00');
      await page.locator('#p_p').fill('32.50');
      await page.locator('#p_j').selectOption('Tiempo parcial');
      await page.getByRole('button', { name: 'Guardar', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Personal guardado');

      const inicial: ContratoEsperadoQA = {
        tipo: 'Planilla',
        inicio: fechaInicio,
        fin: '2030-12-31',
        precio: 32.5,
        sueldo: 250,
        jornada: 'Tiempo parcial',
      };
      const creado = await page.evaluate(async ({ d, esperado }) => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de contrato QA.');
        return api.verificarPersonalContratoQA(d, esperado);
      }, { d: dni, esperado: inicial });
      expect(creado.database.tipo_contrato).toBe('Planilla');
      expect(Number(creado.database.precio_hora)).toBe(32.5);
      expect(Number(creado.database.sueldo_fijo)).toBe(250);
      const personalId = String(creado.database.id);
      expect(personalId).toMatch(/^PER-ENT-/);

      await page.locator('#p_ff').fill('2031-12-31');
      await page.locator('#p_p').fill('34.75');
      await page.locator('#p_sf').fill('275.50');
      await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Personal actualizado');

      const actualizado: ContratoEsperadoQA = {
        ...inicial,
        fin: '2031-12-31',
        precio: 34.75,
        sueldo: 275.5,
      };
      const recuperado = await page.evaluate(async ({ d, esperado }) => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del contrato actualizado.');
        return api.verificarPersonalContratoQA(d, esperado);
      }, { d: dni, esperado: actualizado });
      expect(recuperado.database.fecha_fin).toBe('2031-12-31');
      expect(Number(recuperado.database.precio_hora)).toBe(34.75);
      expect(Number(recuperado.database.sueldo_fijo)).toBe(275.5);

      await page.locator('button[data-f="perTab"][data-i="c"]').click();
      const filaContrato = page.locator('table').last().locator('tr')
        .filter({ hasText: personalId });
      await expect(filaContrato).toHaveCount(1);
      await expect(filaContrato).toContainText('2031-12-31');
      await expect(filaContrato).toContainText('34.75');
      await expect(filaContrato).toContainText('275.50');

      await page.locator('button[data-f="perTab"][data-i="p"]').click();
      const filaPago = page.locator('table').last().locator('tr')
        .filter({ hasText: personalId });
      await expect(filaPago).toHaveCount(1);
      await expect(filaPago).toContainText('34.75');
      await expect(filaPago).toContainText('275.50');

      asignacion = await page.evaluate(async (d) => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la asignación QA de horario.');
        return api.asignarHorarioPersonalQA(d);
      }, dni);

      await page.getByText('Toma de Asistencias', { exact: true }).first().click();
      await page.locator('select[data-ch="setA"][data-i="s"]').selectOption(asignacion.sedeId);
      await page.locator('select[data-ch="setA"][data-i="g"]').selectOption(asignacion.grupo);
      await page.locator('select[data-ch="setA"][data-i="h"]').selectOption(asignacion.horarioId);
      await page.locator('select[data-ch="setA"][data-i="t"]').selectOption('P');
      const marcarAsistencia = page.locator(
        `button[data-f="mkA"][data-i="P"][data-j="${asignacion.personalId}"][data-k="1"]`,
      );
      await expect(marcarAsistencia).toBeVisible();
      await marcarAsistencia.click();

      const asistenciaPersonal = await page.evaluate(async (d) => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de asistencia del personal.');
        return api.verificarAsistenciaPersonalQA(d, true, true);
      }, asignacion);
      expect(asistenciaPersonal.database.tipo).toBe('P');
      expect(asistenciaPersonal.database.asistio).toBe(true);

      await page.getByText('Personal y Planillas', { exact: true }).first().click();
      await page.locator('button[data-f="perTab"][data-i="p"]').click();
      const filaPagoAsistencia = page.locator('table').last().locator('tr')
        .filter({ hasText: personalId });
      await expect(filaPagoAsistencia).toHaveCount(1);
      const celdasPago = await filaPagoAsistencia.locator('td').allTextContents();
      const numero = (valor: string) => Number(valor.replace(/[^\d.-]/g, ''));
      const tarifa = numero(celdasPago[3] || '');
      const horas = numero(celdasPago[4] || '');
      const pago = numero(celdasPago[5] || '');
      const sueldo = numero(celdasPago[6] || '');
      expect(tarifa).toBeCloseTo(34.75, 2);
      expect(horas).toBeGreaterThan(0);
      expect(pago).toBeCloseTo(horas * tarifa, 2);
      expect(sueldo).toBeCloseTo(275.5, 2);
    } finally {
      const limpieza = await page.evaluate(async ({ d, extras }) => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: HerramientasContratoQA;
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza del contrato QA.');
        return api.cleanupPersonalContratoQA(d, extras);
      }, { d: dni, extras: asignacion });
      expect(limpieza.removed).toBe(true);
    }
  });

  test('Rechazar contrato con fecha de fin anterior al inicio sin guardar cambios', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
    await page.locator('button[data-f="perTab"][data-i="c"]').click();
    await expect(page.getByRole('heading', { name: 'Contratos del personal', exact: true })).toBeVisible();

    const filas = page.locator('table tr');
    expect(await filas.count()).toBeGreaterThan(1);
    await filas.nth(1).getByRole('button', { name: 'Modificar', exact: true }).click();

    await expect(page.locator('#p_fi')).toBeVisible();
    await expect(page.locator('#p_ff')).toBeVisible();
    // La fila elegida puede ser un registro histórico incompleto; fijamos un tipo
    // válido para que esta prueba aísle exclusivamente la validación del rango de fechas.
    await page.locator('#p_tc').selectOption('Planilla');
    await page.locator('#p_fi').fill('2026-11-24');
    await page.locator('#p_ff').fill('2026-11-23');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();

    await expect(page.locator('#toast')).toContainText('La fecha de fin no puede ser anterior al inicio');
    await expect(page.locator('#p_fi')).toHaveValue('2026-11-24');
    await expect(page.locator('#p_ff')).toHaveValue('2026-11-23');
    await expect(page.getByRole('heading', { name: /Modificar PER-/ })).toBeVisible();

    // Cancelar descarta los valores inválidos; no se persiste ningún cambio.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
  });


  test('Rechazar tarifa o sueldo fijo inválido en contrato del personal', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
    await page.locator('button[data-f="perTab"][data-i="d"]').click();

    const fila = page.locator('table tr').nth(1);
    await expect(fila).toBeVisible();
    await fila.getByRole('button', { name: 'Modificar', exact: true }).click();
    await expect(page.locator('#p_p')).toBeVisible();
    await expect(page.locator('#p_sf')).toBeVisible();

    await page.locator('#p_p').fill('-1');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Tarifa o sueldo fijo inválido');
    await expect(page.locator('#p_p')).toHaveValue('-1');

    for (const importe of ['100000', '1.234']) {
      await page.locator('#p_p').fill(importe);
      await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Tarifa o sueldo fijo inválido');
      await expect(page.locator('#p_p')).toHaveValue(importe);
    }

    // Cancelar descarta los valores inválidos; no se actualiza el contrato existente.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
  });

  test('Consultar pagos y verificar importes sin modificar registros', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await page.locator('button[data-f="perTab"][data-i="p"]').click();
    await expect(page.getByRole('heading', { name: 'Vigencias y planillas mensuales', exact: true })).toBeVisible();

    const tabla = page.locator('table').last();
    await expect(tabla.getByText('Pago semana (horas)', { exact: true })).toBeVisible();
    await expect(tabla.getByText('Sueldo fijo (mensual)', { exact: true })).toBeVisible();
    const filas = tabla.locator('tr');
    expect(await filas.count()).toBeGreaterThan(1);

    const datosPago = await filas.evaluateAll((rows) =>
      rows.slice(1).map((row) =>
        Array.from(row.querySelectorAll('td')).slice(3, 6).map((cell) => cell.textContent?.trim() || '')
      )
    );
    expect(datosPago.length).toBeGreaterThan(0);
    const numero = (valor: string) => Number(valor.replace(/[^\d.-]/g, ''));
    for (const [tarifaTexto, horasTexto, pagoTexto] of datosPago) {
      const tarifa = numero(tarifaTexto);
      const horas = numero(horasTexto);
      const pago = numero(pagoTexto);
      expect(Number.isFinite(tarifa)).toBeTruthy();
      expect(Number.isFinite(horas)).toBeTruthy();
      expect(Number.isFinite(pago)).toBeTruthy();
      expect(Math.abs(pago - Math.round(tarifa * horas * 100) / 100)).toBeLessThanOrEqual(0.011);
    }
    await expect(page.getByText(/Total pago por horas de la semana:/)).toBeVisible();
    await expect(page.getByText(/Sueldos fijos mensuales:/)).toBeVisible();
  });


  test('Rechazar contrato de alquiler con fechas inválidas y enlace inseguro', async () => {
    await page.getByText('Sedes y Alquileres', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Sedes y Alquileres', exact: true })).toBeVisible();
    await page.locator('button[data-f="sedTab"][data-i="c"]').click();
    await expect(page.getByRole('heading', { name: 'Nuevo contrato de alquiler', exact: true })).toBeVisible();

    await expect(page.locator('#c_s')).toBeVisible();
    expect(await page.locator('#c_s option').count()).toBeGreaterThan(0);
    const fechas = await page.evaluate(() => {
      const iso = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
      };
      const inicio = new Date();
      inicio.setDate(inicio.getDate() + 1);
      const fin = new Date(inicio);
      fin.setDate(fin.getDate() + 1);
      return { inicio: iso(inicio), fin: iso(fin) };
    });

    await page.locator('#c_i').fill('');
    await page.locator('#c_f').fill('');
    await page.locator('#c_m').fill('100');
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Las fechas de inicio y fin son obligatorias');

    await page.locator('#c_i').fill(fechas.inicio);
    await page.locator('#c_f').fill(fechas.fin);
    await page.locator('#c_m').fill('0');
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Monto mensual inválido');

    for (const importe of ['100000', '100.001']) {
      await page.locator('#c_m').fill(importe);
      await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Monto mensual inválido');
      await expect(page.locator('#c_m')).toHaveValue(importe);
    }

    await page.locator('#c_m').fill('100');
    await page.locator('#c_i').fill(fechas.inicio);
    await page.locator('#c_f').fill(fechas.inicio);
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('La fecha de fin debe ser posterior al inicio');
    await expect(page.getByRole('heading', { name: 'Nuevo contrato de alquiler', exact: true })).toBeVisible();

    await page.locator('#c_i').fill(fechas.inicio);
    await page.locator('#c_f').fill(fechas.fin);
    await page.locator('#c_u').fill('javascript:alert(1)');
    await expect(page.locator('#c_i')).toHaveValue(fechas.inicio);
    await expect(page.locator('#c_f')).toHaveValue(fechas.fin);
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('El enlace debe empezar con http:// o https://');
    await expect(page.locator('#c_u')).toHaveValue('javascript:alert(1)');
  });


  test('Rechazar horarios incompletos o con horas inválidas sin guardar', async () => {
    await page.getByText('Horarios y Categorías', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();

    await page.locator('[data-f=horTab][data-i="n"]').click();
    await expect(page.locator('#h_s')).toBeVisible();
    await expect(page.locator('#h_d')).toBeVisible();
    expect(await page.locator('#h_s option').count()).toBeGreaterThan(0);
    expect(await page.locator('#h_d option').count()).toBeGreaterThan(0);
    expect(await page.locator('#h_c input[type="checkbox"]').count()).toBeGreaterThan(0);

    const guardar = page.getByRole('button', { name: 'Guardar horario', exact: true });
    await guardar.click();
    await expect(page.locator('#toast')).toContainText('Elige al menos una categoría');

    await page.locator('#h_c input[type="checkbox"]').first().check();
    await guardar.click();
    await expect(page.locator('#toast')).toContainText('Elige al menos un día');

    await page.locator('.h_dia').first().check();
    await page.locator('#h_i').fill('18:00');
    await page.locator('#h_f').fill('18:00');
    await guardar.click();
    await expect(page.locator('#toast')).toContainText('La hora de fin debe ser posterior');

    await page.locator('#h_i').fill('16:00');
    await page.locator('#h_f').fill('18:00');
    await guardar.click();
    await expect(page.locator('#toast')).toContainText('Asigna al menos un profesor');
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
  });


  test('Persistir, recuperar, revertir y volver a pagar asistencia de campo en Supabase QA', { tag: '@vinculos-caja' }, async ({ request }) => {
    type DatosAsistenciaQA = {
      alumnoId: string;
      alumnoDni: string;
      horarioId: string;
      sedeId: string;
      grupo: string;
      fecha: string;
      fee: number;
      feeOriginal: number;
      asistenciaId: string;
      cajaId: string;
    };
    type ResultadoAsistenciaQA = {
      asistencia: { asistio: boolean; pago_campo: boolean | null; pago_campo_movimiento_id: string | null };
      caja: Array<{ id: string; monto: number | string; origen: string }>;
      reversion: Array<{ id: string; monto: number | string; origen: string }>;
      currentCajaId: string | null;
      restored: { asistio: boolean; pagoCampo: boolean | undefined; caja: number; currentCajaId: string | null };
    };
    type HerramientaAsistenciaQA = {
      diagnosticarHorarioAsistenciaQA: (horarios?: Array<{
        id: string; sede: string; dep: string; cat: number; dia: string | number; est: string;
      }>) => { fecha: string; dia: number; horarioId: string | null; disponible: boolean };
      prepararAsistenciaQA: () => Promise<DatosAsistenciaQA>;
      verificarAsistenciaQA: (
        datos: DatosAsistenciaQA,
        asistio: boolean,
        pagoCampo: boolean | null,
        recargar?: boolean
      ) => Promise<ResultadoAsistenciaQA>;
      cleanupAsistenciaQA: (datos: DatosAsistenciaQA) => Promise<{ removed: boolean; feeRestored: number }>;
      obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string };
    };

    test.setTimeout(120000);
    const dialogo = page.getByRole('dialog');
    const cerrarComprobante = async () => {
      if (await dialogo.isVisible().catch(() => false)) {
        const cerrar = dialogo.getByRole('button', { name: 'Cerrar', exact: true });
        await expect(cerrar).toBeVisible();
        await cerrar.click();
        await expect(dialogo).toBeHidden();
      }
    };
    await cerrarComprobante();
    // Prueba negativa: un identificador que no sea inequívocamente QA debe
    // rechazarse antes de consultar o borrar cualquier registro.
    const rechazoLimpiezaReal = await page.evaluate(async () => {
      const api = (window as unknown as {
        __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA;
      }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está habilitada la limpieza QA.');
      try {
        await api.cleanupAsistenciaQA({
          alumnoId: 'REAL-STUDENT-NO-DELETE',
          alumnoDni: '12345678',
          horarioId: 'NO-TOCAR',
          sedeId: 'NO-TOCAR',
          grupo: 'NO-TOCAR|0',
          fecha: '2026-11-27',
          fee: 5,
          feeOriginal: 5,
          asistenciaId: '00000000-0000-4000-8000-000000000001',
          cajaId: '00000000-0000-4000-8000-000000000002',
        });
        return '';
      } catch (error) {
        return String(error);
      }
    });
    expect(rechazoLimpiezaReal).toContain('IDs temporales de asistencia o tarifa original inválidos');

    const disponibilidad = await page.evaluate(() => {
      const api = (window as unknown as {
        __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA;
      }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está habilitado el diagnóstico de asistencia QA.');
      return api.diagnosticarHorarioAsistenciaQA();
    });
    test.skip(
      !disponibilidad.disponible,
      `QA alojado sin horario activo para ${disponibilidad.fecha} (día ${disponibilidad.dia}, America/Lima); no se escribirá ningún fixture.`,
    );

    const datos = await page.evaluate(async () => {
      const api = (window as unknown as {
        __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA;
      }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está habilitada la prueba de asistencia en Supabase QA.');
      return api.prepararAsistenciaQA();
    });
    try {
      await page.getByText('Toma de Asistencias', { exact: true }).first().click();
      await expect(page.getByRole('heading', { name: 'Toma de Asistencias', exact: true })).toBeVisible();
      await page.locator('select[data-ch="setA"][data-i="s"]').selectOption(datos.sedeId);
      await page.locator('select[data-ch="setA"][data-i="g"]').selectOption(datos.grupo);
      await page.locator('select[data-ch="setA"][data-i="h"]').selectOption(datos.horarioId);
      await page.locator('select[data-ch="setA"][data-i="t"]').selectOption('A');

      const asistio = page.locator(
        'button[data-f="mkA"][data-i="A"][data-j="' + datos.alumnoId + '"][data-k="1"]'
      );
      const pago = page.locator('button[data-f="mkP"][data-i="' + datos.alumnoId + '"][data-j="1"]');
      const debe = page.locator('button[data-f="mkP"][data-i="' + datos.alumnoId + '"][data-j="0"]');
      const tarifaCampo = page.locator('input[data-ch="setFee"]');

      await expect(asistio).toBeVisible();
      await asistio.click();
      let verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de asistencia QA.');
        return api.verificarAsistenciaQA(d, true, null);
      }, datos);
      expect(verificado.asistencia.asistio).toBe(true);
      expect(verificado.asistencia.pago_campo).toBeNull();

      // Primero se prueba la tarifa cero: liquida la asistencia sin inventar un ingreso de Caja.
      if (datos.fee !== 0) {
        await tarifaCampo.fill('0');
        await tarifaCampo.press('Tab');
      }
      datos.fee = 0;
      await expect(pago).toHaveText('Sin costo');
      await pago.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del estado sin costo.');
        return api.verificarAsistenciaQA(d, true, true);
      }, datos);
      expect(verificado.caja).toHaveLength(0);
      expect(verificado.reversion).toHaveLength(0);
      expect(verificado.currentCajaId).toBeNull();

      await debe.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del estado pendiente.');
        return api.verificarAsistenciaQA(d, true, false);
      }, datos);
      expect(verificado.caja).toHaveLength(0);

      // Se configura una tarifa temporal positiva para probar ingreso, reversión y re-pago reales.
      await tarifaCampo.fill('5');
      await tarifaCampo.press('Tab');
      datos.fee = 5;
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de la tarifa temporal.');
        return api.verificarAsistenciaQA(d, true, false, true);
      }, datos);
      expect(verificado.caja).toHaveLength(0);

      await tarifaCampo.fill('-1');
      await tarifaCampo.press('Tab');
      await expect(page.locator('#toast')).toContainText('importe válido no negativo');
      await expect(tarifaCampo).toHaveValue('5');
      const contextoPagoActivo = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible el contexto de seguridad QA.');
        return api.obtenerContextoRpcQA();
      });
      const headersQA = {
        apikey: contextoPagoActivo.apikey,
        Authorization: 'Bearer ' + contextoPagoActivo.accessToken,
        Prefer: 'return=minimal',
      };

      // Dos sesiones ADM intentan cobrar simultáneamente la misma asistencia
      // en Supabase local. El RPC debe confirmar un único ingreso enlazado.
      if (contextoPagoActivo.url === 'http://127.0.0.1:54321') {
        const loginSegundo = await request.post(contextoPagoActivo.url + '/auth/v1/token?grant_type=password', {
          headers: { apikey: contextoPagoActivo.apikey },
          data: { email: segundoUsuario, password },
        });
        expect(loginSegundo.status()).toBe(200);
        const { access_token: tokenSegundo } = await loginSegundo.json();
        const cabecerasSegundo = {
          apikey: contextoPagoActivo.apikey,
          Authorization: 'Bearer ' + tokenSegundo,
          'Content-Type': 'application/json',
        };
        const cabecerasNoAdm = [
          { apikey: contextoPagoActivo.apikey },
          ...await Promise.all(['rec@integracion.invalid', 'ent@integracion.invalid'].map(async (email) => {
            const acceso = await request.post(contextoPagoActivo.url + '/auth/v1/token?grant_type=password', {
              headers: { apikey: contextoPagoActivo.apikey }, data: { email, password },
            });
            expect(acceso.status()).toBe(200);
            const { access_token } = await acceso.json();
            return { apikey: contextoPagoActivo.apikey, Authorization: 'Bearer ' + access_token };
          })),
        ];
        for (const headers of cabecerasNoAdm) {
          // En Asistencias un cliente sin lectura puede alcanzar primero el
          // trigger invoker y obtener 23514; no lo contamos como RLS. Caja
          // tiene cobertura equivalente en qa/supabase-local/caja.spec.ts.
          for (const tabla of ['horarios', 'caja_movimientos']) {
            const lectura = await request.get(contextoPagoActivo.url + '/rest/v1/' + tabla + '?select=id&limit=1', { headers });
            if (lectura.ok()) expect(await lectura.json()).toEqual([]);
            else expect([401, 403]).toContain(lectura.status());
            const filaIntento = tabla === 'horarios'
                ? { id: 'QA-ATT-RLS-' + randomUUID(), sede_id: datos.sedeId, deporte_id: datos.grupo.split('|')[0], categoria: Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date())) - 17, hora_inicio: '23:00', hora_fin: '23:30', dia_semana: String((new Date(datos.fecha + 'T12:00:00-05:00').getDay() % 7) + 1), estado: 'Activo' }
                : { id: randomUUID(), fecha: datos.fecha, sede_id: datos.sedeId, tipo: 'I', concepto: 'Otros', detalle: datos.alumnoId, monto: 1, origen: 'manual' };
            const escritura = await request.post(contextoPagoActivo.url + '/rest/v1/' + tabla, {
              headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
              data: filaIntento,
            });
            expect([401, 403]).toContain(escritura.status());
            const persistencia = await request.get(contextoPagoActivo.url + '/rest/v1/' + tabla + '?id=eq.' + encodeURIComponent(filaIntento.id) + '&select=id', { headers: headersQA });
            expect(persistencia.status()).toBe(200);
            expect(await persistencia.json()).toEqual([]);
          }
        }
        const rutaAsistencia = contextoPagoActivo.url + '/rest/v1/asistencias?id=eq.' + encodeURIComponent(datos.asistenciaId) + '&select=*';
        const lecturaAsistencia = await request.get(rutaAsistencia, { headers: headersQA });
        expect(lecturaAsistencia.status()).toBe(200);
        const [asistenciaActual] = await lecturaAsistencia.json();
        expect(asistenciaActual.pago_campo).toBe(false);
        const idsCobro = [datos.cajaId, randomUUID()];
        const rollbackId = randomUUID();
        const loteRollback = await request.post(contextoPagoActivo.url + '/rest/v1/rpc/erp_persistir_lote', {
          headers: headersQA,
          data: { p_payload: [
            { name: 'asistencias', insert: [], update: [{ ...asistenciaActual, pago_campo: true, pago_campo_movimiento_id: rollbackId }], delete: [] },
            { name: 'caja_movimientos', insert: [{
              id: rollbackId, fecha: datos.fecha, sede_id: datos.sedeId, tipo: 'I', concepto: 'Pago de campo',
              detalle: datos.alumnoId, monto: datos.fee,
              origen: `campo|${datos.fecha}|${datos.alumnoId}|${datos.horarioId}|${rollbackId}`,
              registrado_en: new Date().toISOString(),
            }], update: [], delete: [] },
            { name: 'horario_profesores', insert: [{ id: randomUUID(), horario_id: datos.horarioId, personal_id: 'QA-INEXISTENTE' }], update: [], delete: [] },
          ] },
        });
        expect([400, 409]).toContain(loteRollback.status());
        expect(await request.get(contextoPagoActivo.url + '/rest/v1/caja_movimientos?id=eq.' + rollbackId, { headers: headersQA }).then((r) => r.json())).toEqual([]);
        const despuesRollback = await request.get(rutaAsistencia, { headers: headersQA }).then((r) => r.json());
        expect(despuesRollback[0].pago_campo).toBe(false);
        const intentosCobro = await Promise.all(idsCobro.map((id, indice) => request.post(
          contextoPagoActivo.url + '/rest/v1/rpc/erp_persistir_lote',
          {
            headers: indice === 0 ? headersQA : cabecerasSegundo,
            data: { p_payload: [
              { name: 'asistencias', insert: [], update: [{ ...asistenciaActual, pago_campo: true, pago_campo_movimiento_id: id }], delete: [] },
              { name: 'caja_movimientos', insert: [{
                id, fecha: datos.fecha, sede_id: datos.sedeId, tipo: 'I', concepto: 'Pago de campo',
                detalle: datos.alumnoId, monto: datos.fee,
                origen: `campo|${datos.fecha}|${datos.alumnoId}|${datos.horarioId}|${id}`,
                registrado_en: new Date().toISOString(),
              }], update: [], delete: [] },
            ] },
          },
        )));
        expect(intentosCobro.map((r) => r.status()).sort()).toEqual([204, 400]);
        const ganador = idsCobro[intentosCobro[0].ok() ? 0 : 1];
        datos.cajaId = ganador;
        verificado = await page.evaluate(async (d) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está disponible la verificación de cobro concurrente.');
          return api.verificarAsistenciaQA(d, true, true, true);
        }, datos);
        expect(verificado.caja).toHaveLength(1);
        expect(verificado.currentCajaId).toBe(ganador);
      }

      await pago.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del pago QA.');
        return api.verificarAsistenciaQA(d, true, true);
      }, datos);
      expect(verificado.caja).toHaveLength(1);
      expect(verificado.reversion).toHaveLength(0);
      expect(verificado.currentCajaId).toBe(datos.cajaId);
      expect(Number(verificado.caja[0].monto)).toBe(5);
      // Prueba negativa a nivel de PostgREST: una asistencia QA con un ingreso
      // activo no puede borrarse directamente ni siquiera con sesión ADM.
      // El rechazo debe preservar la asistencia y su vínculo al movimiento.
      await cerrarComprobante();
      const rutaAsistenciaQA = contextoPagoActivo.url + '/rest/v1/asistencias?id=eq.' +
        encodeURIComponent(datos.asistenciaId);
      const borradoPagoActivo = await page.request.delete(rutaAsistenciaQA, {
        timeout: 15000,
        headers: headersQA,
      });
      // PostgREST expone SQLSTATE 23514 (check_violation) como HTTP 400, no 409.
      expect(borradoPagoActivo.status()).toBe(400);
      expect(await borradoPagoActivo.text()).toMatch(/23514|revertido|revertir|pago de campo/i);
      const asistenciaProtegida = await page.request.get(
        rutaAsistenciaQA + '&select=id,pago_campo,pago_campo_movimiento_id',
        { timeout: 15000, headers: headersQA },
      );
      expect(asistenciaProtegida.ok()).toBeTruthy();
      const asistenciaProtegidaRows = await asistenciaProtegida.json();
      expect(asistenciaProtegidaRows).toHaveLength(1);
      expect(asistenciaProtegidaRows[0].pago_campo).toBe(true);
      expect(asistenciaProtegidaRows[0].pago_campo_movimiento_id).toBe(datos.cajaId);

      if (contextoPagoActivo.url === 'http://127.0.0.1:54321') {
        const caja = contextoPagoActivo.url + '/rest/v1/caja_movimientos';
        // Reproduce intentos de pago/reverso fuera del flujo de UI mientras el
        // movimiento original sigue activo. La asistencia y Caja deben seguir
        // enlazadas al único ingreso confirmado.
        const ingresoDuplicadoId = randomUUID();
        const ingresoDuplicado = await page.request.post(caja, {
          headers: headersQA,
          data: {
            id: ingresoDuplicadoId, fecha: datos.fecha, sede_id: datos.sedeId, tipo: 'I',
            concepto: 'Pago de campo', detalle: datos.alumnoId, monto: datos.fee,
            origen: `campo|${datos.fecha}|${datos.alumnoId}|${datos.horarioId}|${ingresoDuplicadoId}`,
          },
        });
        expect(ingresoDuplicado.status(), await ingresoDuplicado.text()).toBe(400);
        expect(await page.request.get(caja + '?id=eq.' + ingresoDuplicadoId, { headers: headersQA }).then((r) => r.json())).toEqual([]);

        const reversionParcialId = randomUUID();
        const reversionParcial = await page.request.post(caja, {
          headers: headersQA,
          data: {
            id: reversionParcialId, fecha: datos.fecha, sede_id: datos.sedeId, tipo: 'E',
            concepto: 'Reversión de pago de campo', detalle: datos.alumnoId, monto: 1,
            origen: 'reversion-campo:' + datos.cajaId,
          },
        });
        expect(reversionParcial.status(), await reversionParcial.text()).toBe(400);
        expect(await page.request.get(caja + '?id=eq.' + reversionParcialId, { headers: headersQA }).then((r) => r.json())).toEqual([]);

        for (const [sede, origen, mensaje] of [
          [datos.sedeId, null, 'debe identificar el ingreso original'],
          [datos.sedeId === 'SED-LOCAL-B' ? 'SED-LOCAL-A' : 'SED-LOCAL-B', 'reversion-campo:' + datos.cajaId, 'mismo alumno y sede'],
        ] as const) {
          const id = randomUUID();
          const rechazo = await page.request.post(caja, {
            headers: headersQA,
            data: {
              id, fecha: datos.fecha, sede_id: sede, tipo: 'E', concepto: 'Reversión de pago de campo',
              detalle: datos.alumnoId, monto: datos.fee, origen,
            },
          });
          expect(rechazo.status(), await rechazo.text()).toBe(400);
          expect(await rechazo.json()).toMatchObject({ code: '23514', message: expect.stringContaining(mensaje) });
          const lectura = await page.request.get(caja + '?id=eq.' + id, { headers: headersQA });
          expect(lectura.status()).toBe(200);
          expect(await lectura.json()).toEqual([]);
        }
      }

      await debe.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de reversión QA.');
        return api.verificarAsistenciaQA(d, true, false);
      }, datos);
      expect(verificado.caja).toHaveLength(1);
      expect(verificado.reversion).toHaveLength(1);
      expect(verificado.reversion[0].origen).toBe('reversion-campo:' + datos.cajaId);
      expect(Number(verificado.reversion[0].monto)).toBe(5);
      expect(verificado.currentCajaId).toBeNull();

      // Un nuevo pago crea otro ingreso y conserva el primero junto con su reversión.
      await pago.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del re-pago QA.');
        return api.verificarAsistenciaQA(d, true, true);
      }, datos);
      expect(verificado.caja).toHaveLength(2);
      expect(verificado.reversion).toHaveLength(1);
      expect(verificado.currentCajaId).not.toBe(datos.cajaId);
      expect(verificado.restored.caja).toBe(3);
      await cerrarComprobante();

      await debe.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de la segunda reversión QA.');
        return api.verificarAsistenciaQA(d, true, false);
      }, datos);
      expect(verificado.caja).toHaveLength(2);
      expect(verificado.reversion).toHaveLength(2);
      expect(verificado.restored.caja).toBe(4);

      await page.locator(
        'button[data-f="mkA"][data-i="A"][data-j="' + datos.alumnoId + '"][data-k="0"]'
      ).click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del cambio de asistencia QA.');
        return api.verificarAsistenciaQA(d, false, false);
      }, datos);
      expect(verificado.asistencia.asistio).toBe(false);

      await asistio.click();
      verificado = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación final de asistencia QA.');
        return api.verificarAsistenciaQA(d, true, false, true);
      }, datos);
      expect(verificado.asistencia.asistio).toBe(true);
      expect(verificado.asistencia.pago_campo).toBe(false);
    } finally {
      const limpieza = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAsistenciaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza de asistencia QA.');
        return api.cleanupAsistenciaQA(d);
      }, datos);
      expect(limpieza.removed).toBe(true);
      expect(limpieza.feeRestored).toBe(datos.feeOriginal);
    }
  });

  test('Consultar filtros de asistencia sin marcar ni registrar pagos', async () => {
    await page.getByText('Toma de Asistencias', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Toma de Asistencias', exact: true })).toBeVisible();

    const sede = page.locator('select[data-ch="setA"][data-i="s"]');
    await expect(sede).toBeVisible();
    expect(await sede.locator('option').count()).toBeGreaterThan(1);
    await sede.selectOption({ index: 1 });

    const grupo = page.locator('select[data-ch="setA"][data-i="g"]');
    await expect(grupo).toBeVisible();
    expect(await grupo.locator('option').count()).toBeGreaterThan(1);
    await grupo.selectOption({ index: 1 });

    const hora = page.locator('select[data-ch="setA"][data-i="h"]');
    await expect(hora).toBeVisible();
    expect(await hora.locator('option').count()).toBeGreaterThan(1);
    await hora.selectOption({ index: 1 });

    const tipo = page.locator('select[data-ch="setA"][data-i="t"]');
    await expect(tipo).toBeVisible();
    await tipo.selectOption('A');

    await expect(page.getByText('Completa los 4 filtros para ver la lista.', { exact: true })).toHaveCount(0);
    await expect(page.locator('table')).toBeVisible();

    // Cambiar la sede debe limpiar los filtros dependientes y evitar una lista desactualizada.
    if (await sede.locator('option').count() > 2) {
      await sede.selectOption({ index: 2 });
      await expect(grupo).toHaveValue('');
      await expect(hora).toHaveValue('');
      await expect(page.getByText('Completa los 4 filtros para ver la lista.', { exact: true })).toBeVisible();
    }

    // Esta consulta solo cambia filtros; no pulsa Asistió, Faltó, Pagó ni Debe.
  });


  test('Rechazar venta de indumentaria sin alumno seleccionado', async () => {
    await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();

    await expect(page.locator('#k_a')).toHaveValue('');
    await page.getByRole('button', { name: 'Registrar venta', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Elige un alumno');
    await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();
  });


  test('Rechazar venta con precio o costo fuera de rango sin registrar', async () => {
    await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();

    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    const codigoAlumno = (await page.locator('#dt table tr').nth(1).locator('td').first().innerText()).trim();

    await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
    await page.locator('#k_q').fill(codigoAlumno);
    const resultado = page.locator('#k_res button').first();
    await expect(resultado).toBeVisible();
    await resultado.click();
    await expect(page.locator('#k_a')).toHaveValue(codigoAlumno);

    await page.locator('#k_pr').fill('100000');
    await page.getByRole('button', { name: 'Registrar venta', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Precio o costo inválido');
    await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();
    // La validación termina antes de insertar la venta o su ingreso automático en caja.
  });

  test('No mostrar éxito ni conservar una venta cuando Supabase rechaza su persistencia', { tag: '@vinculos-caja' }, async () => {
    const id = 'QA-KIT-' + randomInt(1_000_000_000_000, 9_999_999_999_999);
    type HerramientaKit = {
      prepararIdKit: (id: string) => Promise<string>;
      verificarAusenciaKit: (id: string) => Promise<{ kits: number; caja: number }>;
      cleanupKit: (id: string) => Promise<{ removed: boolean }>;
    };
    try {
      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      const codigoAlumno = (await page.locator('#dt table tr').nth(1).locator('td').first().innerText()).trim();

      await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
      await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();
      const preparado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitada la preparación de ventas QA.');
        return api.prepararIdKit(idPrueba);
      }, id);
      expect(preparado).toBe(id);

      await page.locator('#k_q').fill(codigoAlumno);
      const resultado = page.locator('#k_res button').first();
      await expect(resultado).toBeVisible();
      await resultado.click();
      await page.locator('#k_pr').fill('75');
      await page.locator('#k_c').fill('35');

      const rpcPath = '**/rest/v1/rpc/erp_persistir_lote';
      let intentos = 0;
      const bloquear = async (route: import('@playwright/test').Route) => {
        intentos++;
        if (new URL(route.request().url()).origin === 'http://127.0.0.1:54321') {
          type Cambio = { name: string; insert?: Array<{ id: string; tipo?: string }> };
          const payload = route.request().postDataJSON() as { p_payload: Cambio[] };
          const venta = payload.p_payload.findIndex(c => c.name === 'kits_ventas');
          const caja = payload.p_payload.findIndex(c => c.name === 'caja_movimientos');
          expect(venta).toBeGreaterThanOrEqual(0);
          expect(caja).toBeGreaterThan(venta);
          expect(payload.p_payload[venta].insert?.[0].id).toBe(id);
          const asiento = payload.p_payload[caja].insert?.[0];
          expect(asiento?.tipo).toBe('I');
          asiento!.tipo = 'E';
          const response = await route.fetch({ postData: payload });
          expect(response.status(), await response.text()).toBe(400);
          expect(await response.json()).toMatchObject({
            code: '23514', message: expect.stringContaining('solo puede registrarse como ingreso'),
          });
          await route.fulfill({ response });
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'QA500', message: 'Fallo inducido de persistencia QA' }),
        });
      };
      await page.route(rpcPath, bloquear);
      try {
        await page.getByRole('button', { name: 'Registrar venta', exact: true }).click();
        await expect(page.locator('#toast')).toContainText('No se pudo guardar');
        expect(intentos).toBe(1);
        await expect(page.locator('#toast')).not.toContainText('Venta registrada');

        const estado = await page.evaluate(async (idPrueba) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está habilitada la verificación autenticada de ventas QA.');
          return api.verificarAusenciaKit(idPrueba);
        }, id);
        expect(estado).toEqual({ kits: 0, caja: 0 });
      } finally {
        await page.unroute(rpcPath, bloquear);
      }
    } finally {
      const limpieza = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de la venta QA.');
        return api.cleanupKit(idPrueba);
      }, id);
      expect(limpieza.removed).toBeTruthy();
    }
  });

  test('Personal excluye asistencias futuras de las horas semanales @personal-planillas', async () => {
    type DiagnosticoPersonalQA = {
      probarHorasFuturasQA: () => { hoy: string; fecha: string; diferencia: number };
    };
    const resultado = await page.evaluate(() => {
      const api = (window as unknown as { __ERP_QA_PERSONAL__?: DiagnosticoPersonalQA }).__ERP_QA_PERSONAL__;
      if (!api) throw new Error('No está habilitada la prueba de horas semanales QA.');
      return api.probarHorasFuturasQA();
    });
    expect(resultado.fecha > resultado.hoy).toBeTruthy();
    expect(resultado.diferencia).toBeCloseTo(0, 2);
  });

  test('Dashboard gerencial excluye asistencias futuras de planilla', async () => {
    type DiagnosticoGerencialQA = {
      probarPlanillaFuturaQA: () => { hoy: string; fecha: string; diferencia: number };
    };
    const resultado = await page.evaluate(() => {
      const api = (window as unknown as { __ERP_QA_GERENCIAL__?: DiagnosticoGerencialQA }).__ERP_QA_GERENCIAL__;
      if (!api) throw new Error('No está habilitada la prueba gerencial QA.');
      return api.probarPlanillaFuturaQA();
    });
    expect(resultado.fecha > resultado.hoy).toBeTruthy();
    expect(resultado.diferencia).toBeCloseTo(0, 2);
  });

  test('Dashboard excluye asistencias futuras del cálculo de planilla', async () => {
    type DiagnosticoDashboardQA = {
      probarAsistenciaFuturaQA: () => { hoy: string; fecha: string; antes: number; despues: number; diferencia: number };
    };
    const resultado = await page.evaluate(() => {
      const api = (window as unknown as { __ERP_QA_DASHBOARD__?: DiagnosticoDashboardQA }).__ERP_QA_DASHBOARD__;
      if (!api) throw new Error('No está habilitada la prueba de cálculo del dashboard QA.');
      return api.probarAsistenciaFuturaQA();
    });
    expect(resultado.fecha > resultado.hoy).toBeTruthy();
    expect(resultado.diferencia).toBeCloseTo(0, 2);
  });

  test('Dashboard no duplica alquiler ni planilla dentro de otros egresos', async () => {
    type HerramientaDashboard = {
      probarDashboardSinDobleConteo: () => Promise<{ deltaOtrosEgresos: number; deltaUtilidad: number }>;
    };
    const resultado = await page.evaluate(async () => {
      const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaDashboard }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está disponible la prueba financiera QA.');
      return api.probarDashboardSinDobleConteo();
    });
    expect(resultado.deltaOtrosEgresos).toBe(50);
    expect(resultado.deltaUtilidad).toBe(-50);
  });


  test('Revertir todas las tablas cuando falla una escritura del lote ERP', { tag: '@matriculas' }, async () => {
    type HerramientaAtomica = {
      probarRollbackLote: () => Promise<{ rejected: boolean; rollback: boolean; residual: number }>;
    };
    const resultado = await page.evaluate(async () => {
      const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaAtomica }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está disponible la prueba de atomicidad QA.');
      return api.probarRollbackLote();
    });
    expect(resultado.rejected).toBeTruthy();
    expect(resultado.rollback).toBeTruthy();
    expect(resultado.residual).toBe(0);
  });


  test('Mantener la trazabilidad de Caja al crear, editar y anular una venta de indumentaria', { tag: '@vinculos-caja' }, async () => {
    const id = 'QA-KIT-' + randomInt(1_000_000_000_000, 9_999_999_999_999);
    type ResultadoKit = {
      database: {
        kits: Array<{ id: string; talla: string; precio_publico: string | number; alumno_id: string; estado: string }>;
        caja: Array<{ id: string; origen: string; monto: string | number; detalle: string; tipo: string; concepto: string }>;
        reversas: Array<{ id: string; origen: string; monto: string | number; detalle: string; tipo: string; concepto: string }>;
      };
      restored: {
        kit: { id: string; pr: string | number; t: string; aid: string; est: string } | null;
        caja: Array<{ id: string; m: string | number; d: string; k: string; t: string }>;
        reversas: Array<{ id: string; m: string | number; d: string; k: string; t: string }>;
      };
    };
    type HerramientaKit = {
      prepararIdKit: (id: string) => Promise<string>;
      verificarKitCaja: (id: string) => Promise<ResultadoKit>;
      cleanupKit: (id: string) => Promise<{ removed: boolean }>;
    };
    try {
      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      const codigoAlumno = (await page.locator('#dt table tr').nth(1).locator('td').first().innerText()).trim();

      await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
      await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();
      const preparado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitada la prueba de ventas en Supabase QA.');
        return api.prepararIdKit(idPrueba);
      }, id);
      expect(preparado).toBe(id);

      await page.locator('#k_q').fill(codigoAlumno);
      const resultado = page.locator('#k_res button').first();
      await expect(resultado).toBeVisible();
      await resultado.click();
      await expect(page.locator('#k_a')).toHaveValue(codigoAlumno);
      await page.locator('#k_pr').fill('75');
      await page.locator('#k_c').fill('35');
      let escriturasKit = 0;
      const kitsEnviados: string[][] = [];
      await page.route('**/rest/v1/rpc/erp_persistir_lote', async (route) => {
        escriturasKit++;
        const body = route.request().postDataJSON() as { p_payload?: Array<{ name: string; insert?: Array<{ id?: string }> }> };
        kitsEnviados.push(body.p_payload?.filter((tabla) => tabla.name === 'kits_ventas')
          .flatMap((tabla) => (tabla.insert || []).map((fila) => fila.id || '')) || []);
        if (escriturasKit === 1) {
          // El servidor confirma la transacción, pero el navegador pierde la
          // respuesta antes de recibirla.
          await route.fetch();
          await route.abort('connectionreset');
          return;
        }
        await route.continue();
      });
      await page.getByRole('button', { name: 'Registrar venta', exact: true }).evaluate((button) => {
        (button as HTMLButtonElement).click();
        (button as HTMLButtonElement).click();
      });
      await expect.poll(() => escriturasKit).toBe(1);
      await expect(page.locator('#toast')).toContainText('No se pudo guardar', { timeout: 15000 });

      // La transacción ya quedó confirmada en servidor. Tras recargar, la UI
      // reconoce el ID persistido y recupera el estado sin duplicar la venta.
      await page.reload({ waitUntil: 'domcontentloaded' });
      const botonLogin = page.getByRole('button', { name: /Iniciar sesión/i });
      if (await botonLogin.isVisible({ timeout: 15000 }).catch(() => false)) {
        await page.locator('#lu').fill(usuario!);
        await page.locator('#lp').fill(password!);
        await botonLogin.click();
      }
      await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 30000 });
      await irDirectorio();
      await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
      await expect(page.getByRole('heading', { name: 'Nueva venta', exact: true })).toBeVisible();
      await page.locator('#k_q').fill(codigoAlumno);
      await expect(page.locator('#k_res button').first()).toBeVisible();
      await page.locator('#k_res button').first().click();
      await page.locator('#k_pr').fill('75');
      await page.locator('#k_c').fill('35');
      await page.getByRole('button', { name: 'Registrar venta', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('venta pendiente ya quedó registrada');
      expect(escriturasKit).toBe(1);
      expect(kitsEnviados[0]).toEqual([id]);
      await page.unroute('**/rest/v1/rpc/erp_persistir_lote');

      let verificado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de venta QA.');
        return api.verificarKitCaja(idPrueba);
      }, id);
      expect(verificado.database.kits).toHaveLength(1);
      expect(verificado.database.caja).toHaveLength(1);
      expect(Number(verificado.database.caja[0].monto)).toBe(75);
      expect(verificado.restored.caja).toHaveLength(1);

      // El ingreso histórico de la venta no se corrige ni se elimina por REST:
      // cualquier ajuste debe pasar por la anulación auditada.
      const ingresoId = verificado.database.caja[0].id;
      const contextoCaja = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: { obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string } } }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible el contexto de Caja QA.');
        return api.obtenerContextoRpcQA();
      });
      const ingresoRuta = `${contextoCaja.url}/rest/v1/caja_movimientos?id=eq.${ingresoId}`;
      const headersCaja = { apikey: contextoCaja.apikey, Authorization: 'Bearer ' + contextoCaja.accessToken };
      for (const operacion of [
        page.request.patch(ingresoRuta, { headers: headersCaja, data: { monto: 1 } }),
        page.request.delete(ingresoRuta, { headers: headersCaja }),
      ]) {
        expect((await operacion).status()).toBe(400);
      }
      verificado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de venta QA.');
        return api.verificarKitCaja(idPrueba);
      }, id);
      expect(verificado.database.caja).toHaveLength(1);
      expect(Number(verificado.database.caja[0].monto)).toBe(75);

      await page.locator('button[data-f="kitEd"][data-i="' + id + '"]').click();
      await expect(page.getByRole('heading', { name: 'Editar venta', exact: true })).toBeVisible();
      // Los importes de una venta registrada son inmutables: el intento debe rechazarse sin tocar Caja.
      await page.locator('#k_pr').fill('85');
      await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('precio y costo no se pueden cambiar');
      verificado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de venta QA.');
        return api.verificarKitCaja(idPrueba);
      }, id);
      expect(Number(verificado.database.kits[0].precio_publico)).toBe(75);
      expect(Number(verificado.database.caja[0].monto)).toBe(75);

      // Los campos operativos sí se pueden editar y deben persistir sin alterar el ledger.
      await page.locator('#k_pr').fill('75');
      await page.locator('#k_t').selectOption('L');
      await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Venta actualizada');

      verificado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de venta QA.');
        return api.verificarKitCaja(idPrueba);
      }, id);
      expect(verificado.database.kits).toHaveLength(1);
      expect(verificado.database.kits[0].talla).toBe('L');
      expect(Number(verificado.database.kits[0].precio_publico)).toBe(75);
      expect(verificado.database.caja).toHaveLength(1);
      expect(Number(verificado.database.caja[0].monto)).toBe(75);
      expect(verificado.restored.kit?.t).toBe('L');

      await page.evaluate(() => { window.confirm = () => true; });
      await page.locator('button[data-f="delKit"][data-i="' + id + '"]').click();
      await expect(page.locator('#toast')).toContainText('Venta anulada y reversión registrada en Caja');
      verificado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación de venta QA.');
        return api.verificarKitCaja(idPrueba);
      }, id);
      expect(verificado.database.kits).toHaveLength(1);
      expect(verificado.database.kits[0].estado).toBe('Anulada');
      expect(verificado.database.caja).toHaveLength(1);
      expect(verificado.database.reversas).toHaveLength(1);
      expect(verificado.database.caja[0].tipo).toBe('I');
      expect(verificado.database.reversas[0].tipo).toBe('E');
      expect(Number(verificado.database.reversas[0].monto)).toBe(75);
      expect(verificado.restored.kit?.est).toBe('Anulada');
      expect(verificado.restored.caja).toHaveLength(1);
      expect(verificado.restored.reversas).toHaveLength(1);
    } finally {
      const limpieza = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaKit }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de la venta QA.');
        return api.cleanupKit(idPrueba);
      }, id);
      expect(limpieza.removed).toBeTruthy();
    }
  });

  test('Anular venta legacy de indumentaria desde UI mediante el RPC ERP', { tag: '@vinculos-caja' }, async () => {
    const id = 'QA-KIT-0000000000999';
    type LegacyKitApi = {
      verificarKitCaja: (id: string) => Promise<{ database: { kits: Array<{ id: string; estado: string }>; caja: Array<{ id: string; origen: string; tipo: string; detalle: string | null }>; reversas: Array<{ origen: string; tipo: string; detalle: string }> } }>;
    };
    try {
      await irDirectorio();
      await page.getByText('Ventas de Indumentaria', { exact: true }).first().click();
      const anular = page.locator('button[data-f="delKit"][data-i="' + id + '"]');
      await expect(anular).toBeVisible();
      const responseRpc = page.waitForResponse((response) =>
        response.url().includes('/rest/v1/rpc/erp_persistir_lote') && response.request().method() === 'POST'
      );
      await page.evaluate(() => { window.confirm = () => true; });
      await anular.click();
      const rpc = await responseRpc;
      expect(rpc.ok()).toBeTruthy();
      const payload = rpc.request().postDataJSON() as { p_payload?: Array<{ name: string; update?: Array<{ id?: string; estado?: string }> }> };
      expect(payload.p_payload?.some((table) => table.name === 'kits_ventas' &&
        table.update?.some((row) => row.id === id && row.estado === 'Anulada'))).toBeTruthy();
      await expect(page.locator('#toast')).toContainText('Venta anulada y reversión registrada en Caja');
      const resultado = await page.evaluate(async (fixtureId) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: LegacyKitApi }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación del fixture legacy.');
        return api.verificarKitCaja(fixtureId);
      }, id);
      expect(resultado.database.kits).toHaveLength(1);
      expect(resultado.database.kits[0].estado).toBe('Anulada');
      expect(resultado.database.caja).toHaveLength(1);
      expect(resultado.database.caja[0].tipo).toBe('I');
      expect(resultado.database.caja[0].detalle).toBeNull();
      expect(resultado.database.reversas).toHaveLength(1);
      expect(resultado.database.reversas[0].tipo).toBe('E');
      expect(resultado.database.reversas[0].detalle).toBe('ALU-LEGACY-KIT');
    } finally {
      // El fixture se descarta al detener el Supabase local al finalizar Actions.
    }
  });


  test('Bloquear dos ventas simultáneas del mismo número de camiseta en categorías competitivas próximas', async () => {
    type HerramientaCamiseta = {
      probarNumeroCamisetaConcurrente: () => Promise<{ aceptados: number; rechazados: number; persistidos: number }>;
    };
    const resultado = await page.evaluate(async () => {
      const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaCamiseta }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está disponible la prueba de concurrencia de camisetas QA.');
      return api.probarNumeroCamisetaConcurrente();
    });
    expect(resultado.aceptados).toBe(1);
    expect(resultado.rechazados).toBe(1);
    expect(resultado.persistidos).toBe(1);
  });

  test('Rechazar movimiento de caja sin monto válido', async () => {
    await page.getByText('Caja Chica y Finanzas', { exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Registrar movimiento', exact: true })).toBeVisible();

    const registrar = page.getByRole('button', { name: 'Registrar movimiento', exact: true });
    await page.locator('#c_c').selectOption('Otros');
    for (const monto of ['', '0', '-1', '100000']) {
      await page.locator('#c_m').fill(monto);
      await registrar.click();
      await expect(page.locator('#toast')).toContainText('Monto inválido');
      await expect(registrar).toBeVisible();
    }

    await page.locator('#c_m').fill('10');
    await page.locator('#c_c').selectOption('');
    await registrar.click();
    await expect(page.locator('#toast')).toContainText('Concepto obligatorio');

    // Todas las entradas se rechazan antes de añadir un movimiento a caja.
  });


  test('Bloquear el doble clic al registrar un egreso manual de Caja', async () => {
    type HerramientaCajaQA = {
      verificarEgresoCajaQA: (detalle: string) => Promise<number>;
      cleanupEgresoCajaQA: (detalle: string) => Promise<{ removed: boolean; count: number }>;
    };
    const detalle = 'QA-DOBLE-CAJA-' + randomUUID();
    await page.getByText('Caja Chica y Finanzas', { exact: true }).first().click();
    await page.locator('#c_t').selectOption('E');
    await page.locator('#c_c').selectOption('Otros');
    await page.locator('#c_d').fill(detalle);
    await page.locator('#c_m').fill('1.23');

    try {
      const registrar = page.getByRole('button', { name: 'Registrar movimiento', exact: true });
      await registrar.click();
      await expect(registrar).toBeVisible();
      await registrar.click();

      await expect.poll(async () => page.evaluate(async (marcador) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaCajaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación autenticada de Caja QA.');
        return api.verificarEgresoCajaQA(marcador);
      }, detalle), { timeout: 15000 }).toBe(1);
    } finally {
      const limpieza = await page.evaluate(async (marcador) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaCajaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza autenticada de Caja QA.');
        return api.cleanupEgresoCajaQA(marcador);
      }, detalle);
      expect(limpieza.removed).toBeTruthy();
    }
  });

  const abrirDashboardGerencial = async () => {
    const menu = page.locator('button[data-f=go][data-i=home]');
    if (await menu.count()) await menu.first().click();
    const acceso = page.locator('button.si[data-f=nav][data-i=ger]');
    await expect(acceso).toBeVisible();
    await acceso.click();
    await expect(page.locator('select[data-ch=setGMm]')).toBeVisible();
  };

  test('Consultar dashboard gerencial y cambiar periodo sin modificar datos', async () => {
    await abrirDashboardGerencial();
    await expect(page.getByRole('heading', { name: 'Dashboard Gerencial', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Balance de utilidad por sede', exact: true })).toBeVisible();

    const mes = page.locator('select[data-ch="setGMm"]');
    const anio = page.locator('select[data-ch="setGMy"]');
    await expect(mes).toBeVisible();
    await expect(anio).toBeVisible();
    await mes.selectOption('10');
    await expect(page.getByText(/Utilidad neta total del mes:/)).toBeVisible();
    const opcionesAnio = await anio.locator('option').count();
    if (opcionesAnio > 1) {
      await anio.selectOption({ index: 1 });
    } else {
      await expect(anio).toHaveValue(await anio.inputValue());
    }

    await expect(page.getByRole('heading', { name: 'Utilidad neta por mes' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Matrículas registradas por mes' })).toBeVisible();
    await expect(page.getByText(/Balance de utilidad por sede/)).toBeVisible();
  });

  test('Dashboard gerencial filtra mes, sede/global y exporta cifras persistentes @dashboard-gerencial', async () => {
    await abrirDashboardGerencial();
    await expect(page.getByRole('heading', { name: 'Balance de utilidad por sede', exact: true })).toBeVisible();

    const mes = page.locator('select[data-ch="setGMm"]');
    const anio = page.locator('select[data-ch="setGMy"]');
    const sede = page.locator('select[data-ch="setGers"]');
    const esperarPlanillas = async () => page.evaluate(async () => {
      const api = (window as unknown as { __ERP_QA_GERENCIAL__?: { esperarPlanillasQA: () => Promise<void> } }).__ERP_QA_GERENCIAL__;
      if (!api) throw new Error('No está habilitada la espera de planillas del Dashboard QA.');
      await api.esperarPlanillasQA();
    });
    await esperarPlanillas();
    expect(await sede.locator('option').count()).toBeGreaterThanOrEqual(3);
    await anio.selectOption({ index: 0 });
    await mes.selectOption('10');
    await esperarPlanillas();
    await expect(sede).toHaveValue('*');
    const anioSeleccionado = await anio.inputValue();

    const exportar = page.getByRole('link', { name: 'Descargar TSV', exact: true });
    const leerTsv = async () => {
      const descarga = page.waitForEvent('download');
      await exportar.click();
      const archivo = await descarga;
      expect(archivo.suggestedFilename()).toMatch(/^dashboard-gerencial-.*\.tsv$/);
      const stream = await archivo.createReadStream();
      if (!stream) throw new Error('No se pudo leer el TSV descargado.');
      const fragmentos: Buffer[] = [];
      for await (const fragmento of stream) fragmentos.push(Buffer.from(fragmento));
      return Buffer.concat(fragmentos).toString('utf8').replace(/^\uFEFF/, '');
    };
    const global = await leerTsv();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        write: async (items: ClipboardItem[]) => {
          const contenido = await items[0].getType('text/plain');
          (window as unknown as { __dashboardExcel?: string }).__dashboardExcel = await contenido.text();
        },
      } });
    });
    await page.getByRole('button', { name: 'Copiar para Excel', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __dashboardExcel?: string }).__dashboardExcel)).toBe(global);
    const filasGlobales = global.split('\n').map((fila) => fila.split('\t'));
    const tablaGlobal = await page.getByRole('heading', { name: 'Balance de utilidad por sede', exact: true }).locator('xpath=..').locator('table tr').allInnerTexts();
    const normalizarImporte = (valor: string) => Number(valor.replace(/[^0-9.-]/g, '')).toFixed(2);
    expect(tablaGlobal.slice(1).map((fila) => fila.split('\t')[0])).toEqual(filasGlobales.slice(1, -1).map((fila) => fila[1]));
    for (let fila = 1; fila < tablaGlobal.length; fila++) {
      const celdas = tablaGlobal[fila].split('\t');
      for (let columna = 0; columna < 6; columna++) expect(normalizarImporte(celdas[columna + 1])).toBe(normalizarImporte(filasGlobales[fila][columna + 2]));
    }
    const utilidadTablaGlobal = normalizarImporte(await page.getByText(/Utilidad neta total del mes:/).innerText());
    expect(utilidadTablaGlobal).toBe(normalizarImporte(filasGlobales.at(-1)?.[7] || '0'));
    const valorGraficoGlobal = (await page.locator(`svg[aria-label="Utilidad neta por mes"] g[data-i="${anioSeleccionado}-10"] title`).textContent()) || '';
    expect(valorGraficoGlobal.endsWith(normalizarImporte(filasGlobales.at(-1)?.[7] || '0'))).toBeTruthy();
    const leerMatriculasGrafico = async () => {
      const titulo = (await page.locator(`svg[aria-label="Matrículas registradas por mes"] g[data-i="${anioSeleccionado}-10"] title`).textContent()) || '';
      const coincidencia = titulo.match(/: (\d+) matrículas$/);
      if (!coincidencia) throw new Error(`Tooltip de matrículas inesperado: ${titulo}`);
      return Number(coincidencia[1]);
    };
    const matriculasGlobalesGrafico = await leerMatriculasGrafico();
    expect(filasGlobales[0]).toEqual(['Periodo', 'Sede', 'Ingresos (S/)', 'Alquiler (S/)', 'Planilla (S/)', 'Costo kits (S/)', 'Otros egresos (S/)', 'Utilidad neta (S/)']);
    expect(filasGlobales.slice(1).map((fila) => fila[1])).toContain('Sede sintética A');
    expect(filasGlobales.slice(1).map((fila) => fila[1])).toContain('Sede sintética B');
    expect(filasGlobales.at(-1)?.[1]).toBe('Total global');
    expect(filasGlobales.slice(1).every((fila) => fila[0] === `${anioSeleccionado}-10`)).toBeTruthy();
    for (let columna = 2; columna < 8; columna++) {
      const sumaSedes = filasGlobales.slice(1, -1).reduce((suma, fila) => suma + Math.round(Number(fila[columna]) * 100), 0);
      expect(sumaSedes).toBe(Math.round(Number(filasGlobales.at(-1)?.[columna]) * 100));
    }
    let sumaMatriculasPorSede = 0;
    for (const sedeId of await sede.locator('option').evaluateAll((opciones) => opciones.map((opcion) => (opcion as HTMLOptionElement).value).filter((valor) => valor !== '*'))) {
      await sede.selectOption(sedeId);
      sumaMatriculasPorSede += await leerMatriculasGrafico();
    }
    expect(sumaMatriculasPorSede).toBe(matriculasGlobalesGrafico);

    await sede.selectOption('SED-LOCAL-A');
    const unaSede = await leerTsv();
    const filasSede = unaSede.split('\n').map((fila) => fila.split('\t'));
    expect(filasSede.slice(1).map((fila) => fila[1])).toEqual(['Sede sintética A', 'Total filtrado']);
    expect(filasSede[1].slice(2)).toEqual(filasSede[2].slice(2));
    const tablaSede = await page.getByRole('heading', { name: 'Balance de utilidad por sede', exact: true }).locator('xpath=..').locator('table tr').allInnerTexts();
    expect(tablaSede[1].split('\t').slice(1, 7).map(normalizarImporte)).toEqual(filasSede[1].slice(2).map(normalizarImporte));
    const valorGraficoSede = (await page.locator(`svg[aria-label="Utilidad neta por mes"] g[data-i="${anioSeleccionado}-10"] title`).textContent()) || '';
    expect(valorGraficoSede.endsWith(normalizarImporte(filasSede[1][7]))).toBeTruthy();

    await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await expect(page.getByText('Filtro de fecha: Últimos 12 meses', { exact: true })).toHaveCount(2);
    await page.reload();
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 60000 });
    await abrirDashboardGerencial();
    await expect(page.getByRole('heading', { name: 'Balance de utilidad por sede', exact: true })).toBeVisible();
    await expect(page.locator('select[data-ch="setGMy"]')).toHaveValue(anioSeleccionado);
    await expect(page.locator('select[data-ch="setGMm"]')).toHaveValue('10');
    await expect(page.locator('select[data-ch="setGers"]')).toHaveValue('SED-LOCAL-A');
    await expect(page.getByText('Filtro de fecha: Últimos 12 meses', { exact: true })).toHaveCount(2);
    await esperarPlanillas();
    expect(await leerTsv()).toBe(unaSede);
    await page.locator('select[data-ch="setGers"]').selectOption('*');
    const trasRecarga = await leerTsv();
    const filasRecarga = trasRecarga.split('\n').map((fila) => fila.split('\t'));
    expect(filasRecarga.slice(1).map((fila) => fila[1])).toEqual(filasGlobales.slice(1).map((fila) => fila[1]));
    expect(filasRecarga.slice(1).map((fila) => fila.slice(2))).toEqual(filasGlobales.slice(1).map((fila) => fila.slice(2)));
  });

  test('Dashboard gerencial no hereda filtros al cambiar a un usuario sin preferencias @dashboard-gerencial', async () => {
    test.skip(!segundoUsuario, 'La regresión de cambio de usuario requiere dos cuentas ADM sintéticas.');
    await abrirDashboardGerencial();

    const mes = page.locator('select[data-ch="setGMm"]');
    const anio = page.locator('select[data-ch="setGMy"]');
    const sede = page.locator('select[data-ch="setGers"]');
    await mes.selectOption('10');
    await anio.selectOption({ index: 0 });
    await sede.selectOption('SED-LOCAL-A');
    const rango12Meses = page.getByText('Filtro de fecha: Últimos 12 meses', { exact: true });
    if (!(await rango12Meses.count())) await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await expect(rango12Meses).toHaveCount(2);

    const preferenciasDashboard = () => page.evaluate(() => Object.keys(localStorage)
      .filter((clave) => clave.startsWith('cdmt:dashboard-gerencial:v1:')));
    expect(await preferenciasDashboard()).toHaveLength(1);
    await page.getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(page.locator('#lu')).toBeVisible();
    await page.locator('#lu').fill(segundoUsuario!);
    await page.locator('#lp').fill(password!);
    await page.getByRole('button', { name: /Iniciar sesión/i }).click();
    await page.locator('#lu').fill('');
    await page.locator('#lp').fill('');
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 90000 });

    await abrirDashboardGerencial();
    const ahoraLima = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()));
    await expect(page.locator('select[data-ch="setGMy"]')).toHaveValue(ahoraLima.slice(0, 4));
    await expect(page.locator('select[data-ch="setGMm"]')).toHaveValue(ahoraLima.slice(5, 7));
    await expect(page.locator('select[data-ch="setGers"]')).toHaveValue('*');
    await expect(page.getByText('Filtro de fecha: Año ' + ahoraLima.slice(0, 4), { exact: true })).toHaveCount(2);
    expect(await preferenciasDashboard()).toHaveLength(1);

    await page.getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(page.locator('#lu')).toBeVisible();
    await page.locator('#lu').fill(usuario!);
    await page.locator('#lp').fill(password!);
    await page.getByRole('button', { name: /Iniciar sesión/i }).click();
    await page.locator('#lu').fill('');
    await page.locator('#lp').fill('');
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 90000 });
  });

  test('Dashboard bloquea cifras definitivas y exportaciones si falla el RPC de devengo @dashboard-gerencial', async () => {
    await page.route('**/rest/v1/rpc/erp_dashboard_planillas', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"QA temporalmente no disponible"}' }));
    await page.reload();
    await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 60000 });
    const menu = page.locator('button[data-f=go][data-i=home]');
    if (await menu.count()) await menu.first().click();
    const acceso = page.locator('button.si[data-f=nav][data-i=ger]');
    await expect(acceso).toBeVisible();
    await acceso.click();
    await expect(page.getByText(/No se pudo consultar el devengo/)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(/cifras definitivas y exportaciones están bloqueadas/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Descargar TSV', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copiar para Excel', exact: true })).toHaveCount(0);
    await page.unroute('**/rest/v1/rpc/erp_dashboard_planillas');
    await page.getByRole('button', { name: 'Reintentar consulta financiera', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Descargar TSV', exact: true })).toBeVisible({ timeout: 30000 });
  });


  test('Consultar pre-registros y filtrar sin aceptar ni eliminar solicitudes', async () => {
    await page.getByRole('button', { name: /PRE-REGISTRO/ }).click();
    const buscador = page.getByPlaceholder('Nombre, DNI o apoderado', { exact: true });
    await expect(buscador).toBeVisible();
    await expect(page.getByRole('button', { name: 'Actualizar', exact: true })).toBeVisible();

    const filas = page.locator('#pt table tr');
    await buscador.fill('QA_PRE_REGISTRO_INEXISTENTE_938472');
    await expect(filas).toHaveCount(2);
    await expect(page.getByText('Sin registros todavía.', { exact: true })).toBeVisible();

    await buscador.fill('');
    const modalidad = page.locator('select[data-ch="preM"]');
    await expect(modalidad).toBeVisible();
    await modalidad.selectOption('Virtual');
    await expect(filas.first()).toBeVisible();

    // No se pulsan Aceptar ni Eliminar; solo se consulta y filtra la lista.
    await expect(page.getByRole('button', { name: 'Actualizar', exact: true })).toBeVisible();
  });



  test('Rechazar deporte con código inválido o repetido sin guardar', async () => {
    await page.getByText('Horarios y Categorías', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
await page.locator('[data-f=horTab][data-i="n"]').click();

    await page.locator('#d_n').fill('Deporte QA');
    await page.locator('#d_c').fill('AB');
    await page.getByRole('button', { name: 'Agregar deporte', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Nombre y código de 3 letras');

    const codigoExistente = (await page.locator('#h_d option').nth(1).getAttribute('value')) || '';
    await page.locator('#d_c').fill(codigoExistente.replace(/^DEP-/, ''));
    await page.getByRole('button', { name: 'Agregar deporte', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Código repetido');
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
    // Los dos intentos se detienen antes de añadir un deporte al catálogo.
  });


  test('Rechazar certificación del personal sin nombre', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();
    await page.locator('button[data-f="perTab"][data-i="k"]').click();
    await expect(page.locator('#pc_c')).toBeVisible();
    await expect(page.locator('#pc_e')).toBeVisible();
    await expect(page.locator('#pc_v')).toBeVisible();

    await page.locator('#pc_c').fill('');
    await page.locator('#pc_e').fill('Entidad QA');
    await page.locator('#pc_v').fill('2027-12-31');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Ingresa la certificación');
    await expect(page.locator('#pc_c')).toBeVisible();
    // La certificación incompleta no se agrega al expediente del personal.
  });


  test('Rechazar archivos adjuntos con formato no permitido o tamaño excesivo', { tag: '@matriculas' }, async () => {
    await irDirectorio();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Nueva matrícula/i }).click();
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

    await page.locator('#ad_b').click();
    const chooserTipo = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Subir', exact: true }).first().click();
    await (await chooserTipo).setFiles({
      name: 'archivo-no-permitido.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('contenido QA'),
    });
    await expect(page.locator('#toast')).toContainText('Solo JPG, PNG o PDF de hasta 5 MB');

    const chooserTamano = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Subir', exact: true }).first().click();
    await (await chooserTamano).setFiles({
      name: 'archivo-excesivo.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(5_000_001),
    });
    await expect(page.locator('#toast')).toContainText('Solo JPG, PNG o PDF de hasta 5 MB');
    await expect(page.locator('#ad_b')).toContainText('0/4');
    // No se seleccionó un archivo válido ni se guardó la matrícula.
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(page.locator('#mod')).not.toHaveClass(/o/);
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
  });

  test('Abrir directamente Matrículas y Alumnos y revisar formulario sin guardar', { tag: '@matriculas' }, async () => {
    await page.getByText('Matrículas y Alumnos', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Matrículas y Alumnos', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Nueva matrícula/ })).toBeVisible();

    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await expect(page.locator('#m_nom')).toBeVisible();
    await expect(page.locator('#m_ape')).toBeVisible();
    await expect(page.locator('#m_dni')).toBeVisible();
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await expect(page.locator('#m_dep')).toBeVisible();
    await expect(page.locator('#m_sed')).toBeVisible();

    // Solo se inspecciona el formulario; no se pulsa Guardar matrícula.
  });


  test('Verificar consistencia de ingresos y egresos entre Caja y Dashboard Gerencial', async () => {
    const ahora = new Date();
    const anio = String(ahora.getFullYear());
    const mes = String(ahora.getMonth() + 1).padStart(2, '0');

    // Consultamos Caja por sede y acumulamos solo movimientos del mes actual.
    await page.getByText('Caja Chica y Finanzas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Caja Chica y Finanzas', exact: true })).toBeVisible();

    const selectorSede = page.locator('select[data-ch="asCs"]');
    await expect(selectorSede).toBeVisible();
    const sedes = await selectorSede.locator('option').evaluateAll((options) => {
      const elementos = options as HTMLOptionElement[];
      return elementos
        .filter((option) => option.value)
        .map((option) => ({ id: option.value, nombre: option.textContent?.trim() || '' }));
    });
    expect(sedes.length).toBeGreaterThan(0);

    const totalesCaja = new Map<string, { ingresos: number; egresos: number }>();
    const numero = (texto: string) => Number(texto.replace(/[^\d.-]/g, ''));

    for (const sede of sedes) {
      await selectorSede.selectOption(sede.id);
      const filas = await page.locator('table').last().locator('tr').evaluateAll((rows) =>
        rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
      );
      let ingresos = 0;
      let egresos = 0;
      for (const fila of filas) {
        if (!fila[0]?.startsWith(anio + '-' + mes)) continue;
        // Caja ahora incluye la columna Trazabilidad antes del importe.
        const monto = numero(fila[5] || '');
        if (fila[1] === 'Ingreso') ingresos += monto;
        if (fila[1] === 'Egreso') egresos += monto;
      }
      totalesCaja.set(sede.nombre, { ingresos, egresos });
    }

    // El Dashboard calcula esos mismos importes desde caja_movimientos.
    await abrirDashboardGerencial();
    await expect(page.getByRole('heading', { name: 'Dashboard Gerencial', exact: true })).toBeVisible();
    await page.locator('select[data-ch="setGMm"]').selectOption(mes);
    await page.locator('select[data-ch="setGMy"]').selectOption(anio);

    const tablaBalance = page.locator('table').filter({
      has: page.getByRole('columnheader', { name: 'Ingresos', exact: true }),
    }).first();
    await expect(tablaBalance).toBeVisible();
    const balance = await tablaBalance.locator('tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    expect(balance.length).toBeGreaterThan(0);

    for (const fila of balance) {
      const sede = fila[0];
      const caja = totalesCaja.get(sede);
      expect(caja, 'La sede del Dashboard debe existir en el selector de Caja: ' + sede).toBeDefined();
      expect(Math.abs(numero(fila[1] || '') - caja!.ingresos)).toBeLessThanOrEqual(0.011);
      expect(Math.abs(numero(fila[5] || '') - caja!.egresos)).toBeLessThanOrEqual(0.011);
    }
    // Solo se cambiaron filtros de consulta; no se creó ni modificó ningún movimiento.
  });


  test('Verificar que los horarios activos estén vinculados a entrenadores activos', async () => {
    await page.getByText('Personal y Planillas', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Personal y Planillas', exact: true })).toBeVisible();

    const personalRows = await page.locator('#per_t table tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    const entrenadoresActivos = new Set(
      personalRows
        .filter((row) => row[3] === 'ENT' && row[8] === 'Activo')
        .map((row) => row[2])
    );

    await page.getByText('Horarios y Categorías', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
    const horarioRows = await page.locator('table').last().locator('tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    const horariosActivos = horarioRows.filter((row) => row[7] === 'Activo');
    expect(horariosActivos.length).toBeGreaterThan(0);

    for (const horario of horariosActivos) {
      const profesores = (horario[6] || '').split(',').map((nombre) => nombre.trim()).filter(Boolean);
      expect(profesores.length, 'El horario ' + horario[0] + ' debe tener entrenador asignado').toBeGreaterThan(0);
      for (const profesor of profesores) {
        expect(
          entrenadoresActivos.has(profesor),
          'El entrenador "' + profesor + '" del horario ' + horario[0] + ' debe existir y estar activo en Personal'
        ).toBeTruthy();
      }
    }
  });

  test('Verificar que la lista de asistencia solo incluya alumnos activos del grupo y sede seleccionados', async () => {
    await page.getByText('Directorio de Alumnos', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();

    const directorio = await page.locator('table').last().locator('tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    const alumnosActivos = new Map(
      directorio
        .filter((row) => row[7] === 'Activo')
        .map((row) => [row[1].replace(/\\s+/g, ' ').trim(), { sede: row[3], deporte: row[4], categoria: row[5] }])
    );

    await page.getByText('Toma de Asistencias', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Toma de Asistencias', exact: true })).toBeVisible();

    const sede = page.locator('select[data-ch="setA"][data-i="s"]');
    await expect(sede).toBeVisible();
    const sedesDisponibles = await sede.locator('option').count();
    expect(sedesDisponibles).toBeGreaterThan(1);
    await sede.selectOption({ index: 1 });
    const sedeNombre = (await sede.locator('option:checked').textContent())?.trim() || '';

    const grupo = page.locator('select[data-ch="setA"][data-i="g"]');
    await expect(grupo).toBeVisible();
    expect(await grupo.locator('option').count()).toBeGreaterThan(1);
    await grupo.selectOption({ index: 1 });
    const grupoValor = await grupo.inputValue();
    const [deporteId, categoria] = grupoValor.split('|');

    const deportes = await page.getByText('Directorio de Alumnos', { exact: true }).count();
    expect(deportes).toBeGreaterThanOrEqual(0);
    const nombreDeporte = (await grupo.locator('option:checked').textContent())?.trim() || '';

    const hora = page.locator('select[data-ch="setA"][data-i="h"]');
    await expect(hora).toBeVisible();
    expect(await hora.locator('option').count()).toBeGreaterThan(1);
    await hora.selectOption({ index: 1 });
    await page.locator('select[data-ch="setA"][data-i="t"]').selectOption('A');

    const filasAsistencia = await page.locator('table').last().locator('tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => row.querySelector('td')?.textContent?.replace(/\\s+/g, ' ').trim() || '')
    );
    for (const nombre of filasAsistencia) {
      const alumno = alumnosActivos.get(nombre);
      expect(alumno, 'El alumno "' + nombre + '" debe existir y estar activo en el Directorio').toBeDefined();
      expect(alumno!.sede, 'La sede del alumno "' + nombre + '" debe coincidir con la seleccionada').toBe(sedeNombre);
      expect(alumno!.deporte, 'El deporte del alumno "' + nombre + '" debe coincidir con el grupo ' + nombreDeporte + ' (' + deporteId + ')').toContain(nombreDeporte.split(' ')[0]);
      expect(alumno!.categoria, 'La categoría del alumno "' + nombre + '" debe coincidir con el grupo seleccionado').toBe(categoria);
    }
    // La prueba solo consulta el directorio y la lista; no marca asistencia ni pagos.
  });


  test('Verificar importes y estados del cronograma frente a matrícula y pagos', { tag: '@matriculas' }, async () => {
    await page.getByText('Directorio de Alumnos', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();

    const primeraFila = page.locator('#dt table tr').nth(1);
    const codigo = (await primeraFila.locator('td').first().innerText()).trim();
    expect(codigo).not.toBe('');
    await primeraFila.getByRole('button', { name: 'Abrir', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ficha ' + codigo, exact: false })).toBeVisible();

    await page.locator('[data-f=matPaso][data-i="3"]').click();
    const matricula = Number(await page.locator('#m_cm').inputValue());
    const mensualidad = Number(await page.locator('#m_cmen').inputValue());
    const meses = Number(await page.locator('#m_mes').inputValue());
    const pagado = Number(await page.locator('#m_pag').inputValue());
    for (const valor of [matricula, mensualidad, meses, pagado]) {
      expect(Number.isFinite(valor)).toBeTruthy();
      expect(valor).toBeGreaterThanOrEqual(0);
    }

    // Sincroniza el cronograma con los valores ya cargados en la ficha.
    // El formulario usa delegación de eventos input para recalcular la vista previa.
    for (const selector of ['#m_cm', '#m_cmen', '#m_mes', '#m_pag']) {
      await page.locator(selector).dispatchEvent('input');
    }
    const filas = page.locator('#cron_t table tr');
    const datos = await filas.evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    const mesesEsperados = Math.min(36, Math.max(0, Math.trunc(meses)));
    expect(datos).toHaveLength(mesesEsperados);

    const numero = (texto: string) => Number(texto.replace(/[^\d.-]/g, ''));
    let saldoAplicable = Math.max(0, pagado - matricula);
    let totalCuotas = 0;
    let cuotasPagadas = 0;

    for (const [indice, fila] of datos.entries()) {
      expect(fila[0]).toBe(String(indice + 1));
      expect(Math.abs(numero(fila[2]) - mensualidad)).toBeLessThanOrEqual(0.011);
      const abonadoEsperado = Math.min(mensualidad, saldoAplicable);
      const saldoEsperado = Math.max(0, mensualidad - abonadoEsperado);
      expect(Math.abs(numero(fila[3]) - abonadoEsperado)).toBeLessThanOrEqual(0.011);
      expect(Math.abs(numero(fila[4]) - saldoEsperado)).toBeLessThanOrEqual(0.011);
      totalCuotas += numero(fila[2]);
      saldoAplicable = Math.round((saldoAplicable - abonadoEsperado) * 100) / 100;
      if (saldoEsperado <= 0.009) {
        cuotasPagadas++;
        expect(fila[5]).toBe('Pagada');
      } else if (abonadoEsperado > 0.009) {
        expect(fila[5]).toBe('Parcial');
      } else {
        expect(['Pendiente', 'Vencida']).toContain(fila[5]);
      }
    }

    const totalProyectado = matricula + totalCuotas;
    const resumen = await page.locator('#cron_t').innerText();
    expect(resumen).toContain('Monto total proyectado:');
    expect(Math.abs(totalProyectado - (matricula + mensualidad * mesesEsperados))).toBeLessThanOrEqual(0.011);
    expect(cuotasPagadas).toBeLessThanOrEqual(mesesEsperados);

    // No se modifica ningún campo ni se guarda la ficha; solo se contrasta el cronograma visible.
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });

  test('Distribuir abonos parciales primero a matrícula y luego a cuotas sin guardar', { tag: '@matriculas' }, async () => {
    await page.getByText('Directorio de Alumnos', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
    const primeraFila = page.locator('#dt table tr').nth(1);
    await primeraFila.getByRole('button', { name: 'Abrir', exact: true }).click();
    await page.locator('[data-f=matPaso][data-i="3"]').click();
    await expect(page.locator('#m_pag')).toBeVisible();

    await page.locator('#m_cm').fill('50');
    await page.locator('#m_cmen').fill('90');
    await page.locator('#m_mes').fill('2');
    await page.locator('#m_pag').fill('100');
    for (const selector of ['#m_cm', '#m_cmen', '#m_mes', '#m_pag']) {
      await page.locator(selector).dispatchEvent('input');
    }

    const datos = await page.locator('#cron_t table tr').evaluateAll((rows) =>
      rows.slice(1).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() || ''))
    );
    expect(datos).toHaveLength(2);
    expect(datos[0][2]).toContain('90');
    expect(datos[0][3]).toContain('50');
    expect(datos[0][4]).toContain('40');
    expect(datos[0][5]).toBe('Parcial');
    expect(datos[1][3]).toContain('0');
    expect(datos[1][4]).toContain('90');
    expect(datos[1][5]).toBe('Pendiente');
    await expect(page.locator('#cron_t')).toContainText('Matrícula:');
    await expect(page.locator('#cron_t')).toContainText('Saldo:');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  });

  test('Registrar trazabilidad de cada abono por matrícula y cuota en orden', { tag: '@matriculas' }, async () => {
    const resultado = await page.evaluate(() => {
      const fn = (window as unknown as {
        distribuirAbonoMatricula: (cm: number, cmen: number, meses: number, desde: number, hasta: number) =>
          { destino: string; cuota: number; monto: number }[];
      }).distribuirAbonoMatricula;
      return {
        primero: fn(50, 90, 2, 0, 100),
        segundo: fn(50, 90, 2, 100, 190),
        tercero: fn(50, 90, 2, 190, 230),
      };
    });
    expect(resultado.primero).toEqual([
      { destino: 'Matrícula', cuota: 0, monto: 50 },
      { destino: 'Cuota', cuota: 1, monto: 50 },
    ]);
    expect(resultado.segundo).toEqual([
      { destino: 'Cuota', cuota: 1, monto: 40 },
      { destino: 'Cuota', cuota: 2, monto: 50 },
    ]);
    expect(resultado.tercero).toEqual([
      { destino: 'Cuota', cuota: 2, monto: 40 },
    ]);
    for (const [desde, hasta, tramos] of [
      [0, 100, resultado.primero],
      [100, 190, resultado.segundo],
      [190, 230, resultado.tercero],
    ] as const) {
      expect(tramos.reduce((s, x) => s + x.monto, 0)).toBe(hasta - desde);
    }
  });


  test('Completar una matrícula con pago inicial y conciliar ficha, cuotas y Caja en Supabase QA', { tag: '@matriculas' }, async () => {
    const dni = String(randomInt(10_000_000, 99_999_999));
    type Cuota = { numero_cuota: number; monto: string | number; monto_abonado: string | number; saldo_pendiente: string | number; estado: string };
    type Resultado = {
      id: string;
      alumno: { monto_pagado: string | number; costo_matricula: string | number; costo_mensualidad: string | number; meses: number };
      cuotas: Cuota[];
      caja: { monto: string | number; origen: string };
      allocation: Array<{ destino: string; cuota: number; monto: number }>;
      restored: { pagado: string | number; cuotas: Array<{ n: number; monto: number; abonado: number; saldo: number; estado: string }>; caja: Array<{ monto: number; origen: string }> };
    };
    type HerramientaQA = {
      prepararIdMatricula: (dni: string) => Promise<string>;
      verificarMatriculaCompleta: (dni: string) => Promise<Resultado>;
      forzarGeneracionCarnetQA: (dni: string) => Promise<{ id: string }>;
      consultarTokenCarnetQA: (dni: string) => Promise<string | null>;
      cleanupMatricula: (dni: string) => Promise<{ removed: boolean; id?: string }>;
    };
    try {
      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Nueva matrícula/i }).click();
      await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nom').fill('QA');
      await page.locator('#m_ape').fill('Persistencia');
      await page.locator('#m_dni').fill(dni);
      await page.locator('#m_sex').selectOption('M');
      await page.locator('#m_nac').fill('2014-06-15');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_mod').selectOption('Formativo');
      await page.locator('#m_con').selectOption('Ninguna');
      await page.locator('#m_est').selectOption('Activo');
      await page.locator('#m_dep').selectOption('DEP-FUT');
      await page.locator('#m_sed').selectOption('SED-CSJ');
      await page.locator('#m_hor').selectOption('HOR-0001');
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_cm').fill('50');
      await page.locator('#m_cmen').fill('90');
      await page.locator('#m_mes').fill('2');
      await page.locator('#m_pag').fill('230');
      await expect(page.locator('#cron_t')).toContainText('Pagada');
      const idPreparado = await page.evaluate(async (dniPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la preparación de identificador QA');
        return api.prepararIdMatricula(dniPrueba);
      }, dni);
      expect(idPreparado).toBe('RPC');
      await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Matrícula guardada', { timeout: 15000 });

      const resultado = await page.evaluate(async (dniPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la verificación integral de matrícula en Supabase QA');
        return api.verificarMatriculaCompleta(dniPrueba);
      }, dni);

      expect(resultado.id).toMatch(new RegExp('^' + new Date().getFullYear().toString().slice(-2) + '[0-9]{4}$'));
      expect(Number(resultado.alumno.costo_matricula)).toBe(50);
      expect(Number(resultado.alumno.costo_mensualidad)).toBe(90);
      expect(resultado.alumno.meses).toBe(2);
      expect(Number(resultado.alumno.monto_pagado)).toBe(230);
      expect(resultado.cuotas).toHaveLength(2);
      expect(resultado.cuotas.map((x) => [Number(x.monto), Number(x.monto_abonado), Number(x.saldo_pendiente), x.estado]))
        .toEqual([[90, 90, 0, 'Pagada'], [90, 90, 0, 'Pagada']]);
      expect(Number(resultado.caja.monto)).toBe(230);
      expect(resultado.allocation).toEqual([
        { destino: 'Matrícula', cuota: 0, monto: 50 },
        { destino: 'Cuota', cuota: 1, monto: 90 },
        { destino: 'Cuota', cuota: 2, monto: 90 },
      ]);
      expect(Number(resultado.restored.pagado)).toBe(230);
      expect(resultado.restored.cuotas).toHaveLength(2);
      expect(resultado.restored.caja).toHaveLength(1);
      expect(Number(resultado.restored.caja[0].monto)).toBe(230);

      // Las restricciones diferidas se validan al confirmar la transacción completa.
      // Defensa de base de datos: un ADM no debe poder desincronizar el pago
      // escribiendo directamente una sola de las tres tablas por PostgREST.
      const contextoFinanciero = await page.evaluate(() => {
        const api = (window as unknown as {
          __ERP_QA_PERSISTENCIA__?: { obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string } };
        }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible el contexto financiero QA.');
        return api.obtenerContextoRpcQA();
      });
      const headersFinancieros = {
        apikey: contextoFinanciero.apikey,
        Authorization: 'Bearer ' + contextoFinanciero.accessToken,
        Prefer: 'return=minimal',
      };
      const alterarAlumnoDirecto = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id),
        { data: { monto_pagado: 229 }, headers: headersFinancieros },
      );
      expect(alterarAlumnoDirecto.status(), 'La tabla alumnos debe rechazar un acumulado sin conciliación de cuotas y Caja').toBe(400);

      const alterarCuotaDirecta = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/cronograma_cuotas?alumno_id=eq.' +
          encodeURIComponent(resultado.id) + '&numero_cuota=eq.1',
        { data: { monto_abonado: 89, saldo_pendiente: 1, estado: 'Parcial' }, headers: headersFinancieros },
      );
      expect(alterarCuotaDirecta.status(), 'El cronograma debe rechazar una cuota distinta al pago acumulado').toBe(400);

      const alumnoSede = await page.request.get(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id) + '&select=sede_id',
        { headers: headersFinancieros },
      );
      expect(alumnoSede.status()).toBe(200);
      const sedeRows = await alumnoSede.json() as Array<{ sede_id: string }>;
      expect(sedeRows).toHaveLength(1);
      const ingresoDirecto = await page.request.post(
        contextoFinanciero.url + '/rest/v1/caja_movimientos',
        {
          data: {
            id: 'QA-DIRECT-CAJA-' + randomUUID(),
            fecha: new Date().toISOString().slice(0, 10),
            sede_id: sedeRows[0].sede_id,
            tipo: 'I',
            concepto: 'Matrícula / mensualidad',
            detalle: resultado.id,
            monto: 1,
            origen: 'matricula:' + resultado.id + '|aplicacion:%5B%5D',
          },
          headers: headersFinancieros,
        },
      );
      expect(ingresoDirecto.status(), 'Caja debe rechazar un ingreso que no coincide con el acumulado del alumno').toBe(400);

      const excederContrato = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id),
        { data: { monto_pagado: 231 }, headers: headersFinancieros },
      );
      expect(excederContrato.status(), 'La base de datos debe impedir pagos superiores al total contratado').toBe(400);
      expect(await excederContrato.text()).toMatch(/alumnos_monto_pagado_no_supera_contrato_check|no puede ser negativo ni superar el total contratado/);

      const pagoNegativo = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id),
        { data: { monto_pagado: -1 }, headers: headersFinancieros },
      );
      expect(pagoNegativo.status(), 'La base de datos debe impedir montos pagados negativos').toBe(400);

      const contratoActualResponse = await page.request.get(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id) +
          '&select=costo_matricula,costo_mensualidad,meses',
        { headers: headersFinancieros },
      );
      expect(contratoActualResponse.status()).toBe(200);
      const contratosActuales = await contratoActualResponse.json() as Array<{
        costo_matricula: number | string; costo_mensualidad: number | string; meses: number;
      }>;
      expect(contratosActuales.length).toBe(1);
      const contratoActual = contratosActuales[0];
      const alterarContratoConPagos = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id),
        { data: { costo_matricula: Number(contratoActual.costo_matricula) + 1 }, headers: headersFinancieros },
      );
      expect(alterarContratoConPagos.status(), 'No se debe alterar el contrato mientras existan pagos netos').toBe(400);
      expect(await alterarContratoConPagos.json()).toMatchObject({
        code: '23514',
        message: expect.stringMatching(/contrato.*(?:pagos netos|pagos en matrícula o cuotas)/),
      });

      // El ledger de matrícula es append-only: no se puede reasignar ni alterar
      // el importe/tipo/concepto de un ingreso ya conciliado.
      const movimientoConciliado = await page.request.get(
        contextoFinanciero.url + '/rest/v1/caja_movimientos?detalle=eq.' +
          encodeURIComponent(resultado.id) + '&concepto=eq.' +
          encodeURIComponent('Matrícula / mensualidad') + '&select=id,monto,origen,sede_id',
        { headers: headersFinancieros },
      );
      expect(movimientoConciliado.status()).toBe(200);
      const movimientos = await movimientoConciliado.json() as Array<{ id: string; monto: number | string; sede_id: string }>;
      expect(movimientos.length).toBeGreaterThan(0);
      const movimientoId = movimientos[0].id;

      const otrasSedes = await page.request.get(
        contextoFinanciero.url + '/rest/v1/sedes?select=id&limit=1&id=neq.' +
          encodeURIComponent(movimientos[0].sede_id),
        { headers: headersFinancieros },
      );
      expect(otrasSedes.status()).toBe(200);
      const alternativas = await otrasSedes.json() as Array<{ id: string }>;
      expect(alternativas).toHaveLength(1);
      const reversoEnOtraSede = await page.request.post(
        contextoFinanciero.url + '/rest/v1/caja_movimientos',
        {
          headers: headersFinancieros,
          data: {
            id: randomUUID(),
            fecha: new Date().toISOString().slice(0, 10),
            sede_id: alternativas[0].id,
            tipo: 'E',
            concepto: 'Reversión de pago de matrícula',
            detalle: resultado.id,
            monto: 1,
            origen: 'reversion:' + movimientoId,
          },
        },
      );
      expect(reversoEnOtraSede.status()).toBe(400);
      expect(await reversoEnOtraSede.json()).toMatchObject({
        code: '23514',
        message: expect.stringContaining('misma sede del ingreso original'),
      });

      const reasignarMovimiento = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/caja_movimientos?id=eq.' + encodeURIComponent(movimientoId),
        { data: { detalle: 'QA-ALUMNO-INEXISTENTE-PRUEBA' }, headers: headersFinancieros },
      );
      expect(reasignarMovimiento.status(), 'Caja debe impedir desvincular el ingreso de su alumno original').toBe(400);
      expect(await reasignarMovimiento.json()).toMatchObject({
        code: '23514',
        message: expect.stringMatching(/movimientos.*son inmutables/i),
      });

      const alterarImporteMovimiento = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/caja_movimientos?id=eq.' + encodeURIComponent(movimientoId),
        { data: { monto: Number(movimientos[0].monto) - 1 }, headers: headersFinancieros },
      );
      expect(alterarImporteMovimiento.status(), 'Caja debe impedir modificar el importe de un ingreso histórico').toBe(400);

      const alterarOrigenMovimiento = await page.request.patch(
        contextoFinanciero.url + '/rest/v1/caja_movimientos?id=eq.' + encodeURIComponent(movimientoId),
        { data: { origen: 'QA-ORIGEN-ALTERADO' }, headers: headersFinancieros },
      );
      expect(alterarOrigenMovimiento.status(), 'Caja debe impedir romper el vínculo de trazabilidad del ingreso').toBe(400);

      const eliminarMovimientoHistorico = await page.request.delete(
        contextoFinanciero.url + '/rest/v1/caja_movimientos?id=eq.' + encodeURIComponent(movimientoId),
        { headers: headersFinancieros },
      );
      expect(eliminarMovimientoHistorico.status(), 'Caja debe impedir borrar un ingreso que sostiene el saldo pagado').toBe(400);
      expect(await eliminarMovimientoHistorico.text()).toContain('saldo neto de Caja no coincide');

      const eliminarAlumnoConLedger = await page.request.delete(
        contextoFinanciero.url + '/rest/v1/alumnos?id=eq.' + encodeURIComponent(resultado.id),
        { headers: headersFinancieros },
      );
      expect(eliminarAlumnoConLedger.status(), 'No se debe dejar Caja huérfana al borrar un alumno con historial financiero').toBe(400);
      expect(await eliminarAlumnoConLedger.text()).toContain('movimientos de matrícula en Caja');

      // El carnet no debe aparecer hasta que Supabase confirme el qr_token.
      const cerrarCarnet = page.getByRole('button', { name: 'Cerrar', exact: true });
      if (await cerrarCarnet.isVisible().catch(() => false)) await cerrarCarnet.click();

      let liberarRpc: (() => void) | undefined;
      const rpcGate = new Promise<void>((resolve) => { liberarRpc = resolve; });
      const rpcPath = '**/rest/v1/rpc/erp_persistir_lote';
      await page.route(rpcPath, async (route) => {
        await rpcGate;
        await route.continue();
      });
      try {
        const rpcPendiente = page.waitForRequest((request) =>
          request.url().includes('/rest/v1/rpc/erp_persistir_lote')
        );
        await page.evaluate(async (dniPrueba) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está habilitada la prueba autenticada de carnet QA.');
          return api.forzarGeneracionCarnetQA(dniPrueba);
        }, dni);
        await rpcPendiente;
        await expect(cerrarCarnet).toBeHidden();
        liberarRpc?.();
        await expect(cerrarCarnet).toBeVisible({ timeout: 15000 });

        const tokenQR = await page.evaluate(async (dniPrueba) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está habilitada la consulta autenticada de carnet QA.');
          return api.consultarTokenCarnetQA(dniPrueba);
        }, dni);
        if (!tokenQR) throw new Error('Supabase no persistió el token QR del alumno temporal.');
        expect(tokenQR).toMatch(/^[a-z0-9]{16}$/);

        // El endpoint público solo debe exponer los campos deliberados del carnet.
        const accesoPublico = await page.evaluate(async (tokenValido) => {
          const config = (window as unknown as {
            __ERP_CONFIG__?: { supabaseUrl: string; supabaseKey: string };
          }).__ERP_CONFIG__;
          if (!config) throw new Error('No se cargó la configuración pública de Supabase QA.');
          const endpoint = config.supabaseUrl.replace(/\/+$/, '');
          const headers = {
            apikey: config.supabaseKey,
            Authorization: 'Bearer ' + config.supabaseKey,
            'Content-Type': 'application/json',
          };
          const consultarCarnet = async (t: string) => {
            const response = await fetch(endpoint + '/rest/v1/rpc/carnet_publico', {
              method: 'POST', headers, body: JSON.stringify({ t }),
            });
            return { status: response.status, rows: await response.json() };
          };
          const tokenInexistente = Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            (b) => (b % 36).toString(36),
          ).join('');
          const [valido, invalido, malformado, directorio] = await Promise.all([
            consultarCarnet(tokenValido),
            consultarCarnet(tokenInexistente),
            consultarCarnet('token-corto'),
            fetch(endpoint + '/rest/v1/alumnos?select=id,nombres&limit=1', {
              headers: { apikey: config.supabaseKey, Authorization: 'Bearer ' + config.supabaseKey },
            }).then(async (response) => ({ status: response.status, rows: await response.json().catch(() => null) })),
          ]);
          return { valido, invalido, malformado, directorio };
        }, tokenQR);
        expect(accesoPublico.valido.status).toBe(200);
        expect(accesoPublico.valido.rows).toHaveLength(1);
        expect(accesoPublico.valido.rows[0]).toMatchObject({
          nombres: 'QA',
          apellidos: 'Persistencia',
          estado: 'Activo',
        });
        expect(Object.keys(accesoPublico.valido.rows[0]).sort()).toEqual([
          'apellidos', 'categoria', 'codigo', 'deporte', 'estado', 'foto', 'nombres', 'sede',
        ]);
        expect(accesoPublico.invalido.status).toBe(200);
        expect(accesoPublico.invalido.rows).toEqual([]);
        expect(accesoPublico.malformado.status).toBe(200);
        expect(accesoPublico.malformado.rows).toEqual([]);
        expect([401, 403]).toContain(accesoPublico.directorio.status);

        await cerrarCarnet.click();
      } finally {
        liberarRpc?.();
        await page.unroute(rpcPath);
      }
    } finally {
      const limpieza = await page.evaluate(async (dniPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de matrícula QA');
        return api.cleanupMatricula(dniPrueba);
      }, dni);
      expect(limpieza.removed).toBeTruthy();
      // Guardar una matrícula con pago abre el comprobante; cerrarlo evita
      // que el diálogo bloquee las pruebas seriales siguientes.
      const cerrarComprobante = page.getByRole('button', { name: 'Cerrar', exact: true });
      if (await cerrarComprobante.isVisible().catch(() => false)) {
        await cerrarComprobante.click();
      }
    }
  });


  test('Persistir y recuperar el ingreso de matrícula y su distribución en Caja desde Supabase QA', { tag: '@matriculas' }, async () => {
    const id = 'QA-PERSIST-CAJA-' + randomUUID();
    type Tramo = { destino: string; cuota: number; monto: number };
    type Resultado = {
      database: { id: string; detalle: string; monto: string | number; origen: string };
      restored: { id: string; d: string; m: string | number; k: string };
      allocation: Tramo[];
    };
    type HerramientaQA = {
      roundTripCaja: (id: string) => Promise<Resultado>;
      cleanupCaja: (id: string) => Promise<{ removed: boolean }>;
    };
    try {
      const resultado = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('La prueba de Caja no está habilitada en este proyecto Supabase QA');
        return api.roundTripCaja(idPrueba);
      }, id);

      expect(resultado.database.id).toBe(id);
      expect(resultado.database.detalle).toBe('QA-ABONO');
      expect(Number(resultado.database.monto)).toBe(230);
      expect(resultado.database.origen).toContain('matricula:QA-ABONO|aplicacion:');
      expect(resultado.restored.id).toBe(id);
      expect(resultado.restored.d).toBe('QA-ABONO');
      expect(Number(resultado.restored.m)).toBe(230);
      expect(resultado.restored.k).toBe(resultado.database.origen);
      expect(resultado.allocation).toEqual([
        { destino: 'Matrícula', cuota: 0, monto: 50 },
        { destino: 'Cuota', cuota: 1, monto: 90 },
        { destino: 'Cuota', cuota: 2, monto: 90 },
      ]);
      const encoded = resultado.database.origen.split('|aplicacion:')[1];
      expect(JSON.parse(decodeURIComponent(encoded))).toEqual(resultado.allocation);
    } finally {
      const limpieza = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de movimientos QA');
        return api.cleanupCaja(idPrueba);
      }, id);
      expect(limpieza.removed).toBeTruthy();
    }
  });

  test('Bloquear modificaciones directas de movimientos ya registrados en Caja', { tag: '@matriculas' }, async () => {
    const id = 'QA-PERSIST-CAJA-' + randomUUID();
    type Contexto = { url: string; apikey: string; accessToken: string };
    type HerramientaQA = {
      roundTripCaja: (id: string) => Promise<unknown>;
      cleanupCaja: (id: string) => Promise<{ removed: boolean }>;
      obtenerContextoRpcQA: () => Contexto;
    };
    try {
      await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitada la preparación de Caja QA.');
        return api.roundTripCaja(idPrueba);
      }, id);

      const contexto = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitado el contexto de sesión QA.');
        return api.obtenerContextoRpcQA();
      });
      const ruta = contexto.url + '/rest/v1/caja_movimientos?id=eq.' + encodeURIComponent(id);
      const headers = {
        apikey: contexto.apikey,
        Authorization: 'Bearer ' + contexto.accessToken,
        Prefer: 'return=minimal',
      };
      const respuesta = await page.request.patch(ruta, {
        data: { monto: 231 },
        timeout: 15000,
        headers,
      });
      expect(respuesta.status()).toBe(400);
      expect(await respuesta.json()).toMatchObject({ code: '23514', message: expect.stringMatching(/inmutables|reversión/i) });

      const verificacion = await page.request.get(ruta + '&select=id,monto', { headers, timeout: 15000 });
      expect(verificacion.status()).toBe(200);
      const filas = await verificacion.json();
      expect(filas).toHaveLength(1);
      expect(Number(filas[0].monto)).toBe(230);
    } finally {
      const limpieza = await page.evaluate(async (idPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de Caja QA.');
        return api.cleanupCaja(idPrueba);
      }, id);
      expect(limpieza.removed).toBeTruthy();
    }
  });

  test('Persistir y recuperar monto_abonado y saldo_pendiente mediante el ERP y Supabase QA', { tag: '@matriculas' }, async () => {
    test.setTimeout(60000);
    const dni = String(randomInt(10_000_000, 99_999_999));
    type HerramientaQA = {
      obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string };
      cleanupMatricula: (dni: string) => Promise<{ removed: boolean }>;
    };
    let falloPrincipal: unknown;
    try {
      // Restablecer la vista antes de preparar el fixture independiente.
      await page.goto(url!, { waitUntil: 'domcontentloaded', timeout: 12000 });
      await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 12000 });
      await irDirectorio();
      await page.getByRole('button', { name: /Nueva matrícula/i }).click();
      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nom').fill('QA');
      await page.locator('#m_ape').fill('Persistencia');
      await page.locator('#m_dni').fill(dni);
      await page.locator('#m_nac').fill('2014-06-15');
      await page.locator('#m_sex').selectOption('M');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_mod').selectOption('Formativo');
      await page.locator('#m_con').selectOption('Ninguna');
      await page.locator('#m_est').selectOption('Activo');
      await page.locator('#m_dep').selectOption('DEP-FUT');
      await page.locator('#m_sed').selectOption('SED-CSJ');
      await page.locator('#m_hor').selectOption('HOR-0001');
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_cm').fill('50');
      await page.locator('#m_cmen').fill('90');
      await page.locator('#m_mes').fill('1');
      await page.locator('#m_pag').fill('100');
      await test.step('Confirmar escritura real de la matrícula', guardarMatriculaConfirmada);
      await expect(page.locator('#toast')).toContainText('Matrícula guardada');
      await expect(page.locator('#mod button[data-f="cl"]')).toBeVisible();
      await cerrarDialogoResidual();

      const contexto = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        return api.obtenerContextoRpcQA();
      });
      const headers = { apikey: contexto.apikey, Authorization: 'Bearer ' + contexto.accessToken };
      const alumno = await page.request.get(contexto.url + '/rest/v1/alumnos?select=id&dni=eq.' + dni, { headers, timeout: 12000 });
      expect(alumno.status()).toBe(200);
      const alumnos = await alumno.json();
      expect(alumnos).toHaveLength(1);
      const cuota = await page.request.get(contexto.url + '/rest/v1/cronograma_cuotas?alumno_id=eq.' + alumnos[0].id, { headers, timeout: 12000 });
      expect(cuota.status()).toBe(200);
      const filas = await cuota.json();
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ estado: 'Parcial' });
      expect([Number(filas[0].monto), Number(filas[0].monto_abonado), Number(filas[0].saldo_pendiente)]).toEqual([90, 50, 40]);

      await test.step('Volver a cargar el lote persistido y abrir la ficha', async () => {
        await page.goto(url!, { waitUntil: 'domcontentloaded', timeout: 12000 });
        await expect(page.getByText('Alumnos activos')).toBeVisible({ timeout: 12000 });
        await irDirectorio();
      });
      await page.locator('#dt tr').filter({ hasText: dni }).getByRole('button', { name: 'Abrir', exact: true }).click({ timeout: 10000 });
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      const fila = page.locator('#cron_t table tr').nth(1);
      await expect(fila.locator('td').nth(2)).toContainText('90');
      await expect(fila.locator('td').nth(3)).toContainText('50');
      await expect(fila.locator('td').nth(4)).toContainText('40');
      await expect(fila.locator('td').nth(5)).toHaveText('Parcial');
    } catch (error) {
      falloPrincipal = error;
      throw error;
    } finally {
      const limpieza = page.evaluate(async (dniPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        return api.cleanupMatricula(dniPrueba);
      }, dni);
      if (!falloPrincipal) {
        expect((await limpieza).removed).toBeTruthy();
      } else {
        await limpieza.catch((error) => console.error('También falló la limpieza de la matrícula temporal:', error));
      }
    }
  });


  test('Rechazar matrícula con horario de otra sede o deporte antes de persistir', { tag: '@matriculas' }, async () => {
    await page.getByText('Matrículas y Alumnos', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Matrículas y Alumnos', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

    await page.locator('[data-f=matPaso][data-i="1"]').click();
    await page.locator('#m_nom').fill('QA');
    await page.locator('#m_ape').fill('Prueba de integridad');
    await page.locator('#m_nac').fill('2012-01-15');
    await page.locator('#m_sex').selectOption('M');
    await page.locator('[data-f=matPaso][data-i="2"]').click();
    await page.locator('#m_mod').selectOption('Formativo');
    await page.locator('#m_con').selectOption('Ninguna');
    await page.locator('#m_est').selectOption('Activo');
    await page.locator('#m_dep').selectOption('DEP-FUT');
    await page.locator('#m_sed').selectOption('SED-CSJ');

    // HOR-0002 existe en QA, pero pertenece a SED-EST / DEP-VOL.
    // Se inyecta como opción para simular una selección manipulada del navegador.
    await page.locator('#m_hor').evaluate((node) => {
      (node as HTMLSelectElement).add(new Option('QA: horario incompatible', 'HOR-0002'));
    });
    await page.locator('#m_hor').selectOption('HOR-0002');

    let intentoDeEscritura = false;
    const bloquearEscritura = async (route: import('@playwright/test').Route) => {
      if (route.request().method() !== 'GET') {
        intentoDeEscritura = true;
        await route.abort();
      } else {
        await route.continue();
      }
    };
    await page.route('**/rest/v1/alumnos**', bloquearEscritura);
    try {
      await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('El horario seleccionado no corresponde');
      expect(intentoDeEscritura, 'La validación debe bloquear la operación antes de llamar a Supabase').toBeFalsy();
    } finally {
      await page.unroute('**/rest/v1/alumnos**', bloquearEscritura);
    }

    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    // Cancelar la ficha vuelve al directorio, no al panel de Matrículas.
    await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
  });



  test('Persistir dos abonos sucesivos y una reducción con reversión vinculada en Caja QA', { tag: '@matriculas' }, async () => {
    test.setTimeout(120000);
    const dni = String(randomInt(10_000_000, 99_999_999));
    type Contexto = { url: string; apikey: string; accessToken: string };
    type HerramientaQA = {
      obtenerContextoRpcQA: () => Contexto;
      cleanupMatricula: (dni: string) => Promise<{ removed: boolean }>;
    };
    const cerrarRecibo = async () => {
      const recibo = page.locator('#mod');
      await expect(recibo).toBeVisible({ timeout: 10000 });
      await recibo.locator('button[data-f="cl"]').click();
      await expect(recibo).toBeHidden();
    };
    try {
      // Recuperar de forma segura el único fixture temporal que quedó de la ejecución
      // interrumpida anterior; el helper exige marcas QA exactas y rol ADM.
      console.log('[QA-MATRICULA-ABONOS] inicio limpieza de fixtures anteriores');
      for (const dniAnterior of ['82429610', '11226060', '78094439', '30305196']) {
        await page.evaluate(async (d) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está disponible la limpieza de fixtures QA.');
          return api.cleanupMatricula(d);
        }, dniAnterior);
      }
      console.log('[QA-MATRICULA-ABONOS] limpieza previa completada');
      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Nueva matrícula/i }).click();
      await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
      console.log('[QA-MATRICULA-ABONOS] formulario nuevo visible');

      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nom').fill('QA');
      await page.locator('#m_ape').fill('Persistencia');
      await page.locator('#m_dni').fill(dni);
      await page.locator('#m_sex').selectOption('M');
      await page.locator('#m_nac').fill('2014-06-15');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_mod').selectOption('Formativo');
      await page.locator('#m_con').selectOption('Ninguna');
      await page.locator('#m_est').selectOption('Activo');
      await page.locator('#m_dep').selectOption('DEP-FUT');
      await page.locator('#m_sed').selectOption('SED-CSJ');
      await page.locator('#m_hor').selectOption('HOR-0001');
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_cm').fill('50');
      await page.locator('#m_cmen').fill('90');
      await page.locator('#m_mes').fill('2');
      await page.locator('#m_pag').fill('70');
      await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
      await expect(page.locator('#toast')).toContainText('Matrícula guardada', { timeout: 20000 });
      await cerrarRecibo();
      console.log('[QA-MATRICULA-ABONOS] primer pago S/70 confirmado y comprobante cerrado');

      // Segundo abono: el total acumulado pasa de S/70 a S/120.
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_hoy').fill('50');
      await expect(page.locator('#m_pag')).toHaveValue('120');
      await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
      await expect(page.locator('#toast')).toContainText(/Matrícula (?:actualizada|guardada)/, { timeout: 20000 });
      await cerrarRecibo();
      console.log('[QA-MATRICULA-ABONOS] segundo abono S/50 confirmado y comprobante cerrado');

      // La actualización puede conservar el formulario de edición; navegar de forma idempotente
      // al directorio antes de reabrir la ficha y reducir el acumulado.
      await irDirectorio();
      const filaReducir = page.locator('#dt table tr').filter({ hasText: dni }).first();
      await expect(filaReducir).toBeVisible();
      await filaReducir.getByRole('button', { name: 'Abrir', exact: true }).click();
      await expect(page.getByRole('heading', { name: /Ficha / })).toBeVisible();
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await expect(page.locator('#m_pag')).toHaveValue('120');

      // Reducción del acumulado de S/120 a S/90: debe crear un egreso S/30
      // asociado al ingreso más reciente, sin modificar los dos ingresos originales.
      await page.locator('#m_hoy').fill('0');
      await page.locator('#m_pag').fill('90');
      await guardarMatriculaConfirmada();
      await expect(page.locator('#toast')).toContainText(/Matrícula (?:actualizada|guardada)/, { timeout: 20000 });
      console.log('[QA-MATRICULA-ABONOS] reducción a S/90 confirmada');

      const contexto = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible el contexto de Supabase QA.');
        return api.obtenerContextoRpcQA();
      });
      const headers = {
        apikey: contexto.apikey,
        Authorization: 'Bearer ' + contexto.accessToken,
      };
      const leer = async (ruta: string) => {
        const respuesta = await page.request.get(contexto.url + '/rest/v1/' + ruta, { headers, timeout: 20000 });
        const cuerpo = await respuesta.text();
        expect(respuesta.status(), cuerpo).toBe(200);
        return JSON.parse(cuerpo);
      };
      const alumnos = await leer('alumnos?dni=eq.' + encodeURIComponent(dni) +
        '&select=id,monto_pagado,costo_matricula,costo_mensualidad,meses');
      console.log('[QA-MATRICULA-ABONOS] lecturas REST de ficha, cuotas y Caja completadas');
      expect(alumnos).toHaveLength(1);
      const id = alumnos[0].id as string;
      expect(Number(alumnos[0].monto_pagado)).toBe(90);
      expect(Number(alumnos[0].costo_matricula)).toBe(50);
      expect(Number(alumnos[0].costo_mensualidad)).toBe(90);
      expect(Number(alumnos[0].meses)).toBe(2);

      const cuotas = await leer('cronograma_cuotas?alumno_id=eq.' + encodeURIComponent(id) +
        '&select=numero_cuota,monto,monto_abonado,saldo_pendiente,estado&order=numero_cuota.asc');
      expect(cuotas).toHaveLength(2);
      expect(Number(cuotas[0].monto_abonado)).toBe(40);
      expect(Number(cuotas[0].saldo_pendiente)).toBe(50);
      expect(cuotas[0].estado).toBe('Parcial');
      expect(Number(cuotas[1].monto_abonado)).toBe(0);
      expect(Number(cuotas[1].saldo_pendiente)).toBe(90);
      expect(cuotas[1].estado).toBe('Pendiente');

      const caja = await leer('caja_movimientos?detalle=eq.' + encodeURIComponent(id) +
        '&select=id,tipo,concepto,monto,origen');
      const ingresos = caja.filter((x: { tipo: string }) => x.tipo === 'I');
      const egresos = caja.filter((x: { tipo: string }) => x.tipo === 'E');
      expect(ingresos).toHaveLength(2);
      expect(egresos).toHaveLength(1);
      expect(ingresos.map((x: { monto: string | number }) => Number(x.monto)).sort((a: number,b: number) => a-b))
        .toEqual([50, 70]);
      expect(Number(egresos[0].monto)).toBe(30);
      expect(egresos[0].origen).toBe('reversion:' + ingresos.find((x: { monto: string | number }) =>
        Number(x.monto) === 50)!.id);
      expect(ingresos.every((x: { concepto: string }) => x.concepto === 'Matrícula / mensualidad')).toBeTruthy();
      const tramoInicial = JSON.parse(decodeURIComponent(String(ingresos.find(
        (x: { monto: string | number }) => Number(x.monto) === 70
      )!.origen).split('|aplicacion:')[1]));
      const tramoSegundo = JSON.parse(decodeURIComponent(String(ingresos.find(
        (x: { monto: string | number }) => Number(x.monto) === 50
      )!.origen).split('|aplicacion:')[1]));
      expect(tramoInicial).toEqual([
        { destino: 'Matrícula', cuota: 0, monto: 50 },
        { destino: 'Cuota', cuota: 1, monto: 20 },
      ]);
      expect(tramoSegundo).toEqual([{ destino: 'Cuota', cuota: 1, monto: 50 }]);
      expect(ingresos.reduce((sum: number, x: { monto: string | number }) => sum + Number(x.monto), 0) -
        egresos.reduce((sum: number, x: { monto: string | number }) => sum + Number(x.monto), 0)).toBe(90);

      // Recargar desde el backend y comprobar que la ficha mantiene el acumulado final.
      console.log('[QA-MATRICULA-ABONOS] conciliación financiera verificada; recargando ERP');
      await page.reload({ waitUntil: 'domcontentloaded' });
      if (await page.locator('#lu').isVisible().catch(() => false)) {
        await page.locator('#lu').fill(process.env.ERP_USER || '');
        await page.locator('#lp').fill(process.env.ERP_PASSWORD || '');
        await page.getByRole('button', { name: /Iniciar/i }).click();
      }
      await expect(page.getByRole('button', { name: 'Directorio de Alumnos', exact: true })).toBeVisible({ timeout: 20000 });
      await page.getByRole('button', { name: 'Directorio de Alumnos', exact: true }).click();
      const fila = page.locator('#dt table tr').filter({ hasText: dni }).first();
      await expect(fila).toBeVisible();
      await fila.getByRole('button', { name: 'Abrir', exact: true }).click();
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await expect(page.locator('#m_pag')).toHaveValue('90');
    } finally {
      const limpieza = await page.evaluate(async (d) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible la limpieza aislada de matrícula QA.');
        return api.cleanupMatricula(d);
      }, dni);
      expect(limpieza.removed).toBe(true);
    }
  });


  test('No mostrar éxito ni conservar matrícula si Supabase rechaza la persistencia', { tag: '@matriculas' }, async () => {
    test.setTimeout(120000);
    const dni = String(randomInt(10_000_000, 99_999_999));
    type HerramientaQA = {
      prepararIdMatricula: (dni: string) => Promise<string>;
      verificarAusenciaMatriculaQA: (dni: string) => Promise<number>;
      cleanupMatricula: (dni: string) => Promise<{ removed: boolean; id?: string }>;
      obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string };
    };
    const pullPath = '**/rest/v1/rpc/erp_obtener_lote';
    let pullStubActivo = false;
    let restaurarSnapshot: (route: import('@playwright/test').Route) => Promise<void> = async () => {};
    try {
      console.log('[QA-MATRICULA-RECHAZO] abriendo formulario');
      await irDirectorio();
      await expect(page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Nueva matrícula/i }).click();
      await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();

      await page.locator('[data-f=matPaso][data-i="1"]').click();
      await page.locator('#m_nom').fill('QA');
      await page.locator('#m_ape').fill('Fallo Persistencia');
      await page.locator('#m_dni').fill(dni);
      await page.locator('#m_sex').selectOption('M');
      await page.locator('#m_nac').fill('2014-06-15');
      await page.locator('[data-f=matPaso][data-i="2"]').click();
      await page.locator('#m_mod').selectOption('Formativo');
      await page.locator('#m_con').selectOption('Ninguna');
      await page.locator('#m_est').selectOption('Activo');
      await page.locator('#m_dep').selectOption('DEP-FUT');
      await page.locator('#m_sed').selectOption('SED-CSJ');
      await page.locator('#m_hor').selectOption('HOR-0001');
      await page.locator('[data-f=matPaso][data-i="3"]').click();
      await page.locator('#m_cm').fill('50');
      await page.locator('#m_cmen').fill('90');
      await page.locator('#m_mes').fill('2');
      await page.locator('#m_pag').fill('50');

      console.log('[QA-MATRICULA-RECHAZO] preparando ID de matrícula');
      const preparado = await page.evaluate(async (dniPrueba) => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está habilitada la preparación de matrícula QA.');
        return api.prepararIdMatricula(dniPrueba);
      }, dni);
      expect(preparado).toBe('RPC');
      console.log('[QA-MATRICULA-RECHAZO] ID preparado; capturando snapshot previo');

      const contexto = await page.evaluate(() => {
        const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
        if (!api) throw new Error('No está disponible el contexto de Supabase QA.');
        return api.obtenerContextoRpcQA();
      });
      const headers = { apikey: contexto.apikey, Authorization: 'Bearer ' + contexto.accessToken };
      const local = contexto.url === 'http://127.0.0.1:54321';
      if (!local) {
        const snapshotResponse = await page.request.post(contexto.url + '/rest/v1/rpc/erp_obtener_lote', {
          data: {}, headers, timeout: 15000,
        });
        const snapshotBody = await snapshotResponse.text();
        expect(snapshotResponse.status(), snapshotBody).toBe(200);
        const snapshotAnterior = JSON.parse(snapshotBody);
        restaurarSnapshot = async (route: import('@playwright/test').Route) => {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snapshotAnterior) });
        };
        await page.route(pullPath, restaurarSnapshot);
        pullStubActivo = true;
      }

      const rpcPath = '**/rest/v1/rpc/erp_persistir_lote';
      let intentos = 0;
      let rechazoReal = false;
      let idRechazado: string | undefined;
      const bloquear = async (route: import('@playwright/test').Route) => {
        intentos++;
        if (local) {
          // Enviar el lote real con un horario incompatible para provocar rollback en PostgreSQL.
          const data = route.request().postDataJSON();
          const alumno = data.p_payload.find((tabla: { name: string }) => tabla.name === 'alumnos').insert[0];
          idRechazado = alumno.id;
          alumno.horario_id = 'HOR-0002';
          const respuesta = await route.fetch({ postData: data, maxRetries: 0 });
          rechazoReal = respuesta.status() === 400 && (await respuesta.json()).code === '23514';
          await route.fulfill({ response: respuesta });
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'QA500', message: 'Fallo inducido de matrícula QA' }),
        });
      };
      await page.route(rpcPath, bloquear);
      try {
        await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
        await expect(page.locator('#toast')).toContainText('No se pudo guardar');
        console.log('[QA-MATRICULA-RECHAZO] rechazo mostrado en UI');
        expect(intentos).toBe(1);
        if (local) {
          expect(rechazoReal).toBe(true);
          expect(idRechazado).toMatch(/^\d{6}$/);
          for (const ruta of [
            'cronograma_cuotas?alumno_id=eq.',
            'caja_movimientos?detalle=eq.',
          ]) {
            const consulta = await page.request.get(contexto.url + '/rest/v1/' + ruta + idRechazado, { headers });
            expect(consulta.status()).toBe(200);
            expect(await consulta.json()).toEqual([]);
          }
        }
        await expect(page.locator('#toast')).not.toContainText('Matrícula guardada');

        const filas = await page.evaluate(async (dniPrueba) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está habilitada la verificación autenticada de matrícula QA.');
          return api.verificarAusenciaMatriculaQA(dniPrueba);
        }, dni);
        expect(filas).toBe(0);
        console.log('[QA-MATRICULA-RECHAZO] Supabase confirma cero filas');
        await expect(page.getByRole('heading', { name: /Nueva matrícula/i })).toBeVisible();
      } finally {
        await page.unroute(rpcPath, bloquear);
      }
    } finally {
      console.log('[QA-MATRICULA-RECHAZO] iniciando limpieza final');
      try {
        const limpieza = await page.evaluate(async (dniPrueba) => {
          const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: HerramientaQA }).__ERP_QA_PERSISTENCIA__;
          if (!api) throw new Error('No está disponible la limpieza aislada de matrícula QA.');
          return api.cleanupMatricula(dniPrueba);
        }, dni);
        expect(limpieza.removed).toBeTruthy();
      } finally {
        if (pullStubActivo) await page.unroute(pullPath, restaurarSnapshot);
      }
    }
  });


  // Se ejecuta al final: una latencia transitoria de la RPC no debe impedir
  // que se ejecuten antes las pruebas financieras de matrícula y Caja.
  test('Rechazar actualizaciones de alumnos desde clientes sin snapshot financiero', { tag: '@matriculas' }, async () => {
    test.setTimeout(120000);
    type ContextoSnapshotQA = {
      obtenerContextoRpcQA: () => { url: string; apikey: string; accessToken: string };
    };
    const contexto = await page.evaluate(() => {
      const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: ContextoSnapshotQA }).__ERP_QA_PERSISTENCIA__;
      if (!api) throw new Error('No está habilitada la prueba de snapshot financiero QA.');
      return api.obtenerContextoRpcQA();
    });
    const alumnoSnapshotResponse = await page.request.get(
      contexto.url + '/rest/v1/alumnos?select=*&limit=1',
      { headers: { apikey: contexto.apikey, Authorization: 'Bearer ' + contexto.accessToken } },
    );
    expect(alumnoSnapshotResponse.status()).toBe(200);
    const [alumnoSnapshot] = await alumnoSnapshotResponse.json() as Array<Record<string, unknown>>;
    expect(alumnoSnapshot).toBeTruthy();
    const payload = {
      p_payload: [{
        name: 'alumnos',
        insert: [],
        update: [{ ...alumnoSnapshot }],
        delete: [],
      }],
    };
    let respuesta: import('@playwright/test').APIResponse | null = null;
    let ultimoError: unknown = null;
    let ultimoEstado = 0;
    let ultimoDetalle = '';
    // APIRequestContext evita el AbortController/CORS del navegador. La RPC
    // rechaza este payload antes de escribir; Supabase QA puede presentar latencia
    // transitoria, por lo que se permiten tres ventanas de 30 s solo para transporte/5xx.
    for (let intento = 1; intento <= 3; intento++) {
      try {
        respuesta = await page.request.post(
          contexto.url + '/rest/v1/rpc/erp_persistir_lote',
          {
            data: payload,
            timeout: 30000,
            headers: {
              apikey: contexto.apikey,
              Authorization: 'Bearer ' + contexto.accessToken,
              Prefer: 'return=minimal',
            },
          },
        );
        ultimoEstado = respuesta.status();
        ultimoDetalle = await respuesta.text();
        if (![502, 503, 504].includes(ultimoEstado) || intento === 3) break;
        respuesta = null;
      } catch (error) {
        ultimoError = error;
        if (intento === 3) break;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 500 * 2 ** (intento - 1))));
    }
    if (!respuesta) {
      throw new Error('La RPC de snapshot no respondió de forma estable tras 3 intentos. ' +
        'Último HTTP: ' + ultimoEstado + '. Detalle: ' + ultimoDetalle +
        '. Error de transporte: ' + String(ultimoError));
    }
    expect(respuesta.status(), 'Respuesta de la RPC de snapshot: ' + ultimoDetalle).toBe(409);
    expect(JSON.parse(ultimoDetalle)).toMatchObject({
      code: 'PT409',
      message: expect.stringContaining('desactualizada'),
    });
  });
});
