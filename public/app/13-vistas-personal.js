/* [ERP 13/18] 13-vistas-personal.js — Vistas de Personal, configuración tarifaria y operaciones de planilla. */
/* ==================================================================
   PERSONAL Y PLANILLAS (pestañas: Datos Generales · Contratos · Pagos y Liquidaciones)
   ================================================================== */
const PTIPOS = ["Planilla", "Locación de servicios", "Por horas"],
  PJOR = ["Tiempo completo", "Tiempo parcial", "Por horas"];
const perSedes = (id) => S.psedes.filter((x) => x.pid === id),
  perCert = (id) => S.pcert.filter((x) => x.pid === id),
  certEst = (c) => (c.ven && c.ven < today() ? "Vencida" : "Vigente"),
  nomP = (id) => (S.personal.find((p) => p.id === id) || {}).nom || id;
const perFotoHtml = () =>
  IMG_OK.test(PFOTO || "")
    ? `<img src="${esc(PFOTO)}" alt="Foto del personal" class="per-foto">`
    : `<div class="per-ph" role="img" aria-label="Foto del personal (sin foto)"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="24" r="12.5"/><path d="M6 60c0-15 11.6-24 26-24s26 9 26 24z"/></svg></div>`;
function perFotoSel(el) {
  const f = el.files && el.files[0];
  if (!f || !/^image\/(jpeg|png)$/.test(f.type)) return toast("Elige una imagen JPG o PNG");
  const rd = new FileReader();
  rd.onerror = () => toast("No se pudo leer la imagen");
  rd.onload = () => {
    const img = new Image();
    img.onerror = () => toast("No se pudo leer la imagen");
    img.onload = () => {
      const z = Math.min(1, 320 / Math.max(img.width, img.height)),
        c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * z));
      c.height = Math.max(1, Math.round(img.height * z));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL("image/jpeg", 0.8);
      if (!IMG_OK.test(d)) return toast("La imagen es demasiado grande");
      PFOTO = d;
      const b = $("#p_fp");
      if (b) b.innerHTML = perFotoHtml();
      const t = $("#p_ft");
      if (t) t.textContent = "Cambiar foto";
    };
    img.src = rd.result;
  };
  rd.readAsDataURL(f);
  el.value = ""; // permite volver a elegir el mismo archivo
}
/* Resumen de horario y horas semanales de una persona en una sede, calculado desde Horarios */
function autoSede(pid, sid) {
  const g = {};
  S.hor
    .filter((h) => h.sede === sid && h.est !== "Inactivo" && h.profs.includes(pid) && +h.dia >= 1)
    .forEach((h) => (g[h.ini + "-" + h.fin] = (g[h.ini + "-" + h.fin] || new Set()).add(+h.dia)));
  const e = Object.entries(g);
  return {
    resumen: e
      .map(([k, ds]) => [...ds].sort((a, b) => a - b).map((d) => DIAS[d]).join(" · ") + " " + k)
      .join(" / "),
    horas: e.reduce((t, [k, ds]) => t + ds.size * hrs({ ini: k.slice(0, 5), fin: k.slice(6) }), 0),
  };
}
const perSedTxt = (p) =>
  perSedes(p.id)
    .map((x) => sn(x.sede))
    .join(", ") ||
  [...new Set(S.hor.filter((h) => h.profs.includes(p.id)).map((h) => sn(h.sede)))].join(", ") ||
  "-";
VW.personal = () =>
  `<div class=card>${tabs(
    PERT,
    [
      ["d", "Datos Generales"],
      ["c", "Contratos"],
      ["s", "Asignación de Sedes"],
      ["k", "Certificaciones"],
      ["a", "Asistencia"],
      ["p", "Pagos y Liquidaciones"],
    ],
    "perTab",
  )}</div>` + ({ c: perCtr, s: perSedesTab, k: perCertTab, a: perAsisTab, p: perPay }[PERT] || perDatos)();
let PAM = "";
const perSelHtml = () => {
  if (!EP && S.personal[0]) EP = S.personal[0].id; // en estas pestañas siempre hay una persona elegida
  return `<div class=card><div class=fg>${fl("Personal / Entrenador", `<select id=per_sel data-ch=perSel>${o(S.personal.map((p) => [p.id, `${p.nom} (${p.id})`]), EP)}</select>`)}</div></div>`;
};
const perVacio = '<div class=card><p class=mu>Aún no hay personal registrado. Regístralo en «Datos Generales».</p></div>';
function perSedesTab() {
  if (!S.personal.length) return perVacio;
  const sel = perSelHtml(), SL = perSedes(EP), th = SL.reduce((t, x) => t + (+x.hs || 0), 0);
  return sel + `<div class=card><h3>Sedes asignadas</h3>${tbl(["Sede", "Horario", "Horas por semana", ""], SL.map((x) => `<tr><td>${esc(sn(x.sede))}</td><td>${esc(x.hr)}</td><td>${esc(x.hs)}</td><td><button class="s r act" data-f=perSedDel data-i="${esc(x.id)}" title="Quitar" aria-label="Quitar">${iac("trash")}</button></td></tr>`))}<p class=mu>Total de horas por semana: <b>${th}</b></p></div><div class=card><h3>Asignar una sede</h3><div class=fg>${fl("Sede", `<select id=ps_s>${o(S.sedes.filter((s) => sedEst(s) === "Activa").map((s) => [s.id, s.nombre]))}</select>`)}${fl("Horario (si lo dejas vacío se toma de Horarios)", '<input id=ps_h>')}${fl("Horas por semana", '<input id=ps_r type=number min=0 max=168 step=0.01>')}</div><button data-f=perSedAdd>Asignar sede</button></div>`;
}
function perCertTab() {
  if (!S.personal.length) return perVacio;
  const sel = perSelHtml(), CL = perCert(EP);
  return sel + `<div class=card><h3>Certificaciones y licencias</h3>${tbl(["Certificación", "Entidad emisora", "Vencimiento", "Estado", ""], CL.map((x) => `<tr><td>${esc(x.cert)}</td><td>${esc(x.ent)}</td><td>${esc(x.ven || "-")}</td><td><span class="b ${certEst(x) === "Vigente" ? "ok" : "no"}">${certEst(x)}</span></td><td><button class="s r act" data-f=perCerDel data-i="${esc(x.id)}" title="Quitar" aria-label="Quitar">${iac("trash")}</button></td></tr>`))}</div><div class=card><h3>Agregar certificación</h3><div class=fg>${fl("Certificación o licencia *", '<input id=pc_c>')}${fl("Entidad emisora", '<input id=pc_e>')}${fl("Fecha de vencimiento", '<input id=pc_v type=date>')}</div><button data-f=perCerAdd>Agregar</button></div>`;
}
function perAsisTab() {
  if (!S.personal.length) return perVacio;
  const sel = perSelHtml(), mes = PAM || today().slice(0, 7), p = S.personal.find((x) => x.id === EP) || {},
    L = S.asis.filter((x) => x.t === "P" && x.ref === EP && String(x.f).startsWith(mes)).sort((a, b) => String(a.f).localeCompare(String(b.f))),
    hor = (x) => S.hor.find((h) => h.id === x.h), horas = (x) => (hor(x) ? hrs(hor(x)) : 0),
    tot = L.filter((x) => x.ok).reduce((t, x) => t + horas(x), 0);
  return sel + `<div class=card><div class=row><h3 class="u-m-0 u-flex-1">Asistencia de ${esc(p.nom || "")}</h3><label>Mes <input id=pa_mes type=month value="${esc(mes)}" data-ch=perAsisMes></label></div>${tbl(["Fecha", "Horario", "Estado", "Horas"], L.map((x) => { const h = hor(x); return `<tr><td>${esc(x.f)}</td><td>${h ? esc(`${sn(h.sede)} · ${dn(h.dep)} ${h.cat} · ${h.ini}-${h.fin}`) : "-"}</td><td><span class="b ${x.ok ? "ok" : "no"}">${x.ok ? "Asistió" : "Faltó"}</span></td><td>${x.ok ? horas(x).toFixed(2) : "-"}</td></tr>`; }))}<p><b>Total de horas del mes: ${tot.toFixed(2)}</b></p></div>`;
}
const perTbl = () => {
  const q = PQ.toLowerCase(),
    L = S.personal.filter(
      (p) => !q || `${p.id} ${p.dni} ${p.nom} ${p.rol} ${p.esp}`.toLowerCase().includes(q),
    );
  return tbl(
    ["Código", "DNI", "Nombres", "Rol", "Especialidad", "Sedes", "Contrato", "Tarifa (S/)", "Estado", ""],
    L.map((p) => {
      const id = esc(p.id);
      return `<tr><td>${id}</td><td>${esc(p.dni)}</td><td>${esc(p.nom)}</td><td>${esc(p.rol)}</td><td>${esc(p.esp)}</td><td>${esc(perSedTxt(p))}</td><td>${esc(p.tc || "-")}</td><td>${+p.precio ? (+p.precio).toFixed(2) : "--"}</td><td><span class="b ${p.activo ? "ok" : "no"}">${p.activo ? "Activo" : "Inactivo"}</span></td><td><button class="s g act" data-f=perVer data-i="${id}" title="Ver ficha" aria-label="Ver ficha">${iac("eye")}</button> <button class="s g act" data-f=perAsig data-i="${id}" title="Asignar sede y horario" aria-label="Asignar sede y horario">${iac("user")}</button> <button class="s g act" data-f=perEd data-i="${id}" title="Modificar" aria-label="Modificar">${iac("edit")}</button> <button class="s act ${p.activo ? "ban" : "g"}" data-f=togP data-i="${id}" title="${p.activo ? "Desactivar" : "Activar"}" aria-label="${p.activo ? "Desactivar" : "Activar"}">${p.activo ? iac("block") : iac("check")}</button></td></tr>`;
    }),
  );
};
function perDatos() {
  const e = S.personal.find((p) => p.id === EP) || {},
    dg = "data-in=digits inputmode=numeric",
    act = S.personal.filter((p) => p.activo).length;
  const form = `<div class=card><h3>${EP ? "Modificar " + esc(EP) : "Información del personal"}</h3><div class=pform><div class=pfoto><div id=p_fp>${perFotoHtml()}</div><label class=fbtn>${iac("upload")}<span id=p_ft>${IMG_OK.test(PFOTO || "") ? "Cambiar foto" : "Subir foto"}</span><input id=p_f type=file accept="image/jpeg,image/png" data-ch=perFoto hidden></label></div><div class=fg>${fl("DNI *", `<input id=p_d maxlength=8 ${dg} value="${esc(e.dni || "")}">`)}${fl("Nombres y apellidos *", `<input id=p_n value="${esc(e.nom || "")}">`)}${fl("Teléfono", `<input id=p_t maxlength=9 ${dg} value="${esc(e.tel || "")}">`)}${fl("Correo", `<input id=p_m type=email value="${esc(e.correo || "")}">`)}${fl(
    "Rol / Cargo *",
    "<select id=p_r>" +
      o(
        [
          ["ENT", "Entrenador"],
          ["ADM", "Administrador"],
          ["REC", "Recepcionista"],
        ],
        e.rol,
      ) +
      "</select>",
  )}${fl("Especialidad", `<input id=p_e value="${esc(e.esp || "")}">`)}${fl("Tipo de contrato *", "<select id=p_tc>" + o(PTIPOS.map((x) => [x, x]), e.tc, "Seleccionar...") + "</select>")}${fl("Fecha de inicio *", `<input id=p_fi type=date value="${esc(e.fi || "")}">`)}${fl("Fecha de fin", `<input id=p_ff type=date value="${esc(e.ff || "")}">`)}${fl("Sueldo fijo (S/)", `<input id=p_sf type=number min=0 value="${esc(e.sf ?? 0)}">`)}${fl("Tarifa por hora (S/) *", `<input id=p_p type=number min=0 value="${esc(e.precio ?? "")}">`)}${fl("Jornada / Régimen", "<select id=p_j>" + o(PJOR.map((x) => [x, x]), e.jor, "Seleccionar...") + "</select>")}${fl(
    "Estado *",
    "<select id=p_a>" +
      o(
        [
          ["1", "Activo"],
          ["0", "Inactivo"],
        ],
        e.id ? (e.activo ? "1" : "0") : "1",
      ) +
      "</select>",
  )}<div class=fchk><span class=fchk-l>Varias sedes</span><label class="chk fchk-box"><input type=checkbox id=p_mv ${e.mv ? "checked" : ""}><span>Permite dictar en varias sedes</span></label></div></div></div><div class=row><button data-f=addPer>${EP ? "Guardar cambios" : "Guardar"}</button>${EP ? "<button class=g data-f=cancelPer>Cancelar</button>" : ""}</div></div>`;
  return `${form}<div class=card><div class=row><h3 class="u-m-0 u-flex-1">Personal registrado</h3><input id=p_q data-in=perQ placeholder="Buscar por DNI, nombre, cargo o especialidad..." value="${esc(PQ)}"></div><div id=per_t>${perTbl()}</div><div class=row><button class=g data-f=cp data-i=personal>Copiar para Excel</button></div><p><b>Total de personal: ${S.personal.length} · Activos: ${act} · Inactivos: ${S.personal.length - act}</b></p></div>`;
}
function addPer() {
  const n = limpiar(v("p_n"), 60),
    d = v("p_d"),
    r = v("p_r"),
    mail = v("p_m"),
    tc = v("p_tc"),
    fi = v("p_fi"),
    ff = v("p_ff"),
    jor = v("p_j"),
    est = v("p_a"),
    pr = monto(v("p_p") || 0),
    sf = monto(v("p_sf") || 0);
  if (!RX.nombre.test(n) || !RX.dni.test(d))
    return toast("Nombre válido (solo letras) y DNI de 8 dígitos son obligatorios");
  if (v("p_t") && !RX.cel.test(v("p_t"))) return toast("Teléfono: hasta 9 dígitos");
  if (mail && !RX.mail.test(mail)) return toast("Correo inválido");
  if (!["ENT", "ADM", "REC"].includes(r)) return toast("Rol inválido");
  if (pr === null || sf === null) return toast("Tarifa o sueldo fijo inválido");
  if ((tc && !PTIPOS.includes(tc)) || (jor && !PJOR.includes(jor))) return toast("Contrato o jornada inválidos");
  if (!["1", "0"].includes(est)) return toast("Estado inválido");
  const anterior = EP ? S.personal.find((p) => p.id === EP) : null;
  if (EP && !anterior) return toast("El personal ya no existe. Recarga e inténtalo de nuevo.");
  const contratoModificado = !anterior ||
    tc !== (anterior.tc || "") ||
    fi !== (anterior.fi || "") ||
    ff !== (anterior.ff || "") ||
    pr !== (+anterior.precio || 0) ||
    sf !== (+anterior.sf || 0) ||
    jor !== (anterior.jor || "");
  const reactivando = !!anterior && est === "1" && Number(anterior.activo) !== 1;
  const validarContrato = contratoModificado || reactivando;
  // Los registros antiguos incompletos pueden editarse en campos ajenos al contrato.
  // Cualquier contrato nuevo, cambio contractual o reactivación sí exige datos completos.
  if (validarContrato && (!tc || !fi))
    return toast("Tipo de contrato y fecha de inicio son obligatorios");
  if ((fi && !fechaOk(fi)) || (ff && !fechaOk(ff))) return toast("Fecha inválida");
  if (fi && ff && ff < fi) return toast("La fecha de fin no puede ser anterior al inicio");
  if (validarContrato && est === "1" && ff && ff < today())
    return toast("No puedes guardar o activar un contrato con fecha de fin vencida");
  if (S.personal.some((p) => p.dni === d && p.id !== EP)) return toast("Ese DNI ya está registrado");
  const x = {
    nom: n,
    dni: d,
    tel: v("p_t"),
    esp: limpiar(v("p_e"), 60),
    rol: r,
    precio: pr,
    correo: mail,
    tc,
    fi,
    ff,
    sf,
    jor,
    mv: $("#p_mv").checked,
    foto: IMG_OK.test(PFOTO || "") ? PFOTO : "",
    activo: +est,
  };
  let mensajeExitoPersonal = "";
  if (EP) {
    const t = anterior;
    Object.assign(t, x);
    EP = null;
    PFOTO = "";
    mensajeExitoPersonal = "Personal actualizado";
  } else {
    const id = `PER-${r}-${nx("PER-" + r, 4)}`;
    S.personal.push({ id, ...x });
    EP = id;
    mensajeExitoPersonal = "Personal guardado: ya puedes asignarle sedes y certificaciones";
  }
  save(mensajeExitoPersonal);
  R();
}
function perSedAdd() {
  const sid = v("ps_s");
  if (!S.sedes.some((s) => s.id === sid)) return toast("Elige una sede");
  if (perSedes(EP).some((x) => x.sede === sid)) return toast("Esa sede ya está asignada");
  const p = S.personal.find((x) => x.id === EP);
  if (!p) return;
  if (!p.mv && perSedes(EP).length) return toast("Esta persona no permite dictar en varias sedes");
  const a = autoSede(EP, sid),
    hr = limpiar(v("ps_h"), 80) || a.resumen,
    hs = v("ps_r") === "" ? a.horas : monto(v("ps_r"));
  if (hs === null || hs > 168) return toast("Las horas semanales deben estar entre 0 y 168.");
  S.psedes.push({ id: uid(), pid: EP, sede: sid, hr, hs });
  save("Sede asignada");
  R();
}
function perSedDel(id) {
  S.psedes = S.psedes.filter((x) => x.id !== id);
  save();
  R();
}
function perCerAdd() {
  const c = limpiar(v("pc_c"), 80),
    ven = v("pc_v");
  if (!c) return toast("Ingresa la certificación");
  if (ven && !fechaOk(ven)) return toast("Fecha de vencimiento inválida");
  const x = { id: uid(), pid: EP, cert: c, ent: limpiar(v("pc_e"), 60), ven };
  x.est = certEst(x);
  S.pcert.push(x);
  save("Certificación agregada");
  R();
}
function perCerDel(id) {
  S.pcert = S.pcert.filter((x) => x.id !== id);
  save();
  R();
}
function perCtr() {
  const hoy = new Date(today() + "T00:00:00"),
    dd = (f) => Math.ceil((new Date(f + "T00:00:00") - hoy) / 864e5);
  return `<div class=card><h3>Contratos del personal</h3>${tbl(
    ["Código", "Nombres", "Tipo", "Inicio", "Fin", "Situación", "Sueldo fijo", "Tarifa/h", "Jornada", ""],
    S.personal.map((p) => {
      const k = p.ff ? dd(p.ff) : null,
        st = k === null ? ["ok", "Indefinido"] : k < 0 ? ["no", "Vencido"] : k <= 30 ? ["no", `Vence en ${k} d`] : ["ok", "Vigente"];
      return `<tr><td>${esc(p.id)}</td><td>${esc(p.nom)}</td><td>${esc(p.tc || "-")}</td><td>${esc(p.fi || "-")}</td><td>${esc(p.ff || "-")}</td><td><span class="b ${st[0]}">${st[1]}</span></td><td>${money(p.sf)}</td><td>${money(p.precio)}</td><td>${esc(p.jor || "-")}</td><td><button class="s g act" data-f=perEd data-i="${esc(p.id)}" title="Modificar" aria-label="Modificar">${iac("edit")}</button></td></tr>`;
    }),
  )}</div>`;
}
let PER_PLANILLA_CACHE = null;
const periodoPlanilla = () => today().slice(0, 7) + "-01";
async function sincronizarVistaPlanilla(id, fecha = "") {
  const planilla = (PER_PLANILLA_CACHE?.planillas || []).find((p) => p.id === id);
  const meses = [planilla?.periodo?.slice(0, 7), fecha?.slice(0, 7)].filter(Boolean);
  await refrescarCachePlanillasUtilidad(meses);
  await renderPlanillasEnPersonal();
}
const msgPlanilla = (m) => /schema cache|Could not find the function/i.test(m) ? "Las planillas aún no están habilitadas en esta base de datos. Pide al administrador técnico que aplique las actualizaciones pendientes." : m;
async function pedirDashboardPlanillas(periodo) {
  if (!/^\d{4}-\d{2}-01$/.test(periodo || "")) throw new Error("Selecciona un mes válido.");
  const r = await sb("/rest/v1/rpc/erp_dashboard_planillas", {
    method: "POST", body: JSON.stringify({ p_mes: periodo }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(msgPlanilla(body.message || body.msg || "No se pudo consultar la conciliación de planillas."));
  return body;
}
const periodoDesdeMes = (mes) => /^\d{4}-\d{2}$/.test(mes || "") ? mes + "-01" : periodoPlanilla();
function tablaConciliacion(data) {
  const rows = (data?.planillas || []).map((p) => {
    const estado = estadoPlanillaUI(p), emitida = estado !== "BORRADOR";
    const etiquetas = { BORRADOR: "Borrador · sin devengo", EMITIDA: "Emitida", PARCIALMENTE_PAGADA: "Parcialmente pagada", PAGADA: "Pagada", ANULADA: "Anulada" };
    return `<tr><td>${esc(p.nombre || p.personal_id)}</td><td>${esc(p.personal_id)}</td><td>${esc(p.periodo)}</td><td>${emitida ? esc(p.emitido_en || "—") : "—"}</td><td>${emitida ? esc(p.fecha_contable || "—") : "—"}</td><td><span class="b ${estado === "PAGADA" ? "ok" : estado === "ANULADA" ? "no" : ""}">${etiquetas[estado]}</span></td><td>${emitida ? money(p.devengo) : "—"}</td><td>${emitida ? money(p.pagado_neto) : "—"}</td><td>${emitida ? money(p.saldo) : "—"}</td><td>${esc((p.sedes || []).map((s) => s.nombre || s.id).join(", ") || "—")}</td></tr>`;
  });
  return tbl(["Personal", "Código", "Periodo de servicio", "Emitida en", "Fecha contable", "Estado", "Devengo", "Pagado neto acumulado", "Saldo actual", "Sede de imputación"], rows);
}
function estadoPlanillaUI(p) {
  if (p.estado === "ANULADA") return "ANULADA";
  if (p.estado === "BORRADOR") return "BORRADOR";
  const total = Number(p.devengo) || 0, neto = Number(p.pagado_neto) || 0, saldo = Number(p.saldo);
  if ((p.saldo !== null && p.saldo !== "" && Number.isFinite(saldo) && saldo <= 0.009) || (p.devengo !== null && p.devengo !== "" && total - neto <= 0.009)) return "PAGADA";
  if (neto > 0.009) return "PARCIALMENTE_PAGADA";
  return "EMITIDA";
}
function tablaMovimientosPlanilla(movimientos, permitirReversion = false) {
  return tbl(["Tipo", "Fecha efectiva", "Importe", "Planilla", "Caja", "Referencia", "Acción"],
    (movimientos || []).map((m) => `<tr><td>${m.legacy ? "Egreso legado" : m.tipo === "E" ? "Egreso" : "Recuperación"}</td><td>${esc(m.fecha)}</td><td>${money(m.monto)}</td><td>${esc(m.planilla_id || "—")}</td><td>${esc(m.caja_id || "—")}</td><td>${esc(m.referencia)}</td><td>${permitirReversion && m.pago_id ? `<button class="s g planilla-reversion" data-f=planillaRevertir data-i="${esc(m.pago_id)}">Revertir pago</button>` : m.legacy ? "Sin vínculo de planilla" : "—"}</td></tr>`));
}
function dashboardPlanillas() {
  return `<div class=card id=planillas_dashboard><div class=row><h3 class="u-m-0 u-flex-1">Planillas · conciliación gerencial</h3><label>Mes <input id=planillas_dash_mes type=month value="${today().slice(0, 7)}"></label><button class=g data-f=planillasDash>Actualizar</button></div><div id=planillas_dash_data><p class=mu>Actualiza para consultar la conciliación persistida de Supabase.</p></div></div>`;
}
function pintarDashboardPlanillas(data, target = "#planillas_dash_data", permitirReversion = false) {
  const el = $(target);
  if (!el) return;
  const ajustes = tbl(["Fecha contable", "Planilla", "Ajuste", "Motivo"], (data.ajustes || []).map((a) => `<tr><td>${esc(a.fecha_contable)}</td><td>${esc(a.planilla_id)}</td><td>${money(a.monto)}</td><td>${esc(a.motivo)}</td></tr>`));
  const estadoPeriodo = data.formalizado
    ? (data.periodo_parcialmente_formalizado ? "Parcialmente formalizado: emisión y estimación pendiente" : "Planilla emitida")
    : "Sin planilla emitida";
  el.innerHTML = `<p class=mu>Vigencia tarifaria: ${data.vigencia_configurada ? "configurada" : "no configurada"} · Formalización del periodo: ${estadoPeriodo}. Los borradores no generan devengo ni sustituyen la estimación.</p><div class="grid t3"><div><b>Devengo neto del mes</b><p>${money(data.devengo)}</p><small>Ajustes contables ${money(data.ajustes_contables)}</small></div><div><b>Efectivo neto del mes</b><p>${money((+data.efectivo_egresos || 0) - (+data.efectivo_recuperaciones || 0) - (+data.efectivo_recuperaciones_legacy || 0))}</p><small>Pagos vinculados ${money(data.efectivo_egresos_transaccionales)} · Caja manual legado ${money(data.efectivo_egresos_legacy)} · Recuperaciones ${money(data.efectivo_recuperaciones)} · Devoluciones manuales ${money(data.efectivo_recuperaciones_legacy)}</small></div><div><b>Saldo actual acumulado</b><p>${money(data.saldo_actual)}</p><small>Saldo del período de servicio ${money(data.saldo_periodo)} · Saldo acumulado al cierre ${money(data.saldo_al_cierre)}</small></div></div>${tablaConciliacion(data)}<h4>Ajustes contables</h4>${ajustes}<h4>Movimientos efectivos de Caja</h4>${tablaMovimientosPlanilla(data.movimientos, permitirReversion)}<p class=mu>El devengo se atribuye al periodo de servicio; la fecha de emisión y la fecha contable se muestran por separado. El saldo al cierre incluye obligaciones contabilizadas y eventos efectivos hasta ese corte; eventos posteriores no reescriben cierres históricos.</p>`;
}
async function cargarDashboardPlanillas() {
  const el = $("#planillas_dash_data");
  if (el) el.innerHTML = '<p class=mu>Consultando Supabase…</p>';
  try { pintarDashboardPlanillas(await pedirDashboardPlanillas(periodoDesdeMes($("#planillas_dash_mes")?.value))); }
  catch (error) { if (el) el.innerHTML = `<p class=bad>${esc(error.message)}</p>`; }
}
/* ---- Liquidación mensual simple (tabla por persona + boleta). Usa los mismos RPC de planillas. ---- */
const LIQ = { calc: {}, nota: {} };
const liqPeriodo = () => periodoDesdeMes($("#liq_mes")?.value || today().slice(0, 7));
const liqPlanilla = (pid) => (PER_PLANILLA_CACHE?.planillas || []).find((p) => p.personal_id === pid && p.periodo === liqPeriodo() && p.estado !== "ANULADA");
const liqHoras = (c) => (c?.lineas || []).filter((l) => l.tipo === "HORA").reduce((s, l) => s + (+l.minutos || 0), 0) / 60;
const liqImporte = (c, hora) => (c?.lineas || []).filter((l) => (l.tipo === "HORA") === hora).reduce((s, l) => s + (+l.monto || 0), 0);
const liqTotal = (p) => { const pl = liqPlanilla(p.id), c = LIQ.calc[pl?.id]; return c ? +c.total : pl && pl.estado !== "BORRADOR" ? +pl.devengo || 0 : null; };
function perPay() {
  const sedes = S.sedes.filter((s) => sedEst(s) === "Activa").map((s) => [s.id, s.nombre]);
  return `<div class=card><div class=row><h3 class="u-m-0 u-flex-1">Liquidación mensual de personal</h3><label>Periodo <input id=liq_mes type=month value="${today().slice(0, 7)}"></label></div><p class=mu>1) Genera las liquidaciones del mes. 2) Revisa los importes y abre la boleta de cada persona. 3) Paga todo desde Caja.</p><div id=liq_botones hidden class=row><button data-f=liqGenerar>Generar liquidaciones del mes</button><button class=g data-f=liqCargar>Actualizar</button></div><div id=liq_data><p class=mu>Consultando…</p></div><div id=liq_pago hidden class=row>${fl("Sede de Caja", `<select id=liq_sede>${o(sedes)}</select>`)}<button data-f=liqPagar>Emitir y pagar en Caja</button><button class=g data-f=liqExcel>Exportar a Excel</button></div></div>`;
}
function liqRender() {
  const el = $("#liq_data"); if (!el) return;
  ["#liq_botones", "#liq_pago"].forEach((s) => { if ($(s)) $(s).hidden = false; });
  const act = S.personal.filter((p) => p.activo);
  const vacio = act.length && !act.some((p) => liqPlanilla(p.id)) ? '<p class=mu><b>Aún no hay liquidaciones para este mes.</b> Pulsa «Generar liquidaciones del mes» para calcularlas.</p>' : "";
  let total = 0;
  const rows = act.map((p) => {
    const pl = liqPlanilla(p.id), c = LIQ.calc[pl?.id], t = liqTotal(p), est = pl ? estadoPlanillaUI(pl) : "SIN_GENERAR";
    if (t) total += t;
    const etiqueta = { SIN_GENERAR: "Sin generar", BORRADOR: "Calculada", EMITIDA: "Emitida", PARCIALMENTE_PAGADA: "Pago parcial", PAGADA: "Pagada" }[est] || est;
    const nota = LIQ.nota[p.id] ? `<br><small class=bad>${esc(LIQ.nota[p.id])}</small>` : "";
    return `<tr><td>${esc(p.id)}</td><td>${esc(p.nom)}</td><td>${esc(p.rol || "")}</td><td>${esc(p.jor || "-")}</td><td>${c ? liqHoras(c).toFixed(2) + " h" : "—"}</td><td>${c ? money(liqImporte(c, false)) : "—"}</td><td>${c ? money(liqImporte(c, true)) : "—"}</td><td><b>${t === null ? "—" : money(t)}</b></td><td><span class="b ${est === "PAGADA" ? "ok" : ""}">${etiqueta}</span>${nota}</td><td><button class="s g" data-f=liqPago data-i="${esc(p.id)}">Definir pago</button></td><td>${t ? `<button class="s g act" data-f=liqBoleta data-i="${esc(p.id)}" title="Boleta" aria-label="Boleta">${iac("edit")}</button>` : ""}</td></tr>`;
  });
  el.innerHTML = vacio + tbl(["Código", "Personal", "Rol", "Jornada", "Horas dictadas", "Sueldo fijo", "Horas pagadas", "Total neto", "Estado", "Tarifa", "Boleta"], rows) + `<p class=u-ta-r><b>Total planilla del mes: ${money(total)}</b></p>`;
}
async function liqCargar() {
  try {
    PER_PLANILLA_CACHE = await pedirDashboardPlanillas(liqPeriodo());
    for (const pl of PER_PLANILLA_CACHE.planillas || []) {
      if (pl.estado !== "BORRADOR" || LIQ.calc[pl.id]) continue;
      try { LIQ.calc[pl.id] = await ejecutarPlanillaRpc("erp_calcular_borrador_planilla", { p_planilla_id: pl.id }); delete LIQ.nota[pl.personal_id]; }
      catch (e) { LIQ.nota[pl.personal_id] = e.message; }
    }
  } catch (e) { const el = $("#liq_data"); if (el) el.innerHTML = `<p class=bad>${esc(e.message)}</p>`; return; }
  liqRender();
}
async function liqGenerar() {
  await liqCargar();
  const nuevos = S.personal.filter((p) => p.activo && !liqPlanilla(p.id));
  for (const p of nuevos) {
    const sedes = S.psedes.filter((x) => x.pid === p.id), parametros = sedes.length === 1 ? { asignaciones: [{ sede_id: sedes[0].sede, porcentaje: 100 }] } : {}; // varias sedes: el reparto % lo decide el usuario en Avanzado
    try { await ejecutarPlanillaRpc("erp_crear_borrador_planilla", { p_personal_id: p.id, p_periodo: liqPeriodo(), p_parametros: parametros }); delete LIQ.nota[p.id]; }
    catch (e) { LIQ.nota[p.id] = e.message; }
  }
  await liqCargar();
  toast("Liquidaciones generadas; revisa las filas con aviso.");
}
async function liqPagar() {
  const sede = v("liq_sede"), listas = S.personal.filter((p) => { const pl = liqPlanilla(p.id); return pl && LIQ.calc[pl.id] || pl && ["EMITIDA", "PARCIALMENTE_PAGADA"].includes(estadoPlanillaUI(pl)); });
  if (!sede || !listas.length) return toast("No hay liquidaciones listas para pagar o falta la sede de Caja.");
  if (!confirm(`Se emitirán y pagarán ${listas.length} liquidaciones desde la Caja seleccionada. La emisión congela los importes. ¿Continuar?`)) return;
  for (const p of listas) {
    let pl = liqPlanilla(p.id);
    try {
      if (pl.estado === "BORRADOR") { await ejecutarPlanillaRpc("erp_emitir_planilla", { p_planilla_id: pl.id }); await liqCargar(); pl = liqPlanilla(p.id); }
      const saldo = +pl.saldo;
      if (!(saldo > 0)) continue;
      const fecha = today(), ref = `Liquidación ${pl.periodo.slice(0, 7)} ${p.id}`;
      const operacion = await idOperacionPlanilla("pago", JSON.stringify([pl.id, saldo, fecha, sede, ref]));
      await ejecutarPlanillaRpc("erp_pagar_planilla", { p_planilla_id: pl.id, p_operacion_id: operacion, p_monto: saldo, p_fecha: fecha, p_sede_caja_id: sede, p_referencia: ref });
      delete LIQ.nota[p.id];
    } catch (e) { LIQ.nota[p.id] = e.message; }
  }
  PER_PLANILLA_CACHE = null; await liqCargar();
  toast("Proceso de pago terminado; revisa las filas con aviso.");
}
function liqPago(id) {
  const p = S.personal.find((x) => x.id === id); if (!p) return;
  const [y, m] = today().split("-").map(Number), sig = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`, fijo = +p.sf > 0;
  modal(`<h3>Definir pago de ${esc(p.nom)}</h3><div class=fg>${fl("¿Cómo se le paga?", `<select id=lp_tipo>${o([["POR_HORAS", "Por horas dictadas"], ["SUELDO_FIJO", "Sueldo fijo mensual"]], fijo ? "SUELDO_FIJO" : "POR_HORAS")}</select>`)}${fl("Monto en S/ (por hora o por mes)", `<input id=lp_monto type=number min="0.01" step="0.01" value="${esc((fijo ? p.sf : p.precio) || "")}">`)}${fl("Rige desde", `<input id=lp_desde type=date min="${today()}" value="${sig}">`)}</div><button data-f=liqPagoGuardar data-i="${esc(id)}">Guardar</button><p class=mu>La tarifa no puede empezar en una fecha pasada. Para liquidar un mes completo, que rija desde el día 1.</p>`);
}
async function liqPagoGuardar(id) {
  const tipo = v("lp_tipo"), importe = monto(v("lp_monto")), desde = v("lp_desde");
  if (!importe || importe <= 0 || !fechaOk(desde) || desde < today()) return toast("Escribe un monto válido y una fecha de hoy en adelante.");
  try {
    await ejecutarPlanillaRpc("erp_registrar_vigencia_tarifaria_personal", { p_personal_id: id, p_modalidad: tipo, p_vigente_desde: desde, p_moneda: "PEN", p_tarifa_hora: tipo === "POR_HORAS" ? importe : null, p_sueldo_fijo: tipo === "SUELDO_FIJO" ? importe : null, p_periodo_sueldo: tipo === "SUELDO_FIJO" ? "MES" : null, p_horas_incluidas_fijo: null, p_unidad_horas_incluidas: null }, "Tarifa guardada.");
    cl(); delete LIQ.nota[id]; await liqCargar();
  } catch (e) { toast(e.message); }
}
function liqExcel() {
  const filas = S.personal.filter((p) => p.activo).map((p) => { const c = LIQ.calc[liqPlanilla(p.id)?.id], t = liqTotal(p); return [p.id, p.nom, p.rol || "", p.jor || "", c ? liqHoras(c).toFixed(2) : "", c ? liqImporte(c, false).toFixed(2) : "", c ? liqImporte(c, true).toFixed(2) : "", t === null ? "" : t.toFixed(2)]; });
  const cel = (x) => { const s = String(x ?? ""); return '"' + (/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
  const csv = "\ufeff" + [["Código", "Personal", "Rol", "Jornada", "Horas dictadas", "Sueldo fijo", "Horas pagadas", "Total neto"], ...filas].map((f) => f.map(cel).join(";")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = `planilla-${liqPeriodo().slice(0, 7)}.csv`; a.click(); URL.revokeObjectURL(a.href);
}
const UNI = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
const DEC = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"], CEN = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
function numLetras(n) {
  if (n === 0) return "cero"; if (n === 100) return "cien";
  if (n < 30) return UNI[n]; if (n < 100) return DEC[Math.floor(n / 10)] + (n % 10 ? " y " + UNI[n % 10] : "");
  if (n < 1000) return CEN[Math.floor(n / 100)] + (n % 100 ? " " + numLetras(n % 100) : "");
  if (n < 1000000) { const m = Math.floor(n / 1000); return (m === 1 ? "mil" : numLetras(m).replace(/veintiuno$/, "veintiún").replace(/uno$/, "un") + " mil") + (n % 1000 ? " " + numLetras(n % 1000) : ""); }
  return String(n);
}
/* Boleta A4 vertical, mismo diseño que la del ERP de escritorio. */
const BOLETA_CSS = "@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#222;margin:0;background:#e9ece8}.bar{text-align:center;padding:10px}.bar button{padding:8px 18px;font-size:14px;cursor:pointer}.pg{width:210mm;max-width:calc(100% - 24px);margin:0 auto 20px;background:#fff;padding:12mm}.top{display:flex;gap:14px;align-items:center;border-bottom:2px solid #14633f;padding-bottom:8px}.top img{height:84px}.nm{flex:1}.nm b{display:block;font-size:22px;color:#14633f}.nm b.s{font-size:12px;color:#222}.nm span{display:block;font-size:11px;color:#444}.box{border:2px solid #14633f;width:62mm;text-align:center;border-radius:3px}.box .h{background:#14633f;color:#fff;font-weight:bold;padding:4px;font-size:12px}.box .n{color:#b00;font-weight:bold;font-size:15px;padding:6px 4px;word-break:break-all}.box small{display:block;padding:4px;color:#555}h2{text-align:center;font-size:15px;margin:14px 0 8px}table{width:100%;border-collapse:collapse;margin:0 0 12px}td,th{border:1px solid #cfd8cf;padding:5px 8px;text-align:left}th{background:#14633f;color:#fff;font-size:12px}td.k{background:#e8f1ea;font-weight:bold;font-size:11px;width:22%}.r{text-align:right}.sub td{background:#eef2ee;font-weight:bold;font-size:11px}.t td{background:#14633f;color:#fff;font-weight:bold;font-size:13px}.son{color:#1f3a93;font-weight:bold;margin:12px 0 6px}.lg{color:#555;font-size:11px}.fr{display:flex;justify-content:space-between;margin-top:60px}.fr div{width:44%;border-top:1px solid #000;text-align:center;padding-top:4px}.fr small{display:block;color:#555;font-size:10px}@media print{body{background:#fff}.bar{display:none}.pg{width:auto;max-width:none;margin:0;padding:0}}";
function liqBoletaHtml(p) {
  const pl = liqPlanilla(p.id), c = LIQ.calc[pl?.id], t = liqTotal(p), fmt = (n) => "S/ " + Number(n).toFixed(2), cod = `BLQ-${liqPeriodo().slice(0, 7).replace("-", "")}-${p.id}`;
  const mes = new Date(liqPeriodo() + "T12:00:00").toLocaleDateString("es-PE", { month: "long", year: "numeric" });
  const fijo = c ? liqImporte(c, false) : t, horas = c ? liqImporte(c, true) : 0, h = c ? liqHoras(c) : 0;
  const ent = Math.floor(t), cts = Math.round((t - ent) * 100);
  const tar = h > 0 ? fmt(horas / h) : "—", tr = (l, v) => `<td class=k>${l}</td><td>${esc(v || "—")}</td>`;
  return `<!doctype html><meta charset=utf-8><title>${esc(cod)}</title><style>${BOLETA_CSS}</style><div class=bar><button onclick="print()">Imprimir / Guardar como PDF</button></div><div class=pg><div class=top><img src="${location.origin}/assets/logo.png" alt=""><div class=nm><b>ACADEMIA "MADRID TRUJILLO"</b><b class=s>Consorcio Deportivo Madrid Trujillo G &amp; D S.A.C.</b><span>RUC 20614683369</span><span>Cal. Ignacio de Aldama N.°961, La Esperanza, Trujillo</span><span>Telef.: 999330162 · FB: Madrid de Trujillo E.F.</span></div><div class=box><div class=h>BOLETA DE LIQUIDACIÓN</div><div class=n>${esc(cod)}</div><small>Periodo: ${esc(mes)}</small></div></div><h2>BOLETA DE LIQUIDACIÓN MENSUAL DE PERSONAL Y ENTRENADORES</h2><table><tr><th colspan=4>DATOS DEL TRABAJADOR</th></tr><tr>${tr("Nombres y apellidos", p.nom)}${tr("Código", p.id)}</tr><tr>${tr("DNI", p.dni)}${tr("Cargo", p.rol)}</tr><tr>${tr("Tipo de contrato", p.tc)}${tr("Periodo", mes)}</tr><tr>${tr("Fecha de emisión", today())}${tr("Empleador", "Consorcio Deportivo Madrid Trujillo G & D S.A.C.")}</tr></table><table><tr><th colspan=4>DETALLE DE LA LIQUIDACIÓN</th></tr><tr class=sub><td>Concepto</td><td class=r>Cantidad</td><td class=r>Tarifa</td><td class=r>Importe</td></tr><tr><td>Sueldo fijo mensual</td><td class=r>${fijo ? "1 mes" : "—"}</td><td class=r>—</td><td class=r><b>${fmt(fijo || 0)}</b></td></tr><tr><td>Horas dictadas en el mes</td><td class=r>${h.toFixed(2)} h</td><td class=r>${tar}</td><td class=r><b>${fmt(horas)}</b></td></tr><tr class=t><td colspan=3>TOTAL NETO A PAGAR</td><td class=r>${fmt(t)}</td></tr></table><p class=son>SON: ${esc(numLetras(ent).replace(/^./, (c) => c.toUpperCase()))} con ${String(cts).padStart(2, "0")}/100 soles</p><p class=lg>El importe indicado corresponde a la liquidación del periodo ${esc(mes)} y se calcula con el sueldo fijo o las horas dictadas por la tarifa pactada. El trabajador declara haber recibido el monto en conformidad.</p><div class=fr><div><b>${FIRMA_PROMOTOR[0]}</b><small>${FIRMA_PROMOTOR[1]} · EMPLEADOR</small><small>Consorcio Deportivo Madrid Trujillo G &amp; D S.A.C.</small></div><div><b>${esc(p.nom)}</b><small>DNI ${esc(p.dni || "")}</small><small>RECIBÍ CONFORME</small></div></div></div>`;
}
function liqBoleta(id) {
  const p = S.personal.find((x) => x.id === id); if (!p || liqTotal(p) === null) return;
  modal(`<h3>Boleta de liquidación</h3><p>${esc(p.nom)} · ${esc(liqPeriodo().slice(0, 7))} · ${money(liqTotal(p))}</p><div class=fg>${fl("Correo", `<input id=liq_mail value="${esc(p.correo || "")}">`)}${fl("WhatsApp", `<input id=liq_wa value="${esc(p.tel || "")}">`)}</div><div class=row><button data-f=liqBoletaAbrir data-i="${esc(id)}">Abrir / Imprimir / Guardar PDF</button><button class=g data-f=liqBoletaMail data-i="${esc(id)}">Enviar por correo</button><button class=g data-f=liqBoletaWa data-i="${esc(id)}">Enviar por WhatsApp</button></div><p class=mu>Correo y WhatsApp abren tu aplicación con el resumen; el PDF se guarda desde la ventana de impresión y se adjunta a mano.</p>`);
}
function liqBoletaAbrir(id) {
  const p = S.personal.find((x) => x.id === id); if (!p) return;
  const w = window.open("", "_blank"); if (!w) return toast("El navegador bloqueó la ventana emergente.");
  w.document.write(liqBoletaHtml(p)); w.document.close();
}
function liqBoletaEnviar(id, canal) {
  const p = S.personal.find((x) => x.id === id); if (!p) return;
  const txt = `Boleta de liquidación ${liqPeriodo().slice(0, 7)} — ${p.nom}. Total neto a pagar: ${money(liqTotal(p))}. Consorcio Deportivo Madrid Trujillo.`;
  if (canal === "mail") { const m = v("liq_mail").trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) return toast("Correo inválido."); const asunto = "Boleta de liquidación " + liqPeriodo().slice(0, 7); correoAuto([{ to: m, subject: asunto, text: txt }], () => window.open(gmailUrl(m, asunto, txt), "_blank", "noopener")); }
  else { let n = v("liq_wa").replace(/\D/g, ""); if (n.length === 9) n = "51" + n; if (n.length < 10) return toast("WhatsApp inválido."); window.open(`https://wa.me/${n}?text=${encodeURIComponent(txt)}`, "_blank", "noopener"); }
}
async function renderPlanillasEnPersonal() {
  const el = $("#per_pay_data");
  if (el) el.innerHTML = '<p class=mu>Consultando borradores y emisiones…</p>';
  try {
    PER_PLANILLA_CACHE = await pedirDashboardPlanillas(periodoDesdeMes($("#pp_periodo")?.value || today().slice(0, 7)));
    pintarDashboardPlanillas(PER_PLANILLA_CACHE, "#per_pay_data", true);
    const cont = $("#per_pay_data");
    if (cont) {
      cont.insertAdjacentHTML("beforeend", `<fieldset><legend>Registrar pago</legend><p class=mu>Selecciona una planilla en la lista y confirma un pago dentro del saldo pendiente.</p><div class=fg>${fl("Planilla", `<select id=pp_pago_planilla>${o((PER_PLANILLA_CACHE.planillas || []).filter((p) => ["EMITIDA","PARCIALMENTE_PAGADA"].includes(estadoPlanillaUI(p))).map((p) => [p.id, `${p.nombre || p.personal_id} · ${p.periodo} · saldo ${money(p.saldo)}`]), "", "Seleccionar planilla...")}</select>`)}${fl("Importe del pago", '<input id=pp_pago_monto type=number min="0.01" step="0.01">')}${fl("Fecha efectiva", `<input id=pp_pago_fecha type=date value="${today()}" max="${today()}">`)}${fl("Sede de Caja", `<select id=pp_pago_sede>${o(S.sedes.filter((s) => sedEst(s) === "Activa").map((s) => [s.id, s.nombre]))}</select>`)}${fl("Referencia", '<input id=pp_pago_ref maxlength=120>')}</div><button data-f=planillaPagar>Confirmar pago</button></fieldset><fieldset class="u-mt-12"><legend>Revertir pago recibido</legend><div class=fg>${fl("Pago original", `<select id=pp_reversion_pago>${o((PER_PLANILLA_CACHE.movimientos || []).filter((m) => m.pago_id && m.tipo === "E").map((m) => [m.pago_id, `${m.fecha} · ${money(m.monto)} · ${m.planilla_id}`]), "", "Seleccionar pago...")}</select>`)}${fl("Fecha efectiva de recuperación", `<input id=pp_reversion_fecha type=date value="${today()}" max="${today()}">`)}${fl("Motivo", '<input id=pp_reversion_motivo maxlength=120>')}${fl("Referencia del comprobante de recuperación", '<input id=pp_reversion_ref maxlength=120>')}</div><button data-f=planillaRevertir>Registrar recuperación</button></fieldset><fieldset class="u-mt-12"><legend>Anular planilla emitida</legend><div class=fg>${fl("Planilla", `<select id=pp_anular_id>${o((PER_PLANILLA_CACHE.planillas || []).filter((p) => ["EMITIDA","PAGADA"].includes(estadoPlanillaUI(p))).map((p) => [p.id, `${p.nombre || p.personal_id} · ${p.periodo} · saldo ${money(p.saldo)}`]), "", "Seleccionar planilla...")}</select>`)}${fl("Fecha contable del ajuste", `<input id=pp_anular_fecha type=date value="${today()}" max="${today()}">`)}${fl("Motivo formal", '<input id=pp_anular_motivo maxlength=240>')}</div><button class="s r" data-f=planillaAnular>Confirmar anulación</button></fieldset>`);
      document.querySelectorAll("#pp_asignaciones input[type=checkbox]").forEach((check) => check.addEventListener("change", () => { const pct = document.querySelector(`#pp_asignaciones [data-porcentaje="${CSS.escape(check.dataset.sede)}"]`); if (pct) pct.disabled = !check.checked; }));
      cont.querySelectorAll("tbody tr").forEach((tr) => {
        const row = (PER_PLANILLA_CACHE?.planillas || []).find((p) => tr.textContent.includes(p.personal_id));
        if (!row) return;
        const td = document.createElement("td");
        const estado = estadoPlanillaUI(row);
        td.innerHTML = estado === "BORRADOR" ? `<button class="s g" data-f=planillaActualizar data-i="${esc(row.id)}">Guardar parámetros</button> <button class="s g" data-f=planillaCalcular data-i="${esc(row.id)}">Calcular</button> <button class="s" data-f=planillaEmitir data-i="${esc(row.id)}">Emitir</button>` : ["EMITIDA","PARCIALMENTE_PAGADA"].includes(estado) ? `<button class="s g" data-f=planillaPagoSeleccionar data-i="${esc(row.id)}">Seleccionar para pago</button>` : "—";
        tr.appendChild(td);
      });
      cont.querySelector("table tr")?.insertAdjacentHTML("beforeend", "<th>Acciones</th>");
      if (window.__ERP_PLANILLA_PREVIEW) cont.insertAdjacentHTML("afterbegin", `<div class=card><b>Vista previa calculada</b><p>${esc(window.__ERP_PLANILLA_PREVIEW.lineas?.length || 0)} conceptos · Total ${money(window.__ERP_PLANILLA_PREVIEW.total)}</p><button data-f=planillaEmitir data-i="${esc(window.__ERP_PLANILLA_PREVIEW.planilla_id || "")}">Emitir planilla calculada</button></div>`);
    }
  } catch (error) { if (el) el.innerHTML = `<p class=bad>${esc(error.message)}</p>`; }
}
async function ejecutarPlanillaRpc(nombre, parametros, aviso) {
  const r = await sb(`/rest/v1/rpc/${nombre}`, { method: "POST", body: JSON.stringify(parametros) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(msgPlanilla(body.message || body.msg || `Falló ${nombre}.`));
  if (aviso) toast(aviso);
  return body;
}
async function anularPlanilla(id) {
  id = id || v("pp_anular_id");
  const fecha = v("pp_anular_fecha"), motivo = limpiar(v("pp_anular_motivo"), 240);
  if (!id || !fechaOk(fecha) || fecha > today() || !motivo) return toast("Selecciona una planilla e ingresa fecha contable y motivo válidos.");
  try {
    await ejecutarPlanillaRpc("erp_anular_planilla", { p_planilla_id: id, p_fecha_contable: fecha, p_motivo: limpiar(motivo, 240) }, "Anulación registrada mediante ajuste compensatorio.");
    await sincronizarVistaPlanilla(id, fecha);
  } catch (error) { toast(error.message); }
}
async function derivarIdOperacionPlanilla(backend, usuario, tipo, huella) {
  if (!usuario || !crypto.subtle) throw new Error("No se pudo crear una clave segura; vuelve a iniciar sesión en una conexión segura.");
  const bytes = new TextEncoder().encode(`${backend}|${usuario}|${tipo}|${huella}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x80;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const idOperacionPlanilla = (tipo, huella) => derivarIdOperacionPlanilla(SB, UID, tipo, huella);
function parametrosPlanillaDesdeFormulario() {
  const asignaciones = [...document.querySelectorAll("#pp_asignaciones input[type=checkbox]:checked")].map((check) => {
    const porcentaje = Number(document.querySelector(`[data-porcentaje="${CSS.escape(check.dataset.sede)}"]`)?.value);
    return { sede_id: check.dataset.sede, porcentaje };
  });
  if (asignaciones.some((x) => !Number.isFinite(x.porcentaje) || x.porcentaje <= 0 || x.porcentaje > 100)) throw new Error("Completa el porcentaje válido de cada sede seleccionada.");
  if (asignaciones.length && Math.abs(asignaciones.reduce((suma, x) => suma + x.porcentaje, 0) - 100) > 0.01) throw new Error("Los porcentajes de imputación deben sumar 100%.");
  const variables = [...document.querySelectorAll("#pp_variables .pp-variable")].map((row) => ({ asistencia_id: limpiar(row.querySelector("[data-asistencia]")?.value, 120), minutos: Number(row.querySelector("[data-minutos]")?.value) })).filter((x) => x.asistencia_id || x.minutos);
  if (variables.some((x) => !x.asistencia_id || !Number.isInteger(x.minutos) || x.minutos < 1)) throw new Error("Cada hora variable requiere asistencia y minutos enteros aprobados.");
  const parametros = {};
  if (asignaciones.length) parametros.asignaciones = asignaciones;
  if (["SUELDO_FIJO", "MIXTA"].includes(v("pp_modalidad"))) parametros.prorratear_dias_calendario = $("#pp_prorratear")?.checked || false;
  if (v("pp_modalidad") === "MIXTA") parametros.minutos_variables = variables;
  return parametros;
}
async function registrarTarifaPlanilla() {
  const modalidad = v("pp_modalidad"), id = v("pp_persona"), desde = v("pp_desde"), moneda = v("pp_moneda").toUpperCase();
  const tarifa = v("pp_tarifa") ? monto(v("pp_tarifa")) : null;
  const fijo = v("pp_fijo") ? monto(v("pp_fijo")) : null;
  const horas = v("pp_horas") ? monto(v("pp_horas")) : null;
  if (!id || !desde || !fechaOk(desde) || !/^[A-Z]{3}$/.test(moneda)) return toast("Personal, vigencia y moneda válidos son obligatorios.");
  if (["POR_HORAS", "MIXTA"].includes(modalidad) && (!tarifa || tarifa <= 0)) return toast("Ingresa tarifa por hora para esta modalidad.");
  if (["SUELDO_FIJO", "MIXTA"].includes(modalidad) && (!fijo || fijo <= 0)) return toast("Ingresa el sueldo fijo mensual para esta modalidad.");
  if (modalidad === "MIXTA" && (horas === null || !v("pp_unidad"))) return toast("La modalidad mixta requiere horas y unidad incluidas explícitas.");
  try {
    await ejecutarPlanillaRpc("erp_registrar_vigencia_tarifaria_personal", {
      p_personal_id: id, p_modalidad: modalidad, p_vigente_desde: desde, p_moneda: moneda,
      p_tarifa_hora: tarifa, p_sueldo_fijo: fijo,
      p_periodo_sueldo: ["SUELDO_FIJO", "MIXTA"].includes(modalidad) ? "MES" : null,
      p_horas_incluidas_fijo: modalidad === "MIXTA" ? horas : null,
      p_unidad_horas_incluidas: modalidad === "MIXTA" ? v("pp_unidad") : null,
    }, "Vigencia tarifaria registrada.");
    await renderPlanillasEnPersonal();
  } catch (error) { toast(error.message); }
}
async function crearBorradorPlanilla() {
  const id = v("pp_persona"), periodo = periodoDesdeMes(v("pp_periodo"));
  if (!id || !fechaOk(periodo)) return toast("Selecciona personal y periodo mensual.");
  try {
    const parametros = parametrosPlanillaDesdeFormulario();
    await ejecutarPlanillaRpc("erp_crear_borrador_planilla", { p_personal_id: id, p_periodo: periodo, p_parametros: parametros }, "Borrador guardado en Supabase.");
    await renderPlanillasEnPersonal();
  } catch (error) { toast(error.message); }
}
async function actualizarBorradorPlanilla(id) {
  if (!id) return toast("Elige un borrador existente.");
  try {
    const parametros = parametrosPlanillaDesdeFormulario();
    await ejecutarPlanillaRpc("erp_actualizar_borrador_planilla", { p_planilla_id: id, p_parametros: parametros }, "Parámetros del borrador guardados.");
    await renderPlanillasEnPersonal();
  } catch (error) { toast(error.message); }
}
async function calcularBorradorPlanilla(id) {
  try {
    const calculo = await ejecutarPlanillaRpc("erp_calcular_borrador_planilla", { p_planilla_id: id });
    window.__ERP_PLANILLA_PREVIEW = { ...calculo, planilla_id: id };
    await renderPlanillasEnPersonal();
  } catch (error) { toast(error.message); }
}
async function emitirBorradorPlanilla(id) {
  if (!id) return toast("Elige un borrador existente para emitir.");
  try {
    await ejecutarPlanillaRpc("erp_emitir_planilla", { p_planilla_id: id });
    window.__ERP_PLANILLA_PREVIEW = null;
    await sincronizarVistaPlanilla(id);
    toast("Planilla emitida y congelada.");
  } catch (error) { toast(error.message); }
}
async function pagarPlanilla(id) {
  id = id || v("pp_pago_planilla");
  const montoPago = monto(v("pp_pago_monto")), fecha = v("pp_pago_fecha"), sede = v("pp_pago_sede"), referencia = limpiar(v("pp_pago_ref"), 120);
  if (!id || montoPago === null || montoPago <= 0 || !fechaOk(fecha) || fecha > today() || !sede || !referencia) return toast("Planilla, importe, fecha efectiva, sede de Caja y referencia son obligatorios.");
  try {
    const huella = JSON.stringify([id, montoPago, fecha, sede, referencia]);
    const operacion = await idOperacionPlanilla("pago", huella);
    await ejecutarPlanillaRpc("erp_pagar_planilla", { p_planilla_id: id, p_operacion_id: operacion, p_monto: montoPago, p_fecha: fecha, p_sede_caja_id: sede, p_referencia: referencia }, "Pago registrado junto con su egreso de Caja.");
    await sincronizarVistaPlanilla(id, fecha);
  } catch (error) { toast(error.message); }
}
async function revertirPagoPlanilla(id) {
  id = id || v("pp_reversion_pago");
  const selector = $("#pp_reversion_pago"); if (selector && id) selector.value = id;
  const fecha = v("pp_reversion_fecha"), motivo = limpiar(v("pp_reversion_motivo"), 120), referenciaRecuperacion = limpiar(v("pp_reversion_ref"), 120);
  if (!id || !fechaOk(fecha) || fecha > today() || !limpiar(motivo, 120) || !limpiar(referenciaRecuperacion, 120)) return toast("Pago original, fecha, motivo y referencia de recuperación válidos son obligatorios.");
  try {
    const huella = JSON.stringify([id, fecha, limpiar(motivo, 120), limpiar(referenciaRecuperacion, 120)]);
    const operacion = await idOperacionPlanilla("reversion", huella);
    await ejecutarPlanillaRpc("erp_revertir_pago_planilla", { p_pago_id: id, p_operacion_id: operacion, p_fecha: fecha, p_motivo: motivo, p_referencia_recuperacion: referenciaRecuperacion }, "Recuperación registrada en Caja con su evidencia.");
    await sincronizarVistaPlanilla((PER_PLANILLA_CACHE?.movimientos || []).find((m) => m.pago_id === id)?.planilla_id, fecha);
  } catch (error) { toast(error.message); }
}
function seleccionarPlanillaPago(id) { const select = $("#pp_pago_planilla"); if (select) { select.value = id; select.focus(); } }
function agregarVariablePlanilla() {
  const host = $("#pp_variables"); if (!host) return;
  host.insertAdjacentHTML("beforeend", '<div class="row pp-variable"><label>ID de asistencia <input data-asistencia placeholder="Identificador de asistencia"></label><label>Minutos aprobados <input data-minutos type=number min="1" step="1" placeholder="Minutos"></label><button class="s g" data-f=planillaVariableQuitar type=button aria-label="Quitar asistencia">Quitar</button></div>');
}
function quitarVariablePlanilla(button) { const rows = document.querySelectorAll("#pp_variables .pp-variable"); if (rows.length > 1) button.closest(".pp-variable")?.remove(); else rows[0]?.querySelectorAll("input").forEach((input) => { input.value = ""; }); }
const PLANILLA_UI_ACTIONS = { seleccionarPago: seleccionarPlanillaPago, agregarVariable: agregarVariablePlanilla, quitarVariable: quitarVariablePlanilla };
const togP = (id) => {
  const p = S.personal.find((x) => x.id === id);
  if (!p) return;
  if (p === U) return toast("No puedes desactivarte");
  if (!p.activo) {
    if (!PTIPOS.includes(p.tc) || !p.fi || !fechaOk(p.fi))
      return toast("No puedes activar personal sin tipo de contrato y fecha de inicio válidos");
    if (p.ff && (!fechaOk(p.ff) || p.ff < today()))
      return toast("No puedes activar personal con un contrato vencido o con fecha de fin inválida");
    if (p.ff && p.ff < p.fi) return toast("La fecha de fin no puede ser anterior al inicio");
  }
  p.activo = p.activo ? 0 : 1;
  save();
  R();
};

/* Ficha de personal (ojito) y asignación de sede y horario (personita), como en el ERP de escritorio. */
function perFicha(id) {
  const p = S.personal.find((x) => x.id === id); if (!p) return;
  const cs = perCert(id), ss = perSedes(id), hs = ss.reduce((t, x) => t + (+x.hs || 0), 0);
  const fila = (l, val) => `<div class=pfr><span>${esc(l)}</span><b>${esc(val || "—")}</b></div>`;
  modal(`<div class=pfh><div><h3>${esc(p.nom)}</h3><span>${esc(p.id)} · ${esc(p.rol)}</span></div><span class="b ${p.activo ? "ok" : "no"}">${p.activo ? "Activo" : "Inactivo"}</span></div><div class=pfg><div><h4>Datos personales y contacto</h4>${fila("DNI", p.dni)}${fila("Especialidad", p.esp)}${fila("Teléfono", p.tel)}${fila("Correo", p.correo)}</div><div><h4>Contrato y asignación</h4>${fila("Tipo de contrato", p.tc + (p.jor ? " (" + p.jor + ")" : ""))}${fila("Vigencia", (p.fi || "—") + (p.ff ? " al " + p.ff : ""))}${fila("Sueldo fijo", money(p.sf || 0))}${fila("Tarifa por hora", money(p.precio || 0))}${fila("Sedes asignadas", ss.map((x) => sn(x.sede)).join(", "))}${fila("Horas por semana", hs.toFixed(1) + " h")}</div></div><div class=pfc><h4>Certificaciones (${cs.length})</h4>${cs.length ? cs.map((c) => `<div>${esc(c.cert)} <span class=mu>${esc(c.ent || "")} ${c.ven ? "· vence " + esc(c.ven) : ""}</span></div>`).join("") : "<span class=mu>Sin certificaciones registradas.</span>"}</div>`);
}
function perAsigModal(id) {
  const p = S.personal.find((x) => x.id === id); if (!p) return;
  const hs = S.hor.filter((h) => h.est !== "Inactivo" && +h.dia >= 1).sort((a, b) => sn(a.sede).localeCompare(sn(b.sede)) || +a.dia - +b.dia || a.ini.localeCompare(b.ini));
  modal(`<h3>Asignar sede y horario</h3><label class=fl>Personal / Entrenador<select id=pa_p>${S.personal.filter((x) => x.activo).map((x) => `<option value="${esc(x.id)}"${x.id === id ? " selected" : ""}>${esc(x.nom)} (${esc(x.rol)})</option>`).join("")}</select></label><label class=fl>Horario y sede a asignar<select id=pa_h>${hs.map((h) => `<option value="${esc(h.id)}">${hl(h)}</option>`).join("") || "<option value=''>No hay horarios activos</option>"}</select></label><div class="row u-jc-center"><button data-f=perAsigOk>Aceptar</button></div>`);
}
function perAsigOk() {
  const p = S.personal.find((x) => x.id === v("pa_p")), h = S.hor.find((x) => x.id === v("pa_h"));
  if (!p || !h) return toast("Elige la persona y el horario");
  if (h.profs.includes(p.id)) return toast("Esa persona ya tiene ese horario");
  const cruce = S.hor.find((x) => x.id !== h.id && x.est !== "Inactivo" && x.profs.includes(p.id) && +x.dia === +h.dia && x.ini < h.fin && h.ini < x.fin);
  if (cruce) return toast("Se cruza con otro horario de esa persona: " + DIAS[cruce.dia] + " " + cruce.ini + "-" + cruce.fin);
  const act = perSedes(p.id).find((x) => x.sede === h.sede);
  if (!act && !p.mv && perSedes(p.id).length) return toast("Esta persona no permite dictar en varias sedes");
  h.profs.push(p.id);
  const a = autoSede(p.id, h.sede);
  if (act) { act.hr = a.resumen; act.hs = a.horas; } else S.psedes.push({ id: uid(), pid: p.id, sede: h.sede, hr: a.resumen, hs: a.horas });
  cl(); save("Sede y horario asignados"); R();
}
