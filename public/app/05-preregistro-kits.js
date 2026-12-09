/* [ERP 05/18] 05-preregistro-kits.js — Pre-registro (staff) y kits de camiseta (secciones 6-7). Código sin cambios respecto a script.js (líneas 1030-1216). */
/* ==================================================================
   6. PRE-REGISTRO DE ALUMNOS (staff)
   ================================================================== */
const preAlu = (p) => ({
    est: "Activo",
    con: "Ninguna",
    mod: "Formativo",
    sex: p.sexo || "M",
    cm: 0,
    cmen: 0,
    mes: 1,
    pag: 0,
    sede: p.sede_id,
    dep: p.deporte_id,
    hor: p.horario_id || "",
    nom: p.nombres,
    ape: p.apellidos,
    dni: p.dni || "",
    nac: p.fecha_nacimiento || "",
    an: p.apoderado || "",
    ac: p.celular_apoderado || "",
    am: p.correo_apoderado || "",
    seg: p.seguro || "",
    foto: IMG_OK.test(p.foto || "") ? p.foto : "",
    dnf: PRE_OK.test(p.doc_dni_frente || "") ? p.doc_dni_frente : "",
    dsg: PRE_OK.test(p.doc_seguro || "") ? p.doc_seguro : "",
    dfm: PRE_OK.test(p.doc_ficha || "") ? p.doc_ficha : "",
  }),
  preN = (p) =>
    [
      IMG_OK.test(p.foto || ""),
      PRE_OK.test(p.doc_dni_frente || ""),
      PRE_OK.test(p.doc_seguro || ""),
      PRE_OK.test(p.doc_ficha || ""),
    ].filter(Boolean).length;
function qrPadres() {
  const u = base() + "#prereg";
  modal(
    "<h3>Pre-registro para padres</h3>" +
      qr(u) +
      `<p class="mu u-break-all">${esc(u)}</p><div class="row u-jc-center"><button data-f="cpUrl">Copiar enlace</button><a href="${esc(u)}" target=_blank rel=noopener class="link-accent">Abrir formulario</a></div>`,
  );
}
const contarPre = programarSondeo(async () => {
  const sesion = U;
  const r = await sb("/rest/v1/preregistros?select=id", {}, 1, 0);
  if (!r.ok) {
    await r.text().catch(() => "");
    throw new Error("No se pudo consultar el contador de pre-registros.");
  }
  const filas = await r.json();
  if (U !== sesion) return;
  PRN = filas.length;
  const e = $("#pb");
  if (e) e.textContent = PRN ? " (" + PRN + ")" : "";
}, 30000);
async function cargarPre() {
  const sesion = U;
  if (sesion?.rol !== "ADM") return;
  try {
    const r = await sb("/rest/v1/preregistros?select=*&order=fecha_hora.asc,id.asc&limit=1000");
    if (!r.ok) throw new Error(await r.text());
    const filas = await r.json();
    if (U !== sesion) return;
    PR = filas;
    PRN = PR.length;
    if (V === "pre") R();
  } catch {
    if (U === sesion) toast("No se pudo consultar solicitudes. Se conserva el listado anterior; pulsa Actualizar.");
  }
}
const preL = () => {
  const q = PF.q.toLowerCase().trim();
  return (PR || []).filter(
    (p) =>
      (!PF.m || p.modalidad === PF.m) &&
      (!q ||
        (p.nombres + " " + p.apellidos + " " + (p.dni || "") + " " + (p.apoderado || ""))
          .toLowerCase()
          .includes(q)),
  );
};
const preT = () =>
  tbl(
    [
      "N.°",
      "Registrado",
      "Modalidad",
      "Alumno",
      "DNI",
      "Deporte / sede",
      "Apoderado",
      "Celular",
      "Archivos",
      "Estado",
      "",
    ],
    preL().map(
      (p, i) =>
        `<tr><td>${i + 1}</td><td>${esc(new Date(p.fecha_hora).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" }))}</td><td><span class="b ${p.modalidad === "Presencial" ? "ok" : "no"}">${esc(p.modalidad)}</span></td><td>${esc(p.nombres + " " + p.apellidos)}</td><td>${esc(p.dni || "")}</td><td>${esc(dn(p.deporte_id))} / ${esc(sn(p.sede_id))}</td><td>${esc(p.apoderado || "")}</td><td>${esc(p.celular_apoderado || "")}</td><td><span class="b ${preN(p) === 4 ? "ok" : "no"}">${preN(p)}/4</span></td><td>${esc(p.estado || "Pendiente")}</td><td><button class=s data-f="preOk" data-i="${esc(p.id)}" ${p.estado === "Rechazada" ? "disabled" : ""}>${p.estado === "Aprobada" ? "Abrir matrícula" : "Aceptar"}</button> <button class="s r act" data-f="preDel" data-i="${esc(p.id)}" ${p.estado && p.estado !== "Pendiente" ? "disabled" : ""} title="Rechazar" aria-label="Rechazar">${iac("trash")}</button></td></tr>`,
    ),
  );
const preF = () => {
  $("#pt").innerHTML = preT();
};
const vwPre = () =>
  PR === null
    ? "<div class=card><p class=mu>Cargando solicitudes. Si la consulta falla, puedes reintentar.</p><button class=g data-f=cargarPre>Actualizar</button></div>"
    : `<div class=card><div class=fg>${fl("Buscar", `<input placeholder="Nombre, DNI o apoderado" value="${esc(PF.q)}" data-in=preQ>`)}${fl(
        "Modalidad",
        "<select data-ch=preM>" +
          o(
            [
              ["Presencial", "Presencial"],
              ["Virtual", "Virtual"],
            ],
            PF.m,
            "Todas",
          ) +
          "</select>",
      )}</div><div class=row><button class=g data-f=cargarPre>Actualizar</button><button class=g data-f=qrPadres>QR para padres</button></div></div><div class=card><div id=pt>${preT()}</div><p class=mu>Orden de llegada: primero quien llenó el formulario antes. Aceptar convierte a matrícula. Rechazar conserva la solicitud y sus documentos mientras se define la política de conservación.</p></div>`;
async function preDel(id) {
  if (U?.rol !== "ADM" || !confirm("¿Rechazar esta solicitud? Se conservarán sus datos y documentos.")) return;
  try {
    const r = await sb("/rest/v1/rpc/preregistro_rechazar", {
      method: "POST", body: JSON.stringify({ p_id: id }),
    });
    if (!r.ok) throw new Error(await r.text());
    await r.text();
    await cargarPre();
    toast("Solicitud rechazada; documentos conservados");
  } catch { toast("No se confirmó el rechazo. Actualiza y reintenta."); }
}
async function preregistroRecuperar() {
  const r = await sb("/rest/v1/preregistros?id=eq." + encodeURIComponent(PREID) + "&select=estado,alumno_id");
  if (!r.ok) throw new Error(await r.text());
  const p = (await r.json())[0];
  if (!p) throw new Error("Solicitud no disponible");
  if (p.estado === "Rechazada") { toast("La solicitud fue rechazada"); return true; }
  if (p.estado !== "Aprobada") return false;
  await pull();
  ED = p.alumno_id;
  PREID = PRE = null;
  DWK = null;
  SAVE_OK = true;
  R();
  toast("Matrícula guardada");
  return true;
}
let PRE_GUARDANDO = false;
async function preregistroConvertir(id) {
  const pid = PREID;
  SAVE_OK = false;
  const payload = TB.filter(t => ["alumnos", "cronograma_cuotas", "caja_movimientos"].includes(t.n)).map(t => ({
    name: t.n, update: [], delete: [],
    insert: t.rows().filter(r => t.n === "alumnos" ? r.id === id : t.n === "cronograma_cuotas" ? r.alumno_id === id : r.detalle === id),
  }));
  try {
    const r = await sb("/rest/v1/rpc/preregistro_convertir", {
      method: "POST", body: JSON.stringify({ p_id: pid, p_payload: payload }),
    });
    if (!r.ok) throw new Error(await r.text());
    const confirmado = await r.json();
    SAVE_OK = true;
    await pull();
    PREID = PRE = null;
    ED = confirmado;
    DWK = null;
    await cargarPre();
    V = "mat";
    R();
    toast("Matrícula guardada");
  } catch {
    // El servidor puede haber confirmado. Nunca borrar ni enviar el lote general.
    await pull().catch(() => {});
    toast("Conversión sin confirmar. Actualiza solicitudes y reintenta; se recuperará la misma matrícula.");
  }
}
/* ==================================================================
   7. KITS: NÚMEROS DE CAMISETA DISPONIBLES
   ================================================================== */
const ocup = (a) => {
  const y = +a.nac.slice(0, 4),
    o = new Set();
  if (a.mod !== "Competitivo") return o;
  S.kits.forEach((k) => {
    const b = S.alu.find((x) => x.id === k.aid);
    if (
      k.est !== "Anulada" &&
      b &&
      b.id !== a.id &&
      b.mod === "Competitivo" &&
      b.dep === a.dep &&
      Math.abs(+b.nac.slice(0, 4) - y) <= 2 &&
      k.u !== ""
    )
      o.add(+k.u);
  });
  return o;
};
const matriz = (a) => {
  const oc = ocup(a);
  return (
    "<div class=nm>" +
    Array.from({ length: 100 }, (_, i) => i + 1)
      .map((n) =>
        oc.has(n)
          ? `<span class="n x" title="Ocupado">${n}</span>`
          : `<button type=button class="n ${KNUM == n ? "sel" : ""}" data-f="kNum" data-i="${n}">${n}</button>`,
      )
      .join("") +
    "</div>"
  );
};
const kSelHtml = () => {
  const a = S.alu.find((x) => x.id === KSEL);
  if (!a) return "";
  return `<div class="card u-col-full u-m-0"><b>${esc(a.nom + " " + a.ape)}</b> · ${esc(a.id)} · DNI ${esc(a.dni || "sin DNI")}<br><span class=mu>${esc(dn(a.dep))} · CAT-${esc(a.nac.slice(0, 4))} · ${esc(a.mod)}</span><p class="mu u-m-6-0">${a.mod === "Competitivo" ? "Los números en rojo ya están usados en su categoría o en las de ±2 años y no se pueden elegir." : "Modalidad formativo: no hay restricción de números."}</p>${matriz(a)}</div>`;
};
const kRes = () => {
  const q = KQ.toLowerCase().trim(),
    r =
      q.length < 2
        ? []
        : S.alu
            .filter((a) =>
              (a.id + " " + (a.dni || "") + " " + a.nom + " " + a.ape).toLowerCase().includes(q),
            )
            .slice(0, 6);
  $("#k_res").innerHTML = r
    .map(
      (a) =>
        `<button type=button class="s g" data-f="kSel" data-i="${esc(a.id)}">${esc(a.id + " · " + a.nom + " " + a.ape + " · " + (a.dni || "sin DNI"))}</button>`,
    )
    .join(" ");
};
