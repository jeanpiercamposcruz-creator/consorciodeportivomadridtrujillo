/* [ERP 09/18] 09-ui-helpers.js — Helpers de negocio y UI, íconos, módulos y enrutador (secciones 11-12). Código sin cambios respecto a script.js (líneas 1795-2052). */
/* ==================================================================
   11. HELPERS DE NEGOCIO Y UI (toast, modal, QR, exportar a Excel)
   ================================================================== */
const nx = (k, p) => {
  const L = k === "HOR" ? S.hor : S.personal.filter((x) => x.id.startsWith(k + "-"));
  return String(Math.max(0, ...L.map((x) => +x.id.split("-").pop())) + 1).padStart(p, "0");
};
const cats = () => {
  const r = [];
  const anio = anioLimaActual();
  for (let y = anio - 17; y <= anio - 5; y++) r.push(y);
  return r;
};
const catOk = (y) => {
  const anio = anioLimaActual();
  return y >= anio - 17 && y <= anio - 5;
};
const sn = (id) => (S.sedes.find((x) => x.id === id) || {}).nombre || "-",
  dn = (id) => (S.deportes.find((x) => x.id === id) || {}).nombre || "-";
const hrs = (h) => {
  const minutos = (valor) => {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(String(valor || ""));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const inicio = minutos(h?.ini), fin = minutos(h?.fin);
  return Number.isFinite(inicio) && Number.isFinite(fin)
    ? Math.max(0, (fin - inicio) / 60)
    : 0;
};
const hl = (h) =>
  `${esc(sn(h.sede))} · ${esc(dn(h.dep))} ${esc(h.cat)} · ${DIAS[h.dia] ? DIAS[h.dia] + " " : ""}${esc(h.ini)}-${esc(h.fin)}`;
const falta = (a) => {
  const f = [];
  if (!/^\d{8}$/.test(a.dni || "")) f.push("DNI");
  if (!a.foto) f.push("Foto");
  if (!a.seg) f.push("Seguro");
  if (!a.an) f.push("Apoderado");
  if (!a.ac) f.push("Celular");
  if (!a.am) f.push("Correo");
  if (!a.dnf) f.push("Arch. DNI");
  if (!a.dsg) f.push("Arch. seguro");
  if (!a.dfm) f.push("Arch. ficha");
  return f;
};
const deuda = (a) => (+a.cm || 0) + (+a.cmen || 0) * (+a.mes || 0) - (+a.pag || 0);
function toast(m) {
  const t = DOM.toast;
  t.textContent = m;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2600);
}
const cl = () => {
  stopCam();
  DOM.mod.classList.remove("o", "rcm", "msgm");
};
const modal = (h) => {
  DOM.mod.innerHTML = `<div class=card>${h}<div class="row u-jc-center"><button class=g data-f=cl>Cerrar</button></div></div>`;
  DOM.mod.classList.add("o");
};
const qr = (t) => {
  try {
    const q = qrcode(0, "M");
    q.addData(t);
    q.make();
    return '<div class="qr-box">' + q.createSvgTag(6) + "</div>";
  } catch (e) {
    return "<p class=mu>(" + esc(t) + ")</p>";
  }
};
const XL = {
  sedes: () => [
    ["Código", "Sede", "Centro de costo", "Dirección", "Contacto", "Tipo de alquiler", "Alquiler mensual (S/)", "Estado"],
    S.sedes.map((s) => [s.id, s.nombre, ccTxt(s.cc), s.dir, s.con, s.tipo, +costoSede(s), sedEst(s)]),
  ],
  personal: () => [
    [
      "Código",
      "DNI",
      "Nombres",
      "Teléfono",
      "Correo",
      "Especialidad",
      "Rol",
      "Tipo de contrato",
      "Inicio",
      "Fin",
      "Jornada",
      "Sueldo fijo (S/)",
      "Precio por hora (S/)",
      "Horas semana",
      "Pago semana (S/)",
      "Estado",
    ],
    S.personal.map((p) => [
      p.id,
      p.dni,
      p.nom,
      p.tel,
      p.correo,
      p.esp,
      p.rol,
      p.tc,
      p.fi,
      p.ff,
      p.jor,
      +p.sf || 0,
      +p.precio,
      +hsem(p).toFixed(1),
      +(hsem(p) * p.precio).toFixed(2),
      p.activo ? "Activo" : "Inactivo",
    ]),
  ],
  hor: () => [
    ["Código", "Día", "Sede", "Deporte", "Categoría", "Inicio", "Fin", "Profesores", "Estado"],
    S.hor.map((h) => [
      h.id,
      DIAL[h.dia] || "",
      sn(h.sede),
      dn(h.dep),
      "CAT-" + h.cat,
      h.ini,
      h.fin,
      h.profs.map((x) => (S.personal.find((p) => p.id === x) || {}).nom).join(", "),
      h.est || "Activo",
    ]),
  ],
  dir: () => [
    [
      "Código",
      "Alumno",
      "DNI",
      "Sexo",
      "Edad",
      "Sede",
      "Deporte",
      "Categoría",
      "Modalidad",
      "Estado",
      "Datos",
      "Deuda (S/)",
    ],
    dirL().map((a) => [
      a.id,
      a.nom + " " + a.ape,
      a.dni,
      a.sex,
      age(a.nac),
      sn(a.sede),
      dn(a.dep),
      "CAT-" + a.nac.slice(0, 4),
      a.mod,
      a.est,
      falta(a).length ? "Falta: " + falta(a).join(", ") : "Completa",
      Math.max(0, deuda(a)),
    ]),
  ],
  kits: () => [
    [
      "Código",
      "Alumno",
      "Prenda",
      "Talla",
      "Nombre",
      "Número",
      "Pedido",
      "Entrega",
      "Precio público (S/)",
      "Estado",
    ].concat(KS ? ["Costo (S/)", "Utilidad (S/)"] : []),
    S.kits.map((k) =>
      [k.code, k.al, k.p, k.t, k.n, k.u, k.f, k.e, +k.pr, k.est || "Activa"].concat(KS ? [+k.c, k.est === "Anulada" ? 0 : k.pr - k.c] : []),
    ),
  ],
  caja: () => {
    const s = sedeCajaActual();
    return [
      ["Fecha", "Sede", "Tipo", "Concepto", "Detalle", "Monto (S/)"],
      movimientosVisiblesCaja(s)
        .map((x) => [x.f, sn(x.sede), x.t === "I" ? "Ingreso" : "Egreso", x.c, x.d, +x.m]),
    ];
  },
  ger: () => {
    const sedes = GS === "*" ? S.sedes : S.sedes.filter((s) => s.id === GS);
    const enCentimos = (n) => Math.round((Number(n) || 0) * 100);
    const detalle = sedes.map((s) => {
      const r = gerRow(s, GM);
      return [GM, s.nombre, ...[r.ing, r.al, r.pl, r.kc, r.eg, r.u].map((n) => enCentimos(n) / 100)];
    });
    const centimosTotales = detalle.reduce((a, r) => r.slice(2).map((v, i) => a[i] + enCentimos(v)), [0, 0, 0, 0, 0, 0]);
    const total = centimosTotales.map((n) => n / 100);
    return [
      ["Periodo", "Sede", "Ingresos (S/)", "Alquiler (S/)", "Planilla (S/)", "Costo kits (S/)", "Otros egresos (S/)", "Utilidad neta (S/)"],
      ...detalle,
      [GM, GS === "*" ? "Total global" : "Total filtrado", ...total],
    ];
  },
};
const datosExportacion = (k) => {
  const datos = XL[k]();
  return k === "ger" ? [datos[0], datos.slice(1)] : datos;
};
function cp(k) {
  const [h, r0] = datosExportacion(k),
    r = r0.map((x) => x.map((c) => (typeof c === "string" && /^[=+\-@]/.test(c) ? "'" + c : c))),
    t = [h, ...r]
      .map((x) => x.map((c) => String(c ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))
      .join("\n"),
    H = `<table border=1 style="border-collapse:collapse;font-family:Calibri,Arial"><tr>${h.map((x) => `<th style="background:#14633f;color:#fff;text-align:left">${esc(x)}</th>`).join("")}</tr>${r.map((x) => `<tr>${x.map((c) => (typeof c === "number" ? `<td style="text-align:right">${c}</td>` : `<td style="mso-number-format:'\\@'">${esc(c)}</td>`)).join("")}</tr>`).join("")}</table>`,
    ok = () => toast("Copiado. Pega en Excel o Google Sheets con Ctrl+V"),
    tx = () => navigator.clipboard.writeText(t).then(ok, () => toast("No se pudo copiar"));
  try {
    navigator.clipboard
      .write([
        new ClipboardItem({
          "text/html": new Blob([H], { type: "text/html" }),
          "text/plain": new Blob([t], { type: "text/plain" }),
        }),
      ])
      .then(ok, tx);
  } catch (e) {
    try {
      tx();
    } catch (_) {
      toast("No se pudo copiar");
    }
  }
}
function urlTsv(k) {
  const [h, r0] = datosExportacion(k),
    r = r0.map((x) => x.map((c) => (typeof c === "string" && /^[=+\-@]/.test(c) ? "'" + c : c))),
    texto = [h, ...r]
      .map((x) => x.map((c) => String(c ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))
      .join("\n"),
    contenido = "\uFEFF" + texto;
  return "data:text/tab-separated-values;charset=utf-8," + encodeURIComponent(contenido);
}
/* ==================================================================
   12. ÍCONOS, MÓDULOS Y ENRUTADOR
   ================================================================== */
const IC = {
  perfiles: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  alerta: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  reloj: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  cartera: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
  sedes: '<path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6M12 9v2"/>',
  personal:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4 2 4 5"/>',
  horarios: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  mat: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  dir: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  asis: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  kits: '<path d="M8 3L3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z"/>',
  caja: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/>',
  pre: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM12 11v6M9 14h6"/>',
  ger: '<path d="M4 20V10M10 20V4M16 20v-7M2 20h20"/>',
};
/* Iconos de acción (estilo Lucide/Heroicons, SVG vectorial — nunca emojis) */
const IA = {
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  edit: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  block: '<circle cx="12" cy="12" r="10"/><path d="m4.93 4.93 14.14 14.14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
};
/* Recibo de pago estilo NetBeans: A5 apaisado, marco verde redondeado, cuadros de número e importe, casillas y pie con lemas. */
const RECIBO_CSS = "@page{size:A5 landscape;margin:6mm}*{box-sizing:border-box}body{font:14px Arial,sans-serif;color:#222;margin:0;background:#e9ece8}.bar{text-align:center;padding:10px}.bar button{padding:8px 18px;font-size:14px;cursor:pointer}.rc{width:198mm;max-width:calc(100% - 24px);margin:0 auto 20px;background:#fff;border:3px solid #14633f;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;min-height:136mm}.rc .in{padding:5mm 7mm;flex:1}.rc .top{display:flex;gap:14px;align-items:center;border-bottom:2px solid #14633f;padding-bottom:8px}.rc .top img{height:68px}.rc .nm{flex:1}.rc .nm b{display:block;font-size:26px;color:#14633f;line-height:1.1}.rc .nm span{display:block;font-size:11px}.rc .box{width:62mm}.rc .box .h{background:#14633f;color:#fff;font-weight:bold;text-align:center;padding:3px;border-radius:8px 8px 0 0;font-size:13px}.rc .box .n{border:2px solid #14633f;border-top:0;text-align:center;color:#b00;font-size:24px;font-weight:bold;padding:3px;border-radius:0 0 8px 8px}.rc .imp{display:flex;justify-content:space-between;border:2px solid #14633f;border-radius:8px;padding:4px 8px;margin-top:6px;font-weight:bold}.rc .imp b{font-size:18px}.rc .ln{display:flex;gap:18px;flex-wrap:wrap;margin:9px 0;align-items:baseline}.rc .ln .l{font-weight:bold}.rc .ln .v{flex:1;color:#1f3a93;font-size:15px;border-bottom:1px dashed #555;min-width:60px;padding:0 4px}.rc .cb{margin-right:12px;white-space:nowrap}.rc .fpp{border:2px solid #14633f;border-radius:6px;padding:4px 8px;width:62mm;height:12mm;font-weight:bold;font-size:12px}.rc .fe{text-align:right;margin:12px 0 4px}.rc .fr{display:flex;justify-content:space-around;margin-top:70px;text-align:center}.rc .fr div{width:42%;border-top:1px solid #000;padding-top:3px;font-weight:bold}.rc .fr small{display:block;font-weight:normal;color:#555}.rc .pie{background:#14633f;color:#fff;text-align:center;font-weight:bold;font-size:12px;padding:8px}@media print{body{background:#fff}.bar{display:none}.rc{width:100%;max-width:none;margin:0;min-height:0;height:136mm}}";
/* Firmantes oficiales de la academia: no dependen de quién inició sesión. */
const FIRMA_PROMOTOR = ["Prof. Gustavo Ruiz", "PROMOTOR"], FIRMA_ADMIN = ["Diandra Cancino", "ADMINISTRADORA"];
const reciboCb = (t, on) => '<span class=cb>' + (on ? "☒" : "☐") + " " + esc(t) + "</span>";
function reciboDoc(o) {
  const ent = Math.floor(o.importe), cts = Math.round((o.importe - ent) * 100);
  const fila = (r) => '<div class=ln>' + r.map(([l, v, raw]) => '<span class=l>' + esc(l) + '</span>' + (raw ? '<span>' + v + '</span>' : '<span class=v>' + esc(v) + '</span>')).join("") + "</div>";
  return '<!doctype html><meta charset=utf-8><title>' + esc(o.num) + '</title><style>' + RECIBO_CSS + '</style><div class=bar><button onclick="print()">Imprimir / Guardar como PDF</button></div><div class=rc><div class=in><div class=top><img src="' + location.origin + '/assets/logo.png" alt=""><div class=nm><b>ACADEMIA "MADRID TRUJILLO"</b><span><b style="font-size:12px;color:#222;display:inline">Consorcio Deportivo Madrid Trujillo G &amp; D S.A.C.</b> · RUC 20614683369</span><span>Telef.: 999330162 · FB: Madrid de Trujillo E.F.</span></div><div class=box><div class=h>' + esc(o.titulo) + '</div><div class=n>N° ' + esc(o.num) + '</div><div class=imp>IMPORTE: <b>S/ ' + Number(o.importe).toFixed(2) + '</b></div></div></div>' +
    fila(o.filas[0]) +
    '<div class=ln><span class=l>La cantidad de:</span><span class=v>' + esc(numLetras(ent).replace(/^./, (c) => c.toUpperCase())) + ' con ' + String(cts).padStart(2, "0") + '/100 soles</span></div>' +
    o.filas.slice(1).map(fila).join("") +
    '<div class=fe>Trujillo, ' + new Date().toLocaleDateString("es-PE", { day: "numeric", month: "long", year: "numeric" }).replace(/ de (\d{4})$/, " del $1") + '</div><div class=fr><div>' + esc(FIRMA_PROMOTOR[0]) + '<small>' + FIRMA_PROMOTOR[1] + '</small></div><div>' + esc(FIRMA_ADMIN[0]) + '<small>' + FIRMA_ADMIN[1] + '</small></div></div></div><div class=pie>"Promocionando el deporte en los niños" · "Haz tus sueños realidad" · "Únete a la fuerza verde"</div></div>';
}
const ico = (k, z = 34) =>
  `<svg width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const iac = (k) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IA[k]}</svg>`;
const M = [
  ["sedes", "Sedes y Alquileres", "Sedes de terceros y costos fijos", ["ADM"], "sedes"],
  ["personal", "Personal y Planillas", "Entrenadores, horas y pago", ["ADM"], "personal"],
  ["horarios", "Horarios y Categorías", "Sede, deporte, categoría y hora", ["ADM"], "horarios"],
  ["mat", "Matrículas y Alumnos", "Ficha del alumno y carnet", ["ADM"], "mat"],
  ["dir", "Directorio de Alumnos", "Búsqueda, filtros y semáforo", ["ADM"], "dir"],
  ["asis", "Toma de Asistencias", "Asistencia y pago de campo", ["ADM"], "asis"],
  ["kits", "Ventas de Indumentaria", "Kits, tallas y entregas", ["ADM"], "kits"],
  ["caja", "Caja Chica y Finanzas", "Ingresos, egresos y saldo", ["ADM"], "caja"],
  ["ger", "Dashboard Gerencial", "Utilidad neta por sede", ["ADM"], "ger"],
  ["pre", "Pre-registro", "Solicitudes de los padres", ["ADM"], "pre", 1],
];
const go = (x) => {
  V = x;
  MPASO = 1;
  HT = "l";
  if (innerWidth <= 900) SIDE = false;
  ED = ES = EP = EC = EK = null;
  PFOTO = "";
  FOTO = null;
  DWK = null;
  PRE = PREID = FRESH = null;
  if (x === "pre") PR = null;
  R();
  if (x === "pre") cargarPre();
};
const LOGO = "assets/logo.png";
const SHIRT_SRC = "assets/shirt.png";
const sha = async (t) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
/* Correo: abre Gmail en el navegador con la cuenta oficial (authuser); si no tiene sesión, Gmail la pide. */
const gmailUrl = (to, asunto, cuerpo, bcc) =>
  "https://mail.google.com/mail/?authuser=cdmtru%40gmail.com&view=cm&fs=1&to=" + encodeURIComponent(to || "") + (bcc ? "&bcc=" + encodeURIComponent(bcc) : "") + "&su=" + encodeURIComponent(asunto) + "&body=" + encodeURIComponent(cuerpo);
/* Envío automático desde la cuenta oficial (función enviar-correo). Si falla, abre Gmail como respaldo. */
async function correoAuto(mensajes, respaldo) {
  try {
    const r = await sb("/functions/v1/enviar-correo", { method: "POST", body: JSON.stringify({ mensajes }), timeout: 60000 });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    toast(d.fallidos?.length ? "Enviados " + d.enviados + ". Fallaron " + d.fallidos.length + ": " + d.fallidos.map((x) => x.to).join(", ") : d.enviados === 1 ? "Correo enviado." : d.enviados + " correos enviados.");
  } catch (e) {
    toast("No se pudo enviar desde el sistema; se abre Gmail.");
    respaldo();
  }
}
