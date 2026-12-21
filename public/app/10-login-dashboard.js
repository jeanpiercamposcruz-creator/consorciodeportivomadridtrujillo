/* [ERP 10/18] 10-login-dashboard.js — Login, render principal, dashboard y gráficos (secciones 13-14). Código sin cambios respecto a script.js (líneas 2053-2271). */
/* ==================================================================
   13. LOGIN Y RENDER PRINCIPAL
   ================================================================== */
function login() {
  return `<main class=login><section class=card><img src="${LOGO}" alt="Consorcio Deportivo Madrid Trujillo" class=lg><h2 class=lgh>Bienvenido</h2><p class="mu lgs">Ingresa tus credenciales para continuar</p><div class="fg fg--single">${fl("Usuario", "<input id=lu autocomplete=username autofocus>")}${fl("Contraseña", '<div class=pw><input id=lp type=password autocomplete=current-password data-kd=enterLogin><button type=button class=eye aria-label="Mostrar u ocultar contraseña" data-f=eye><svg width=22 height=22 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx=12 cy=12 r=3 /><path id=sl d="M3 3l18 18"/></svg></button></div>')}</div><div class=lgolv><button type=button class=lnk data-f=recuperar>¿Olvidaste tu contraseña?</button></div><button id=lb class=lgbtn data-f=doLogin>Iniciar sesión</button></section><div id=ball class=ball><svg viewBox="0 0 100 100" aria-label="Cargando"><defs><radialGradient id="bgr" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#e3e7ea"/><stop offset="1" stop-color="#aab2b9"/></radialGradient><clipPath id="bcl"><circle cx="50" cy="50" r="46"/></clipPath></defs><circle cx="50" cy="50" r="46" fill="url(#bgr)"/><g clip-path="url(#bcl)" fill="#1f252b" stroke="#1f252b" stroke-width="1.4" stroke-linejoin="round"><polygon points="50.0,37.0 62.4,46.0 57.6,60.5 42.4,60.5 37.6,46.0"/><polygon points="50.0,18.0 37.6,9.0 42.4,-5.5 57.6,-5.5 62.4,9.0"/><polygon points="80.4,40.1 85.2,25.6 100.4,25.6 105.2,40.1 92.8,49.1"/><polygon points="68.8,75.9 84.1,75.9 88.8,90.4 76.5,99.4 64.1,90.4"/><polygon points="31.2,75.9 35.9,90.4 23.5,99.4 11.2,90.4 15.9,75.9"/><polygon points="19.6,40.1 7.2,49.1 -5.2,40.1 -0.4,25.6 14.8,25.6"/><path fill="none" d="M50.0 37.0L50.0 18.0M62.4 46.0L80.4 40.1M57.6 60.5L68.8 75.9M42.4 60.5L31.2 75.9M37.6 46.0L19.6 40.1M37.6 9.0L92.8 49.1M85.2 25.6L64.1 90.4M84.1 75.9L15.9 75.9M35.9 90.4L14.8 25.6M7.2 49.1L62.4 9.0"/></g><ellipse cx="36" cy="30" rx="16" ry="9" fill="#fff" opacity=".35" transform="rotate(-30 36 30)"/><circle cx="50" cy="50" r="46" fill="none" stroke="#8d969e" stroke-width="1.5"/></svg><span>Autenticando...</span></div></main>`;
}
/* Bloqueo progresivo por intentos fallidos: cada 3 errores, 20 s, luego 1 min y desde el tercer bloqueo 5 min (tope).
   shortcut: vive en el navegador (disuade, no protege); la barrera real es el límite de intentos de Supabase Auth. */
const LK_ESPERA = [20, 60, 300];
const lkGet = () => { try { return JSON.parse(localStorage.getItem("cdmt_lk")) || { n: 0, hasta: 0 }; } catch (_) { return { n: 0, hasta: 0 }; } };
const lkRestante = () => Math.max(0, Math.ceil((lkGet().hasta - Date.now()) / 1000));
const lkLimpia = () => { try { localStorage.removeItem("cdmt_lk"); } catch (_) {} };
function lkFalla() {
  const k = lkGet(), n = k.n + 1;
  const hasta = n % 3 === 0 ? Date.now() + LK_ESPERA[Math.min(n / 3, LK_ESPERA.length) - 1] * 1000 : k.hasta;
  try { localStorage.setItem("cdmt_lk", JSON.stringify({ n, hasta })); } catch (_) {}
}
const lkTexto = (seg) => (seg >= 60 ? Math.ceil(seg / 60) + " min" : seg + " s");
function lkBoton() {
  const b = $("#lb"); if (!b) return;
  const seg = lkRestante();
  b.disabled = seg > 0;
  b.textContent = seg > 0 ? "Espera " + lkTexto(seg) : "Iniciar sesión";
  if (seg > 0) setTimeout(lkBoton, 1000);
}
function eye() {
  const p = $("#lp"),
    h = p.type === "password";
  p.type = h ? "text" : "password";
  $("#sl").classList.toggle("u-hidden", h);
}
async function doLogin() {
  const b = $("#lb"),
    l = $("#ball");
  if (BOOTING) return toast("Se está comprobando la sesión anterior. Espera un momento.");
  if (lkRestante()) return toast("Demasiados intentos. Espera " + lkTexto(lkRestante()) + " para volver a intentar.");
  if (b.disabled) return;
  b.disabled = true;
  b.textContent = "Verificando...";
  l.classList.add("on");
  await doLogin2();
  if ($("#lb")) {
    b.disabled = false;
    b.textContent = "Iniciar sesión";
    l.classList.remove("on");
    lkBoton();
  }
}
async function doLogin2() {
  if (KEY.startsWith("PEGA"))
    return toast("Falta pegar la clave pública de Supabase en el archivo");
  // Capturar la contraseña y retirarla inmediatamente del DOM para que
  // no permanezca visible en pantalla ni en snapshots/traces tras el intento.
  const credenciales = { email: v("lu").toLowerCase(), password: $("#lp").value };
  $("#lp").value = "";
  try {
    await auth(credenciales, "password");
    lkLimpia();
  } catch (e) {
    console.error("login", e);
    if (e && (e.st === 400 || e.st === 401) && e.c !== "email_not_confirmed") lkFalla();
    return toast(
      !e || !e.st
        ? "No se pudo conectar con Supabase. Revisa tu internet o si el proyecto está pausado."
        : e.c === "email_not_confirmed" || /not confirmed/i.test(e.m)
          ? "El correo de este usuario no está confirmado en Supabase."
          : /api key|apikey/i.test(e.m)
            ? "La clave pública de Supabase en el archivo es incorrecta."
            : e.st === 400 || e.st === 401
              ? "Usuario o contraseña incorrectos."
              : "Error " + e.st + " al iniciar sesión: " + (e.m || ""),
    );
  }
  try {
    await sess();
  } catch (e) {
    console.error(e);
    const mensaje =
      e?.status >= 500 || /Failed to fetch|network|timed out|No se pudo validar el perfil/i.test(e?.message || "")
        ? "No se pudo validar el perfil por un problema temporal de conexión con la base de datos. Intenta de nuevo."
        : "Este usuario no tiene permiso para entrar al sistema.";
    // Auth puede emitir tokens antes de que PostgREST valide el perfil.
    // Si la validación falla, revocar/limpiar esa sesión parcial evita dejar
    // credenciales residuales mientras el usuario permanece en el login.
    out();
    return toast(mensaje);
  }
  try {
    await pull();
  } catch (e) {
    console.error(e);
    // No conservar tokens de una sesión que no pudo cargar su estado inicial.
    out();
    return toast("No se pudo cargar la información del ERP. Intenta iniciar sesión de nuevo.");
  }
  R();
}
const out = () => {
  if (TK) sb("/auth/v1/logout?scope=local", { method: "POST" }).catch(() => {}); // revoca la sesión en el servidor
  if (typeof R_REAL === "function") R = R_REAL; // payRun() pudo dejar R() anulada
  PAYB = 0;
  U = null;
  TK = RT = UID = null;
  SESSION_VALIDATION = null;
  SESSION_VALIDATION_UID = null;
  SESSION_VALIDATED_UID = null;
  KS = 0;
  V = "home";
  try {
    sessionStorage.removeItem("cdmt_rt");
  } catch (e) {}
  R();
};
function R() {
  const a = DOM.app;
  if (!U) {
    NAVF = true;
    a.innerHTML = login();
    postR();
    return;
  }
  if (V === "mat" && ED && !S.alu.some((x) => x.id === ED)) {
    ED = null; // el alumno ya no existe (otro admin lo borró o un pull lo reemplazó)
    FRESH = null;
  }
  const m = M.find((x) => x[0] === V);
  if (m && !m[3].includes(U.rol)) V = "home";
  NAVF = V !== LASTV;
  a.innerHTML = `<header>${'<button class="g ib" data-f=tgSide aria-label="Mostrar u ocultar el menú lateral"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>'}<img src="${LOGO}" alt="Consorcio Deportivo Madrid Trujillo" class=hl data-f=go data-i=home><span class=sp></span><span class=mu>${esc(U.nom)}</span>${V !== "home" ? `<button class=g data-f=go data-i=home>${ico("home", 18)} Inicio</button>` : ""}<button class=g data-f=out>Salir</button></header><div class=shell>${sideHtml()}<main class="${V === "home" ? "hm" : ""}">${V === "home" ? home() : `<h2 class=h2><span class=hi>${ico(m[4], 28)}</span> ${m[1]}</h2>` + VW[V]()}</main></div>${U ? "<button class=fab data-f=go data-i=pre>PRE-REGISTRO<span id=pb>" + (PRN ? " (" + PRN + ")" : "") + "</span></button>" : ""}`;
  if (PRN === null) {
    PRN = 0;
    contarPre();
  }
  if (V === "mat") {
    FOTO = ED ? (S.alu.find((x) => x.id === ED) || {}).foto || "" : "";
    upHor();
    cronRender();
  }
  postR();
}
/* ==================================================================
   14. DASHBOARD Y GRÁFICOS
   ================================================================== */
const MS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
let CS = { u: null, m: null, r: 6, v: "d", mo: today().slice(0, 7) };
const PLANILLA_UTILIDAD = Object.create(null), PLANILLA_UTILIDAD_PENDIENTE = new Set(), PLANILLA_UTILIDAD_ERROR = new Set(), PLANILLA_UTILIDAD_REVISION = new Map();
function cargarPlanillasUtilidad(meses) {
  const faltantes = meses.filter((m) => (!(m in PLANILLA_UTILIDAD) || PLANILLA_UTILIDAD[m] === null) && !PLANILLA_UTILIDAD_PENDIENTE.has(m) && !PLANILLA_UTILIDAD_ERROR.has(m));
  if (!faltantes.length || U?.rol !== "ADM") return;
  for (const mes of faltantes) { PLANILLA_UTILIDAD_PENDIENTE.add(mes); PLANILLA_UTILIDAD_ERROR.delete(mes); PLANILLA_UTILIDAD_REVISION.set(mes, (PLANILLA_UTILIDAD_REVISION.get(mes) || 0) + 1); }
  Promise.all(faltantes.map(async (mes) => {
    const revision = PLANILLA_UTILIDAD_REVISION.get(mes);
    try {
      const r = await sb("/rest/v1/rpc/erp_dashboard_planillas", {
        method: "POST", body: JSON.stringify({ p_mes: mes + "-01" }),
      });
      const data = await r.json();
      const devengoSedes = Array.isArray(data.devengo_sedes) ? data.devengo_sedes : [];
      const devengoSedesCentimos = devengoSedes.reduce((total, x) => total + Math.round(Number(x.monto) * 100), 0);
      if (!r.ok || data.devengo === null || !Number.isFinite(Number(data.devengo)) || !Array.isArray(data.devengo_sedes)
        || !Array.isArray(data.asistencias_formalizadas)
        || devengoSedes.some((x) => !x?.sede_id || !Number.isFinite(Number(x.monto)))
        || new Set(devengoSedes.map((x) => x.sede_id)).size !== devengoSedes.length
        || devengoSedesCentimos !== Math.round(Number(data.devengo) * 100)) throw new Error("Respuesta financiera incompleta o no conciliada");
      if (PLANILLA_UTILIDAD_REVISION.get(mes) === revision) PLANILLA_UTILIDAD[mes] = { devengo: Number(data.devengo), asistenciasFormalizadas: new Set(data.asistencias_formalizadas),
        devengoSedes: new Map(devengoSedes.map((x) => [x.sede_id, Number(x.monto)])) };
    } catch { if (PLANILLA_UTILIDAD_REVISION.get(mes) === revision) { PLANILLA_UTILIDAD[mes] = null; PLANILLA_UTILIDAD_ERROR.add(mes); } }
    finally { if (PLANILLA_UTILIDAD_REVISION.get(mes) === revision) PLANILLA_UTILIDAD_PENDIENTE.delete(mes); }
  })).then(() => {
    if ($("#ch")) rc();
    if (V === "ger") R();
  });
}
async function refrescarCachePlanillasUtilidad(meses) {
  const unicos = [...new Set((meses || []).filter((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "")))];
  if (!unicos.length || U?.rol !== "ADM") return;
  for (const mes of unicos) {
    delete PLANILLA_UTILIDAD[mes];
    PLANILLA_UTILIDAD_ERROR.delete(mes);
    PLANILLA_UTILIDAD_PENDIENTE.delete(mes);
    PLANILLA_UTILIDAD_REVISION.set(mes, (PLANILLA_UTILIDAD_REVISION.get(mes) || 0) + 1);
  }
  cargarPlanillasUtilidad(unicos);
  const limite = Date.now() + 15000;
  while (unicos.some((mes) => PLANILLA_UTILIDAD_PENDIENTE.has(mes)) && Date.now() < limite) {
    await new Promise((resolver) => setTimeout(resolver, 20));
  }
  if (unicos.some((mes) => PLANILLA_UTILIDAD_PENDIENTE.has(mes))) throw new Error("El Dashboard no terminó de actualizar la caché financiera.");
  if (unicos.some((mes) => PLANILLA_UTILIDAD_ERROR.has(mes))) throw new Error("No se pudo actualizar la caché financiera de planillas.");
  if (V === "ger") R();
  if ($("#ch")) rc();
}
/* Usa los periodos contractuales para reconstruir alquileres históricos.
   Si una sede nunca tuvo contratos registrados, conserva su costo legado. */
const alquilerMes = (mes) => {
  const [anio, numeroMes] = mes.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(anio, numeroMes, 0)).getUTCDate();
  const inicio = mes + "-01";
  const fin = mes + "-" + String(ultimoDia).padStart(2, "0");
  const mesActual = today().slice(0, 7);
  return S.sedes.reduce((total, sede) => {
    const historial = S.contratos.filter((contrato) => contrato.sede === sede.id);
    if (!historial.length) return total + (+sede.costo || 0);
    const contrato = historial
      .filter((c) => c.ini <= fin && c.fin >= inicio && (mes <= mesActual || c.vig === true))
      .sort((a, b) => String(b.ini).localeCompare(String(a.ini)))[0];
    return total + (contrato ? (+contrato.monto || 0) : 0);
  }, 0);
};
const estimacionPlanillaActual = (mes, asistenciasFormalizadas = new Set()) => S.asis
  .filter((x) => x.t === "P" && x.ok && x.f.startsWith(mes) && x.f <= today() && !asistenciasFormalizadas.has(x._id))
  .reduce((t, x) => {
    const h = S.hor.find((h) => h.id === x.h), p = S.personal.find((p) => p.id === x.ref);
    return h && p ? t + hrs(h) * p.precio : t;
  }, 0);
const uMes = (m) => {
  const c = cajaParaUtilidad().filter((x) => x.f?.startsWith(m)),
    ing = c.filter((x) => x.t === "I").reduce((t, x) => t + x.m, 0),
    // Alquiler y planilla se descuentan por separado abajo; excluirlos evita duplicar egresos.
    eg = c
      .filter((x) => x.t === "E" && !gastoCalculadoCaja(x.c))
      .reduce((t, x) => t + x.m, 0),
    // Una venta anulada no debe seguir restando su costo de confección a la utilidad.
    kc = S.kits.filter((k) => k.est !== "Anulada" && k.f.startsWith(m)).reduce((t, k) => t + k.c, 0),
    // Combina el devengo congelado de entrenadores formalizados con la
    // estimación legacy de los demás, sin que una vigencia suprima sus horas.
    pl = U?.rol === "ADM"
      ? (PLANILLA_UTILIDAD[m]
        ? PLANILLA_UTILIDAD[m].devengo + estimacionPlanillaActual(m, PLANILLA_UTILIDAD[m].asistenciasFormalizadas)
        : estimacionPlanillaActual(m))
      : 0,
    al = alquilerMes(m);
  return { ing, u: ing - eg - kc - pl - al };
};
const bars = (d, k) => {
  const W = 600,
    H = 190,
    pm = Math.max(0, ...d.map((x) => x.v)),
    mn = Math.min(0, ...d.map((x) => x.v)),
    rg = pm - mn || 1,
    z = 15 + (pm / rg) * (H - 30),
    w = W / d.length;
  return (
    `<svg viewBox="0 0 ${W} ${H + 22}" width="100%" role="img"><line x1="0" x2="${W}" y1="${z}" y2="${z}" stroke="var(--bd)"/>` +
    d
      .map((x, i) => {
        const h = (Math.abs(x.v) / rg) * (H - 30),
          y = x.v >= 0 ? z - h : z;
        return `<g data-f=chSel data-i=${k} data-j=${i} class="u-pointer"><rect x="${i * w + w * 0.14}" y="${y}" width="${w * 0.72}" height="${Math.max(h, 2)}" rx="3" fill="${x.v < 0 ? "var(--rd)" : "var(--ac)"}" opacity="${CS[k] === i ? 1 : 0.72}" class="${NAVF ? "gb" + (x.v < 0 ? " neg" : "") : ""}" data-dx=${i}><title>${esc(x.n)}: ${esc(x.t)}</title></rect><text x="${i * w + w / 2}" y="${H + 15}" text-anchor="middle" font-size="11" fill="var(--mu)">${esc(x.l)}</text></g>`;
      })
      .join("") +
    "</svg>"
  );
};
const chSel = (k, i) => {
    CS[k] = CS[k] === i ? null : i;
    rc();
  },
  rc = (a) => {
    NAVF = !!a;
    $("#ch").innerHTML = charts();
    applyDynamicStyles($("#ch"));
  };
function charts() {
  const n = new Date(),
    ud = [...Array(CS.r)].map((_, j) => {
      const d = new Date(n.getFullYear(), n.getMonth() - (CS.r - 1 - j), 1),
        r = uMes(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
      return {
        l: MS[d.getMonth()],
        n: MS[d.getMonth()] + " " + d.getFullYear(),
        v: r.u,
        t: money(r.u),
        ing: r.ing,
      };
    });
  cargarPlanillasUtilidad([...Array(CS.r)].map((_, j) => {
    const d = new Date(n.getFullYear(), n.getMonth() - (CS.r - 1 - j), 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }));
  let md;
  if (CS.v === "d") {
    const [y, m] = CS.mo.split("-").map(Number),
      nd = new Date(y, m, 0).getDate();
    md = [...Array(nd)].map((_, i) => {
      const c = S.alu.filter(
        (a) => a.fecha === `${CS.mo}-${String(i + 1).padStart(2, "0")}`,
      ).length;
      return {
        l: nd > 16 && i % 2 ? "" : String(i + 1),
        v: c,
        t: c + " matrículas",
        n: "Día " + (i + 1),
      };
    });
  } else
    md = MS.map((x, i) => {
      const c = S.alu.filter((a) =>
        a.fecha.startsWith(`${Y}-${String(i + 1).padStart(2, "0")}`),
      ).length;
      return { l: x, v: c, t: c + " matrículas", n: x + " " + Y };
    });
  const mx = md.reduce((a, b) => (b.v > a.v ? b : a), md[0]),
    su = ud[CS.u],
    sm = md[CS.m];
  return `<div class=g2><div class=card><div class="row u-m-0-0-8"><h3 class="u-m-0 u-flex-1">Utilidad neta por mes</h3><select data-ch=csR>${o(
    [
      [6, "Últimos 6 meses"],
      [12, "Últimos 12 meses"],
    ],
    CS.r,
  )}</select></div>${bars(ud, "u")}<p class=mu>${su ? `<b>${esc(su.n)}</b>: utilidad ${esc(su.t)} con ingresos de ${money(su.ing)}.` : "Toca una barra para ver el detalle. Incluye el alquiler mensual de todas las sedes."}</p></div><div class=card><div class="row u-m-0-0-8"><h3 class="u-m-0 u-flex-1">Tendencia de matrículas</h3><select data-ch=csV>${o(
    [
      ["d", "Por día"],
      ["m", "Por mes"],
    ],
    CS.v,
  )}</select>${CS.v === "d" ? `<input type="month" value="${CS.mo}" data-ch=csMo>` : ""}</div>${bars(md, "m")}<p class=mu>${sm ? `<b>${esc(sm.n)}</b>: ${esc(sm.t)}.` : mx.v ? `Mayor flujo: <b>${esc(mx.n)}</b> con ${esc(mx.v)} matrículas. Toca una barra para ver el detalle.` : "Sin matrículas en este período."}</p></div></div>`;
}
function home() {
  const adm = U.rol === "ADM",
    hoy = today(),
    dow = ((new Date(hoy + "T12:00:00").getDay() + 6) % 7) + 1,
    act = S.alu.filter((a) => a.est === "Activo"),
    pend = S.alu.filter((a) => falta(a).length).length,
    mor = act.filter((a) => deuda(a) > 0).length,
    saldo = S.caja.reduce((t, x) => t + (x.t === "I" ? 1 : -1) * (+x.m || 0), 0),
    fecha = new Date(hoy + "T12:00:00").toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    en30 = new Date(Date.parse(hoy + "T12:00:00") + 30 * 864e5).toISOString().slice(0, 10),
    venc = S.contratos.filter((c) => c.vig && c.fin >= hoy && c.fin <= en30).length,
    aten = [
      [mor, "con deuda pendiente", `data-f=kpiFilter data-i="${esc(JSON.stringify({ e: "Activo", p: "Moroso" }))}"`],
      [pend, "con datos por completar", `data-f=kpiFilter data-i="${esc(JSON.stringify({ e: "Incompleto" }))}"`],
      [venc, "contratos de alquiler vencen en 30 días", "data-f=go data-i=sedes"],
    ].filter((x) => x[0]),
    recientes = [
      ...S.alu.filter((a) => a.fecha).map((a) => [a.fecha, "Matrícula: " + a.nom + " " + a.ape]),
      ...S.caja.map((x) => [x.f || "", (x.t === "I" ? "Ingreso" : "Egreso") + " · " + x.c + " · " + money(x.m)]),
    ].sort((a, b) => String(b[0]).localeCompare(String(a[0]))).slice(0, 6),
    clases = S.hor.filter((h) => h.est !== "Inactivo" && +h.dia === dow).sort((a, b) => String(a.ini).localeCompare(String(b.ini))),
    lista = (items, vacio) => (items.length ? `<ul class=lst>${items.join("")}</ul>` : `<p class=mu>${vacio}</p>`);
  const pill = (cls, ic, n, l, attrs) => `<button class=pill ${attrs}><span class="pic ${cls}">${ico(ic, 18)}</span><span><b class=pn>${n}</b><small>${l}</small></span></button>`,
    atajo = ([id, l, ic, cls]) => `<button class="pill atajo" data-f=go data-i=${id}><span class="pic ${cls}">${ico(ic, 18)}</span>${l}</button>`,
    kf = (f) => `data-f=kpiFilter data-i="${esc(JSON.stringify(f))}"`;
  return `<div class=hmwrap><div class=hrow><h2>Hola, ${esc(U.nom)}</h2><span class=mu>${esc(fecha)}</span><span class=sp></span>${adm ? `<button class="s g u-text-white" data-f=backup>Descargar respaldo completo (JSON)</button><input type="file" id="rf" accept="application/json,.json" hidden data-ch=restaurar><button class="s g u-text-white" data-f=pickRestore>Restaurar respaldo (JSON)</button>` : ""}</div><div class=pills>${pill("ok", "perfiles", act.length, "Alumnos activos", kf({ e: "Activo" }))}${pill("warn", "alerta", pend, "Con datos pendientes", kf({ e: "Incompleto" }))}${pill("bad", "reloj", mor, "Morosos", kf({ e: "Activo", p: "Moroso" }))}${pill("gold", "cartera", money(saldo), "Saldo en Caja Chica", "data-f=go data-i=caja")}</div><div class=pills>${[["mat", "Nueva matrícula", "mas", "ok"], ["asis", "Tomar asistencia", "asis", "ok"], ["caja", "Registrar movimiento", "caja", "ok"], ["kits", "Venta de kit", "kits", "ok"], ["dir", "Directorio", "dir", "ok"]].map(atajo).join("")}</div><div class=hcols><div class=card><h3>Requiere atención</h3>${lista(aten.map(([n, t, at]) => `<li><b>${n}</b> ${t} <button class="s g" ${at}>Ver</button></li>`), "Todo al día.")}</div><div class=card><h3>Actividad reciente</h3>${lista(recientes.map(([f, t]) => `<li><span class=mu>${esc(f)}</span> ${esc(t)}</li>`), "Aún no hay actividad.")}</div><div class=card><h3>Plazas y horarios de hoy</h3>${lista(clases.map((h) => `<li><b>${esc(h.ini)}–${esc(h.fin)}</b> ${esc(dn(h.dep))} ${esc(h.cat)} · ${esc(sn(h.sede))} · ${S.alu.filter((a) => a.hor === h.id && a.est === "Activo").length} inscritos</li>`), "No hay clases programadas para hoy.")}</div></div></div>`;
}

// Diagnóstico de regresión: solo se publica en el proyecto QA y no persiste cambios.
if (window.__ERP_CONFIG__?.supabaseUrl === "https://yiredilknlwbzwvwlqyx.supabase.co") {
  Object.defineProperty(window, "__ERP_QA_DASHBOARD__", {
    configurable: true,
    value: Object.freeze({
      probarAsistenciaFuturaQA() {
        if (typeof U === "undefined" || U?.rol !== "ADM") {
          throw new Error("La prueba del dashboard requiere una sesión administradora QA.");
        }
        const p = S.personal.find((x) => Number(x.activo) === 1 && Number(x.precio) > 0);
        const h = S.hor.find((x) => x.est !== "Inactivo" && hrs(x) > 0);
        if (!p || !h) throw new Error("No hay personal con tarifa y horario válido para la prueba QA.");
        const hoy = today();
        const [y, m, d] = hoy.split("-").map(Number);
        const fecha = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
        const mes = fecha.slice(0, 7);
        const original = S.asis;
        const antes = uMes(mes).u;
        try {
          S.asis = [...original, { t: "P", ref: p.id, ok: true, f: fecha, h: h.id }];
          const despues = uMes(mes).u;
          return { hoy, fecha, antes, despues, diferencia: despues - antes };
        } finally {
          S.asis = original;
        }
      },
    }),
  });
}

/* Recuperar contraseña: Supabase envía un código de 6 dígitos al correo; con él se fija la clave nueva.
   shortcut: requiere que la plantilla "Reset Password" de Supabase muestre {{ .Token }}. */
const CORREO_RECUPERACION = "cdmtru@gmail.com"; // único correo autorizado: con otro no se envía nada
const recPost = async (ruta, cuerpo, token) => {
  const r = await fetch(SB + "/auth/v1/" + ruta, { method: ruta === "user" ? "PUT" : "POST", headers: { apikey: KEY, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(cuerpo) });
  return { ok: r.ok, st: r.status, j: await r.json().catch(() => ({})) };
};
function recuperar() {
  modal(`<h3>Recuperar contraseña</h3><div id=rec_a><p class=mu>Escribe el correo oficial. Te enviaremos un código de 6 dígitos.</p><div class="fg fg--single">${fl("Correo", "<input id=rc_e type=email autocomplete=email>")}</div><div class=row><button data-f=recEnviar>Enviar código</button></div></div><div id=rec_b hidden><p class=mu>Revisa tu correo (también en spam) y escribe el código.</p><div class="fg fg--single">${fl("Código de 6 dígitos", "<input id=rc_c inputmode=numeric maxlength=6 autocomplete=one-time-code>")}${fl("Contraseña nueva (mínimo 8)", "<input id=rc_p type=password autocomplete=new-password>")}${fl("Repite la contraseña", "<input id=rc_p2 type=password autocomplete=new-password>")}</div><div class=row><button data-f=recCambiar>Cambiar contraseña</button></div></div>`);
}
async function recEnviar() {
  if (v("rc_e").toLowerCase() !== CORREO_RECUPERACION) return toast("Ese no es el correo oficial. No se envió ningún código.");
  const r = await recPost("recover", { email: CORREO_RECUPERACION });
  if (r.st === 429) return toast("Pediste demasiados códigos. Espera unos minutos e intenta otra vez.");
  if (r.st >= 500) return toast("No se pudo enviar el código. Intenta más tarde.");
  $("#rec_a").hidden = true; $("#rec_b").hidden = false;
  toast("Te enviamos un código al correo oficial.");
}
async function recCambiar() {
  const email = CORREO_RECUPERACION, token = v("rc_c").replace(/\D/g, ""), p = $("#rc_p").value;
  if (token.length !== 6) return toast("El código tiene 6 dígitos.");
  if (p.length < 8) return toast("La contraseña nueva debe tener al menos 8 caracteres.");
  if (p !== $("#rc_p2").value) return toast("Las contraseñas no coinciden.");
  const ver = await recPost("verify", { type: "recovery", email, token });
  if (!ver.ok || !ver.j.access_token) return toast("Código incorrecto o vencido. Pide uno nuevo.");
  const up = await recPost("user", { password: p }, ver.j.access_token);
  fetch(SB + "/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + ver.j.access_token } }).catch(() => {});
  if (!up.ok) return toast(/different from the old/i.test(up.j.msg || "") ? "La contraseña nueva debe ser distinta a la anterior." : "No se pudo cambiar la contraseña. Pide un código nuevo.");
  lkLimpia(); cl(); toast("Contraseña cambiada. Ya puedes iniciar sesión.");
}
