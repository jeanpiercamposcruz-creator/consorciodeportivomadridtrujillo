/* [ERP 12/18] 12-vistas-sedes.js — Vistas: Sedes y alquileres. Código sin cambios respecto a script.js (líneas 2303-2557). */
/* ==================================================================
   SEDES Y ALQUILERES (pestañas: Sedes · Contratos de Alquiler · Centros de Costo)
   ================================================================== */
VW.sedes = () =>
  `<div class=card>${tabs(
    SEDT,
    [
      ["s", "Sedes"],
      ["c", "Contratos de Alquiler"],
    ],
    "sedTab",
  )}</div>` + (SEDT === "c" ? vwCtr() : vwSed());
const conNom = (c) => String(c || "").split(" · ")[0];
const conTel = (c) => String(c || "").split(" · ")[1] || "";
const sedTbl = () => {
  const q = SQ.toLowerCase(),
    L = S.sedes.filter((s) => !q || `${s.id} ${s.nombre} ${s.dir}`.toLowerCase().includes(q));
  return tbl(
    ["Código", "Sede", "Dirección", "Contacto", "Teléfono", "Alquiler / mes", "Estado", ""],
    L.map((s) => {
      const on = sedEst(s) === "Activa",
        id = esc(s.id);
      return `<tr><td>${id}</td><td>${esc(s.nombre)}</td><td>${esc(s.dir)}</td><td>${esc(conNom(s.con))}</td><td>${esc(conTel(s.con))}</td><td>${money(costoSede(s))}</td><td><span class="b ${on ? "ok" : "no"}">${on ? "Activa" : "Inactiva"}</span></td><td><button class="s g act" data-f=sedEd data-i="${id}" title="Modificar" aria-label="Modificar">${iac("edit")}</button> <button class="s g act" data-f=sedCtr data-i="${id}" title="Contratos" aria-label="Contratos">${iac("doc")}</button> <button class="s act ${on ? "ban" : "g"}" data-f=sedTog data-i="${id}" title="${on ? "Desactivar" : "Activar"}" aria-label="${on ? "Desactivar" : "Activar"}">${on ? iac("block") : iac("check")}</button> <button class="s r act" data-f=delSede data-i="${id}" title="Eliminar" aria-label="Eliminar">${iac("trash")}</button></td></tr>`;
    }),
  );
};
function vwSed() {
  const e = S.sedes.find((s) => s.id === ES) || {},
    cv = ES ? ctrVig(ES) : null,
    tot = S.sedes.filter((s) => sedEst(s) === "Activa").reduce((t, s) => t + costoSede(s), 0),
    panel = ES
      ? `<h4>Contrato de alquiler</h4><p class=mu>Costo de alquiler vigente</p><p class=big>${money(cv ? cv.monto : costoSede(e))} <small>/ mes</small></p><p class=mu>Vigencia del contrato</p><p><b>${cv ? `${esc(cv.ini)} al ${esc(cv.fin)}` : "Sin contrato vigente"}</b></p><div class=row>${cv && urlOk(cv.doc) ? `<a class="s g" href="${esc(cv.doc)}" target=_blank rel="noopener noreferrer">Ver contrato</a>` : ""}<button class="s g" data-f=sedCtr data-i="${esc(ES)}">Contratos</button></div>`
      : `<h4>Contrato de alquiler</h4><p class=mu>Elige una sede de la tabla para ver su costo de alquiler vigente, la vigencia de su contrato y el documento.</p>`;
  return `<div class=card><h3>${ES ? "Modificar " + esc(ES) : "Datos de la sede"}</h3><div class=sedgrid><div class="fg fg4">${fl("Nombre de la sede *", `<input id=s_n value="${esc(e.nombre || "")}">`)}${fl("Código corto (3 letras) *", `<input id=s_c maxlength=3 value="${esc(ES ? ES.slice(4) : "")}" ${ES ? "disabled" : ""}>`)}${fl("Dirección", `<input id=s_d value="${esc(e.dir || "")}">`)}${fl("Estado", "<select id=s_e>" + o([["Activa", "Activa"], ["Inactiva", "Inactiva"]], sedEst(e)) + "</select>")}${fl("Nombre del contacto", `<input id=s_t value="${esc(conNom(e.con))}">`)}${fl("Teléfono del contacto", `<input id=s_tel inputmode=numeric maxlength=9 value="${esc(conTel(e.con))}">`)}${fl("Tipo de alquiler", "<select id=s_k>" + o(["Mensual", "Por hora", "Anual"].map((x) => [x, x]), e.tipo) + "</select>")}${fl("Costo mensual de alquiler (S/)", `<input id=s_m type=number min=0 value="${esc(cv ? cv.monto : (e.costo ?? ""))}" ${cv ? "disabled" : ""}>`)}</div><aside class=ctrpanel>${panel}</aside></div><div class=row><button data-f=addSede>${ES ? "Guardar cambios" : "Guardar sede"}</button>${ES ? "<button class=g data-f=cancelSede>Cancelar</button>" : ""}</div></div><div class=card><div class=row><h3 class="u-m-0 u-flex-1">Sedes registradas</h3><input id=s_q data-in=sedQ placeholder="Buscar por código, nombre o dirección..." value="${esc(SQ)}"></div><div id=sed_t>${sedTbl()}</div><div class=row><button class=g data-f=cp data-i=sedes>Copiar para Excel</button><b class=sp>Total de alquileres activos: ${money(tot)} al mes</b></div></div>`;
}
function addSede() {
  const n = limpiar(v("s_n"), 60),
    c = v("s_c").toUpperCase(),
    cc = ES ? (S.sedes.find((s) => s.id === ES) || {}).cc || "" : "", // el centro de costo ya no se pide aquí; al editar se conserva
    est = v("s_e");
  const cNom = limpiar(v("s_t"), 60).replace(/ · /g, " "), cTel = v("s_tel").replace(/\D/g, "");
  if (!n) return toast("Ingresa el nombre");
  if (v("s_tel").trim() && !/^\d{6,9}$/.test(cTel)) return toast("El teléfono debe tener entre 6 y 9 números");
  const contacto = cTel ? `${cNom} · ${cTel}` : cNom; // la base guarda un solo campo "contacto"; aquí se separa en dos cuadros
  if (!["Activa", "Inactiva"].includes(est)) return toast("Estado inválido");
  const d = {
    nombre: n,
    dir: limpiar(v("s_d"), 120),
    con: contacto,
    tipo: ["Mensual", "Por hora", "Anual"].includes(v("s_k")) ? v("s_k") : "Mensual",
    costo: monto(v("s_m") || 0),
    cc,
    est: est === "Activa" ? "Activo" : "Inactivo",
  };
  if (d.costo === null) return toast("Costo inválido");
  const editandoSede = Boolean(ES);
  if (ES) {
    const tgt = S.sedes.find((s) => s.id === ES);
    if (!tgt) {
      ES = null;
      return toast("La sede ya no existe (otro usuario la eliminó). Recarga e inténtalo de nuevo.");
    }
    const cv = ctrVig(ES);
    if (cv) d.costo = +cv.monto;
    Object.assign(tgt, d);
    tgt.cod = tgt.cod || ES.slice(4);
    ES = null;
  } else {
    if (!/^[A-Z]{3}$/.test(c)) return toast("El código debe tener 3 letras (A-Z)");
    if (S.sedes.some((s) => s.id === "SED-" + c)) return toast("Ese código ya existe");
    S.sedes.push({ id: "SED-" + c, cod: c, ...d });
  }
  save(editandoSede ? "Sede actualizada" : "Sede guardada");
  R();
}
const sedTog = (id) => {
  const s = S.sedes.find((x) => x.id === id);
  if (!s) return;
  s.est = sedEst(s) === "Activa" ? "Inactivo" : "Activo";
  save(sedEst(s) === "Activa" ? "Sede activada" : "Sede desactivada");
  R();
};
function delSede(id) {
  if (
    S.hor.some((h) => h.sede === id) ||
    S.alu.some((a) => a.sede === id) ||
    S.preregistros?.some((p) => p.sede === id) ||
    S.caja.some((x) => x.sede === id) ||
    S.kits.some((x) => x.sede === id) ||
    S.contratos.some((x) => x.sede === id) ||
    S.psedes.some((x) => x.sede === id)
  )
    return toast("No se puede eliminar: tiene horarios, alumnos, contratos o movimientos. Puedes desactivarla.");
  S.sedes = S.sedes.filter((s) => s.id !== id);
  save("Sede eliminada");
  R();
}

/* ---------- Contratos de alquiler ---------- */
function vwCtr() {
  const e = S.contratos.find((c) => c.id === EC) || {},
    sid = e.sede || ES || (S.sedes[0] || {}).id,
    hoy = today(),
    L = [...S.contratos].sort(
      (a, b) => a.sede.localeCompare(b.sede) || String(b.ini).localeCompare(String(a.ini)),
    );
  return `<div class=card><h3>${EC ? "Modificar " + esc(EC) : "Nuevo contrato de alquiler"}</h3><div class=fg>${fl("Sede *", "<select id=c_s>" + o(S.sedes.map((s) => [s.id, s.nombre]), sid) + "</select>")}${fl("Inicio *", `<input id=c_i type=date value="${esc(e.ini || "")}">`)}${fl("Fin *", `<input id=c_f type=date value="${esc(e.fin || "")}">`)}${fl("Monto mensual (S/) *", `<input id=c_m type=number min=0 value="${esc(e.monto ?? "")}">`)}${fl("Enlace del contrato (opcional)", `<input id=c_u placeholder="https://..." value="${esc(e.doc || "")}">`)}<input type=checkbox id=c_v hidden ${EC ? (e.vig ? "checked" : "") : "checked"}></div><div class=row><button data-f=addCtr>${EC ? "Guardar cambios" : "Guardar contrato"}</button>${EC ? "<button class=g data-f=cancelCtr>Cancelar</button>" : ""}</div></div><div class=card>${tbl(
    ["Código", "Sede", "Vigencia", "Monto / mes", "Documento", "Estado", ""],
    L.map((c) => {
      const venc = c.fin < hoy,
        programado = c.ini > hoy,
        historico = c.fin < hoy,
        id = esc(c.id),
        estado = !c.vig ? "Finalizado" : venc ? "Vencido" : programado ? "Programado" : "Vigente";
      return `<tr><td>${id}</td><td>${esc(sn(c.sede))}</td><td>${esc(c.ini)} al ${esc(c.fin)}</td><td>${money(c.monto)}</td><td>${urlOk(c.doc) ? `<a href="${esc(c.doc)}" target=_blank rel="noopener noreferrer">Ver contrato</a>` : "-"}</td><td><span class="b ${c.vig && !venc && !programado ? "ok" : "no"}">${estado}</span></td><td><button class="s g act" data-f=ctrEd data-i="${id}" title="${historico ? "Contrato histórico protegido" : "Modificar"}" aria-label="${historico ? "Contrato histórico protegido" : "Modificar"}" ${historico ? "disabled" : ""}>${iac("edit")}</button> <button class="s r act" data-f=delCtr data-i="${id}" title="${historico ? "Contrato histórico protegido" : "Eliminar"}" aria-label="${historico ? "Contrato histórico protegido" : "Eliminar"}" ${historico ? "disabled" : ""}>${iac("trash")}</button></td></tr>`;
    }),
  )}</div>`;
}
function addCtr() {
  const sid = v("c_s"),
    ini = v("c_i"),
    fin = v("c_f"),
    m = monto(v("c_m")),
    u = v("c_u"),
    vig = $("#c_v").checked;
  if (!S.sedes.some((s) => s.id === sid)) return toast("Elige una sede");
  if (!fechaOk(ini) || !fechaOk(fin)) return toast("Las fechas de inicio y fin son obligatorias");
  if (fin <= ini) return toast("La fecha de fin debe ser posterior al inicio");
  if (m === null || m <= 0) return toast("Monto mensual inválido");
  if (u && !urlOk(u)) return toast("El enlace debe empezar con http:// o https://");
  const d = { sede: sid, ini, fin, monto: m, doc: u, vig };
  let idc = EC;
  if (EC) {
    const t = S.contratos.find((c) => c.id === EC);
    if (!t) {
      EC = null;
      return toast("El contrato ya no existe. Recarga e inténtalo de nuevo.");
    }
    if (t.fin < today()) return toast("Los contratos históricos no se pueden modificar");
    Object.assign(t, d);
  } else {
    idc = nxl(S.contratos, "CTR-", 4);
    S.contratos.push({ id: idc, ...d });
  }
  if (vig && ini <= today() && fin >= today()) {
    const s = S.sedes.find((x) => x.id === sid);
    if (s) s.costo = m;
  }
  EC = null;
  save("Contrato guardado");
  R();
}
function delCtr(id) {
  const contrato = S.contratos.find((c) => c.id === id);
  if (contrato?.fin < today()) return toast("Los contratos históricos no se pueden eliminar");
  S.contratos = S.contratos.filter((c) => c.id !== id);
  save("Contrato eliminado");
  R();
}

if (
  window.__ERP_CONFIG__?.supabaseUrl === "https://yiredilknlwbzwvwlqyx.supabase.co" ||
  (location.origin === "http://127.0.0.1:3102" && window.__ERP_CONFIG__?.supabaseUrl === "http://127.0.0.1:54321")
) {
  Object.defineProperty(window, "__ERP_QA_PERSONAL__", {
    configurable: true,
    value: Object.freeze({
      probarHorasFuturasQA() {
        if (typeof U === "undefined" || U?.rol !== "ADM") {
          throw new Error("La prueba de horas semanales requiere una sesión administradora QA.");
        }
        const p = S.personal.find((x) => Number(x.activo) === 1 && Number(x.precio) > 0);
        const h = S.hor.find((x) => hrs(x) > 0);
        if (!p || !h) throw new Error("No hay personal con tarifa y horario válido para la prueba QA.");
        const hoy = today();
        const [y, m, d] = hoy.split("-").map(Number);
        const fecha = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
        const original = S.asis;
        const antes = hsem(p);
        try {
          S.asis = [...original, { t: "P", ref: p.id, ok: true, f: fecha, h: h.id }];
          const despues = hsem(p);
          return { hoy, fecha, diferencia: despues - antes };
        } finally {
          S.asis = original;
        }
      },
    }),
  });
}

const hsem = (p) => {
  const hoy = today();
  const [y, m, day] = hoy.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const w = d.toISOString().slice(0, 10);
  return S.asis
    .filter((x) => x.t === "P" && x.ref === p.id && x.ok && x.f >= w && x.f <= hoy)
    .reduce((t, x) => t + hrs(S.hor.find((h) => h.id === x.h) || { ini: "0:00", fin: "0:00" }), 0);
};
