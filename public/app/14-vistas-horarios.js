/* [ERP 14/18] 14-vistas-horarios.js — Vistas: Horarios, categorías y resto de módulos. Código sin cambios respecto a script.js (líneas 2823-3632). */
/* ==================================================================
   HORARIOS Y CATEGORÍAS (calendario semanal, un horario por día y categoría)
   ================================================================== */
const QA_PAGOS_BUILD = "qa-pagos-v4-caja-auditoria-20261125";
let HORARIO_EDITANDO = null;
const tmin = (x) => +x.slice(0, 2) * 60 + +x.slice(3, 5),
  solapa = (a, b) => tmin(a.ini) < tmin(b.fin) && tmin(b.ini) < tmin(a.fin),
  mismaSes = (a, b) => a.sede === b.sede && a.dep === b.dep && a.ini === b.ini && a.fin === b.fin;
/* Devuelve un mensaje si el horario n choca con otro activo; "" si no hay cruce */
function choque(n, ps, skipId) {
  for (const h of S.hor) {
    if (h.id === skipId || h.est === "Inactivo" || +h.dia !== +n.dia || !solapa(n, h)) continue;
    if (h.sede === n.sede && +h.cat === +n.cat)
      return `CAT-${n.cat} ya tiene horario ese día en ${sn(n.sede)} (${h.id}, ${h.ini}-${h.fin})`;
    if (mismaSes(n, h)) continue;
    const p = ps.find((x) => h.profs.includes(x));
    if (p) return `${nomP(p)} ya dicta ${h.id} (${sn(h.sede)}, ${DIAL[h.dia]} ${h.ini}-${h.fin})`;
  }
  return "";
}
function horCal() {
  const L = S.hor.filter((h) => !HFS || h.sede === HFS);
  return `<div class=tw><div class=cal>${[1, 2, 3, 4, 5, 6, 7]
    .map(
      (d) =>
        `<div class=cald><b>${DIAL[d]}</b>${
          L.filter((h) => +h.dia === d)
            .sort((a, b) => tmin(a.ini) - tmin(b.ini))
            .map(
              (h) =>
                `<div class="calb${h.est === "Inactivo" ? " off" : ""}"><b>${esc(h.ini)}-${esc(h.fin)}</b><span>${esc(sn(h.sede))} · ${esc(dn(h.dep))} CAT-${esc(h.cat)}</span><small>${esc(h.profs.map(nomP).join(", ") || "Sin profesor")}</small></div>`,
            )
            .join("") || "<span class=mu>-</span>"
        }</div>`,
    )
    .join("")}</div></div>`;
}
VW.horarios = () => {
  const anio = anioLimaActual(),
    sd = S.hor.filter((h) => !(+h.dia >= 1 && +h.dia <= 7));
  return `<div class=card><h3>Categorías ${anio}</h3><div class=row>${cats()
    .map((c) => `<span class="b ok">CAT-${c}</span>`)
    .join(
      "",
    )}</div></div><div class=card><h3>Nuevo deporte</h3><div class=row>${'<input id=d_n placeholder="Nombre">'}<input id=d_c maxlength=3 placeholder="Código (3 letras)"><button data-f=addDep>Agregar deporte</button></div><p class=mu>${S.deportes.map((d) => d.id + " " + d.nombre).join(" · ")}</p></div><div class=card><h3>Nuevo horario</h3><div class=fg>${fl("Sede", "<select id=h_s>" + o(S.sedes.filter((s) => sedEst(s) === "Activa").map((s) => [s.id, s.nombre])) + "</select>")}${fl("Deporte", "<select id=h_d>" + o(S.deportes.map((s) => [s.id, s.nombre])) + "</select>")}${fl("Inicio", "<input id=h_i type=time value=16:00>")}${fl("Fin", "<input id=h_f type=time value=18:00>")}<div class="fgrp u-col-full" role="group" aria-labelledby=h_cl><span class=fgrp-l id=h_cl>Categorías</span><div class="chk-grid" id=h_c>${cats().map((c) => `<label class=chk><input type=checkbox value=${c}><span>CAT-${c} (${anio - c} años)</span></label>`).join("")}</div></div><div class="fgrp u-col-full" role="group" aria-labelledby=h_pl><span class=fgrp-l id=h_pl>Profesores</span><div class="chk-grid" id=h_p>${S.personal.filter((p) => p.rol === "ENT" && Number(p.activo) === 1 && ["Planilla", "Locación de servicios", "Por horas"].includes(p.tc) && p.fi && p.fi <= today() && (!p.ff || p.ff >= today())).map((p) => `<label class=chk><input type=checkbox value="${esc(p.id)}"><span>${esc(p.nom)}</span></label>`).join("") || "<span class=mu>No hay profesores activos. Regístralos en Personal y Planillas.</span>"}</div></div>
</div><div class="fgrp u-m-8-0-0" role="group" aria-labelledby=h_dl><span class=fgrp-l id=h_dl>Días de la semana</span><div class=dias>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<label class=chk><input type=checkbox class=h_dia value=${d}><span>${DIAS[d]}</span></label>`).join("")}</div></div><p class=mu>Se crea un horario por cada día y categoría elegidos. Se bloquean los cruces de profesores y de categorías.</p><div class=row><button data-f=addHor>Guardar horario</button></div></div><div class=card><div class=row><h3 class="u-m-0 u-flex-1">Calendario semanal</h3><select data-ch=horSede aria-label="Filtrar por sede">${o(S.sedes.map((s) => [s.id, s.nombre]), HFS, "Todas las sedes")}</select></div>${horCal()}</div>${
    sd.length
      ? `<div class=card><h3>Horarios sin día asignado</h3><p class=mu>Estos horarios son anteriores al calendario. Elige el día para incluirlos.</p>${tbl(
          ["Código", "Sede", "Deporte", "Categoría", "Horario", "Día"],
          sd.map(
            (h) =>
              `<tr><td>${esc(h.id)}</td><td>${esc(sn(h.sede))}</td><td>${esc(dn(h.dep))}</td><td>CAT-${esc(h.cat)}</td><td>${esc(h.ini)}-${esc(h.fin)}</td><td><select data-ch=horDia data-id="${esc(h.id)}">${o(DIAL.slice(1).map((x, i) => [i + 1, x]), "", "Elegir...")}</select></td></tr>`,
          ),
        )}</div>`
      : ""
  }<div class=card>${tbl(
    ["Código", "Día", "Sede", "Deporte", "Categoría", "Horario", "Profesores", "Estado", ""],
    [...S.hor]
      .sort((a, b) => (+a.dia || 9) - (+b.dia || 9) || tmin(a.ini) - tmin(b.ini))
      .map((h) => {
        const on = h.est !== "Inactivo",
          id = esc(h.id),
          editando = HORARIO_EDITANDO === h.id;
        if (editando) {
          const categorias = [...new Set([Number(h.cat), ...cats()])].sort((a, b) => a - b);
          const profesores = S.personal.filter((p) => p.rol === "ENT").map((p) =>
            `<option value="${esc(p.id)}"${h.profs.includes(p.id) ? " selected" : ""}>${esc(p.nom)}</option>`
          ).join("");
          return `<tr data-hor-edit="${id}"><td>${id}</td><td><select data-ed=dia>${o(DIAL.slice(1).map((x, i) => [i + 1, x]), h.dia, "Elegir...")}</select></td><td><select data-ed=sede>${o(S.sedes.filter((s) => sedEst(s) === "Activa").map((s) => [s.id, s.nombre]), h.sede)}</select></td><td><select data-ed=deporte>${o(S.deportes.map((d) => [d.id, d.nombre]), h.dep)}</select></td><td><select data-ed=categoria>${o(categorias.map((c) => [c, `CAT-${c}`]), h.cat)}</select></td><td><input data-ed=inicio type=time value="${esc(h.ini)}"><input data-ed=fin type=time value="${esc(h.fin)}"></td><td><select data-ed=profesores multiple aria-label="Profesores">${profesores}</select></td><td>${on ? "Activo" : "Inactivo"}</td><td><button data-f=horSave data-i="${id}">Guardar</button> <button data-f=horCancel>Cancelar</button></td></tr>`;
        }
        return `<tr><td>${id}</td><td>${esc(DIAS[h.dia] || "-")}</td><td>${esc(sn(h.sede))}</td><td>${esc(dn(h.dep))}</td><td>CAT-${esc(h.cat)}</td><td>${esc(h.ini)}-${esc(h.fin)}</td><td>${esc(h.profs.map(nomP).join(", "))}</td><td><span class="b ${on ? "ok" : "no"}">${on ? "Activo" : "Inactivo"}</span></td><td><button data-f=horEdit data-i="${id}">Modificar</button> <button class="s act ${on ? "ban" : "g"}" data-f=horEst data-i="${id}" title="${on ? "Desactivar" : "Activar"}" aria-label="${on ? "Desactivar" : "Activar"}">${on ? iac("block") : iac("check")}</button> <button class="s r act" data-f=delHor data-i="${id}" title="Quitar" aria-label="Quitar">${iac("trash")}</button></td></tr>`;
      }),
  )}<div class=row><button class=g data-f=cp data-i=hor>Copiar para Excel</button></div></div>`;
};
function addDep() {
  const c = v("d_c").toUpperCase(),
    n = limpiar(v("d_n"), 40);
  if (!n || !/^[A-Z]{3}$/.test(c)) return toast("Nombre y código de 3 letras");
  if (S.deportes.some((d) => d.id === "DEP-" + c)) return toast("Código repetido");
  S.deportes.push({ id: "DEP-" + c, nombre: n });
  save();
  R();
}
function addHor() {
  const ps = [...document.querySelectorAll("#h_p input:checked")].map((x) => x.value),
    cs = [...document.querySelectorAll("#h_c input:checked")].map((x) => +x.value),
    ds = [...document.querySelectorAll(".h_dia:checked")].map((x) => +x.value),
    n = { sede: v("h_s"), dep: v("h_d"), ini: v("h_i"), fin: v("h_f") };
  if (!S.sedes.some((s) => s.id === n.sede && sedEst(s) === "Activa")) return toast("Elige una sede activa");
  if (!S.deportes.some((d) => d.id === n.dep)) return toast("Elige un deporte");
  if (!cs.length || !cs.every(catOk)) return toast("Elige al menos una categoría");
  if (!ds.length) return toast("Elige al menos un día");
  if (!n.ini || !n.fin || n.ini >= n.fin) return toast("La hora de fin debe ser posterior");
  if (!ps.length) return toast("Asigna al menos un profesor");
  for (const p of ps) {
    const pe = S.personal.find((x) => x.id === p);
    if (!pe) return toast("Profesor inválido");
    if (Number(pe.activo) !== 1) return toast(`${pe.nom} está inactivo`);
    const hoy = today();
    if (!["Planilla", "Locación de servicios", "Por horas"].includes(pe.tc) ||
        !pe.fi || pe.fi > hoy || (pe.ff && pe.ff < hoy))
      return toast(`${pe.nom} no tiene un contrato vigente para recibir horarios`);
    if (!S.psedes.some((x) => x.pid === p && x.sede === n.sede))
      return toast(`${pe.nom} no está asignado a la sede seleccionada`);
    if (!pe.mv && S.hor.some((h) => h.est !== "Inactivo" && h.profs.includes(p) && h.sede !== n.sede))
      return toast(`${pe.nom} no tiene permitido dictar en varias sedes`);
  }
  const nuevos = [];
  for (const d of ds)
    for (const c of cs) {
      const h = { ...n, cat: c, dia: d },
        m = choque(h, ps);
      if (m) return toast(`${DIAL[d]}: ${m}`);
      nuevos.push(h);
    }
  nuevos.forEach((h) => S.hor.push({ id: "HOR-" + nx("HOR", 4), ...h, est: "Activo", profs: [...ps] }));
  save(nuevos.length === 1 ? "Horario guardado" : `${nuevos.length} horarios guardados`);
  R();
}
function guardarEdicionHorario(id) {
  const h = S.hor.find((x) => x.id === id),
    fila = document.querySelector(`[data-hor-edit="${CSS.escape(id)}"]`);
  if (!h || !fila) return;
  const val = (campo) => fila.querySelector(`[data-ed="${campo}"]`)?.value?.trim() || "";
  const ps = [...fila.querySelector('[data-ed="profesores"]').selectedOptions].map((x) => x.value),
    n = { ...h, dia: +val("dia"), sede: val("sede"), dep: val("deporte"), cat: +val("categoria"), ini: val("inicio"), fin: val("fin"), profs: ps };
  if (!S.sedes.some((s) => s.id === n.sede && sedEst(s) === "Activa")) return toast("Elige una sede activa");
  if (!S.deportes.some((d) => d.id === n.dep)) return toast("Elige un deporte");
  if (!Number.isInteger(n.cat) || (n.cat !== Number(h.cat) && !catOk(n.cat))) return toast("Elige una categoría válida");
  if (!(n.dia >= 1 && n.dia <= 7)) return toast("Elige un día válido");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(n.ini) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(n.fin) || n.fin <= n.ini)
    return toast("La hora de fin debe ser posterior");
  if (!ps.length) return toast("Asigna al menos un profesor");
  for (const pid of ps) {
    const p = S.personal.find((x) => x.id === pid);
    if (!p) return toast("Profesor inválido");
    if (Number(p.activo) !== 1) return toast(`${p.nom} está inactivo`);
    const hoy = today();
    if (!["Planilla", "Locación de servicios", "Por horas"].includes(p.tc) || !p.fi || p.fi > hoy || (p.ff && p.ff < hoy))
      return toast(`${p.nom} no tiene un contrato vigente para recibir horarios`);
    if (!S.psedes.some((x) => x.pid === pid && x.sede === n.sede)) return toast(`${p.nom} no está asignado a la sede seleccionada`);
    if (!p.mv && S.hor.some((x) => x.id !== id && x.est !== "Inactivo" && x.profs.includes(pid) && x.sede !== n.sede))
      return toast(`${p.nom} no tiene permitido dictar en varias sedes`);
  }
  const conflicto = choque(n, ps, id);
  if (conflicto) return toast(`${DIAL[n.dia]}: ${conflicto}`);
  Object.assign(h, n);
  HORARIO_EDITANDO = null;
  save("Horario actualizado");
  R();
}
const horEst = (id) => {
  const h = S.hor.find((x) => x.id === id);
  if (!h) return;
  if (h.est !== "Inactivo") {
    h.est = "Inactivo";
  } else {
    const m = +h.dia ? choque(h, h.profs, h.id) : "";
    if (m) return toast(m);
    h.est = "Activo";
  }
  save();
  R();
};
function horDia(el) {
  const h = S.hor.find((x) => x.id === el.dataset.id),
    d = +el.value;
  if (!h || !(d >= 1 && d <= 7)) return;
  const m = choque({ ...h, dia: d }, h.profs, h.id);
  if (m) {
    toast(`${DIAL[d]}: ${m}`);
    return R();
  }
  h.dia = d;
  save();
  R();
}
const delHor = (id) => {
  if (S.alu.some((a) => a.hor === id)) return toast("Hay alumnos en este horario; reasígnalos primero");
  S.hor = S.hor.filter((h) => h.id !== id);
  save();
  R();
};

/* Acciones nuevas de la parte 2 (se mezclan en FN, ON_INPUT y ON_CHANGE) */
const NEW_FN = {
  horEdit: (id) => { HORARIO_EDITANDO = id; R(); },
  horSave: (id) => guardarEdicionHorario(id),
  horCancel: () => { HORARIO_EDITANDO = null; R(); },
  sedTab: (i) => {
    SEDT = i;
    ES = EC = EK = null;
    R();
  },
  sedCtr: (i) => {
    SEDT = "c";
    EC = EK = null;
    ES = i;
    R();
  },
  sedTog: (i) => sedTog(i),
  addCtr: () => addCtr(),
  ctrEd: (i) => {
    const contrato = S.contratos.find((c) => c.id === i);
    if (contrato?.fin < today()) return toast("Los contratos históricos no se pueden modificar");
    EC = i;
    SEDT = "c";
    R();
  },
  cancelCtr: () => {
    EC = null;
    R();
  },
  delCtr: (i) => delCtr(i),
  addCc: () => addCc(),
  ccEd: (i) => {
    EK = i;
    R();
  },
  cancelCc: () => {
    EK = null;
    R();
  },
  delCc: (i) => delCc(i),
  ccAuto: () => ccAuto(),
  perTab: (i) => {
    PERT = i;
    EP = null;
    PFOTO = "";
    R();
    if (i === "p") renderPlanillasEnPersonal();
  },
  perSedAdd: () => perSedAdd(),
  perSedDel: (i) => perSedDel(i),
  perCerAdd: () => perCerAdd(),
  perCerDel: (i) => perCerDel(i),
  horEst: (i) => horEst(i),
};
const NEW_IN = {
  sedQ: (el) => {
    SQ = el.value;
    $("#sed_t").innerHTML = sedTbl();
  },
  perQ: (el) => {
    PQ = el.value;
    $("#per_t").innerHTML = perTbl();
  },
};
const NEW_CH = {
  perFoto: (el) => perFotoSel(el),
  horSede: (el) => {
    HFS = el.value;
    R();
  },
  horDia: (el) => horDia(el),
};
VW.mat = () => {
  const a = ED
    ? S.alu.find((x) => x.id === ED)
    : PRE
      ? preAlu(PRE)
      : {
          est: "Activo",
          con: "Ninguna",
          mod: "Formativo",
          sex: "M",
          cm: 0,
          cmen: 0,
          mes: 1,
          pag: 0,
          sede: S.sedes[0].id,
          dep: S.deportes[0].id,
        };
  const r = (k, x, t = "text", e = "") =>
    `<input id=m_${k} type=${t} value="${esc(x)}" data-r=1 class="${x ? "" : "bad"}" data-in=ck ${e}>`;
  adjInit(a);
  return `<div class=card><h3>${ED ? "Ficha " + esc(ED) : PRE ? "Matrícula desde pre-registro (" + esc(PRE.modalidad) + ")" : "Nueva matrícula"} <span class=mu>· fecha ${esc(a.fecha || today())}</span></h3><p class=mu>Puedes guardar con datos pendientes: los campos en rojo se completan después.</p><div class=msec><h4 class=bh><span class=mnum>1</span>Datos del alumno</h4><div class=mtop><div class=mleft><div class="fg mfields">${fl("Nombres", `<input id=m_nom value="${esc(a.nom || "")}">`)}${fl("Apellidos", `<input id=m_ape value="${esc(a.ape || "")}">`)}${fl("DNI", r("dni", a.dni || "", "text", "maxlength=8 inputmode=numeric data-d=1"))}${fl("Sexo", "<select id=m_sex>" + o([["M", "Masculino"], ["F", "Femenino"]], a.sex) + "</select>")}${fl("Fecha de nacimiento", `<input id=m_nac type=date value="${esc(a.nac || "")}" data-ch=upHor>`)}${fl("Categoría y edad", '<b id=m_cat class="u-py-8">-</b>')}${fl("Seguro médico", r("seg", a.seg || ""))}</div><label class="chk"><input type=checkbox id=m_cons ${a.cons ? "checked" : ""}><span>Consentimiento de protección de datos personales (Ley N° 29733)</span></label></div><div class=mfoto><span class=mfoto-l>Foto del alumno</span><button type=button class="foto-box" id=foto_box data-f=adjFoto aria-label="Elegir foto del alumno">${fotoBox()}</button></div></div></div><div class=msec><h4 class=bh><span class=mnum>2</span>Apoderado y contacto</h4><div class=fg>${fl("Apoderado", r("an", a.an || ""))}${fl("Celular", r("ac", a.ac || "", "text", "maxlength=9 inputmode=numeric data-d=1"))}${fl("Correo", r("am", a.am || "", "email"))}</div></div><div class=mcols><div class=msec><h4 class=bh><span class=mnum>3</span>Inscripción, sede y horario</h4><div class=fg>${fl("Deporte", "<select id=m_dep data-ch=upHor>" + o(S.deportes.map((d) => [d.id, d.nombre]), a.dep) + "</select>")}${fl("Sede", "<select id=m_sed data-ch=upHor>" + o(S.sedes.map((d) => [d.id, d.nombre]), a.sede) + "</select>")}${fl("Horario", "<select id=m_hor></select>")}${fl("Condición", "<select id=m_con>" + o(["Ninguna", "Media Beca", "Becado"].map((x) => [x, x]), a.con) + "</select>")}${fl("Modalidad", "<select id=m_mod>" + o(["Formativo", "Competitivo"].map((x) => [x, x]), a.mod) + "</select>")}${fl("Estado", "<select id=m_est>" + o(["Activo", "Inactivo"].map((x) => [x, x]), a.est) + "</select>")}</div></div><div class=msec><h4 class=bh><span class=mnum>4</span>Facturación y cronograma de cuotas</h4><div class=bill><div class=fg>${fl("Costo matrícula (S/)", `<input id=m_cm data-in=cron type=number min=0 value="${esc(a.cm)}">`)}${fl("Costo mensualidad (S/)", `<input id=m_cmen data-in=cron type=number min=0 value="${esc(a.cmen)}">`)}${fl("Plan / Meses contratados", `<input id=m_mes data-in=cron type=number min=0 max=36 step=1 value="${esc(a.mes)}">`)}${fl("Monto pagado (S/)", `<input id=m_pag data-in=cron type=number min=0 value="${esc(a.pag)}">`)}${fl("Monto a pagar hoy (S/)", `<input id=m_hoy type=number min=0 step=0.01 data-in=cron value="0">`)}${fl("Método de pago", "<select id=m_mp>" + o([["Efectivo", "Efectivo"], ["Transferencia", "Transferencia"], ["Yape/Plin", "Yape/Plin"]], a.mp || "Efectivo") + "</select>")}</div><div class="cron"><b>Cronograma de cuotas generado automáticamente</b><div id=cron_t></div></div></div></div></div><div class=row id=ad_r>${adjBoton()}</div><div class=row><button data-f=matPay>Guardar matrícula</button><button class=g data-f=limpiarMat>Limpiar formulario</button><button class=g data-f=carnetMat>Generar carnet</button><button class=g data-f=qrPadres>QR para padres</button><button class=g data-f=go data-i=dir>Cancelar</button></div></div>`;
};

function upHor() {
  const y = +v("m_nac").slice(0, 4),
    c = $("#m_cat");
  if (!c) return;
  c.textContent = y
    ? catOk(y)
      ? "CAT-" + y + " · " + age(v("m_nac")) + " años"
      : "Fuera de rango (5 a 17 años)"
    : "-";
  c.classList.toggle("u-neg", !!(y && !catOk(y)));
  const cur = ED ? (S.alu.find((x) => x.id === ED) || {}).hor : PRE?.horario_id || "";
  const hs = S.hor.filter(
    (h) => h.est !== "Inactivo" && h.sede === v("m_sed") && h.dep === v("m_dep") && (!y || h.cat === y),
  );
  $("#m_hor").innerHTML = o(
    hs.map((h) => [h.id, `${DIAS[h.dia] ? DIAS[h.dia] + " " : ""}${esc(h.cat)} · ${esc(h.ini)}-${esc(h.fin)}`]),
    v("m_hor") || cur,
    "Sin horario aún",
  );
}
/* Asigna el tramo de un abono nuevo a matrícula y cuotas, conservando el detalle
   dentro del movimiento de caja para que sobreviva a la sincronización con Supabase. */
function distribuirAbonoMatricula(cm, cmen, meses, desde, hasta) {
  const cent = (n) => Math.round((Math.max(0, +n || 0) + Number.EPSILON) * 100) / 100;
  let inicio = cent(desde), fin = cent(hasta);
  if (fin <= inicio) return [];
  const tramos = [],
    matricula = cent(cm),
    mensualidad = cent(cmen),
    totalMeses = Math.min(36, Math.max(0, parseInt(meses) || 0));
  if (matricula > 0) tramos.push({ destino: "Matrícula", cuota: 0, inicio: 0, fin: matricula });
  for (let n = 1; n <= totalMeses && mensualidad > 0; n++) {
    const a = matricula + (n - 1) * mensualidad;
    tramos.push({ destino: "Cuota", cuota: n, inicio: a, fin: a + mensualidad });
  }
  return tramos.map((t) => ({
    destino: t.destino,
    cuota: t.cuota,
    monto: cent(Math.max(0, Math.min(fin, t.fin) - Math.max(inicio, t.inicio))),
  })).filter((x) => x.monto > 0.009);
}

async function saveAlu() {
  if (PRE_GUARDANDO) return;
  PRE_GUARDANDO = true;
  try {
  if (PREID) {
    try { if (await preregistroRecuperar()) return; }
    catch { return toast("No se pudo consultar el resultado. Conserva la solicitud y reintenta."); }
  }
  const { d, e } = validarAlumno({
      nom: v("m_nom"),
      ape: v("m_ape"),
      dni: v("m_dni"),
      ac: v("m_ac"),
      am: v("m_am"),
      an: v("m_an"),
      seg: v("m_seg"),
      nac: v("m_nac"),
      sex: v("m_sex"),
      mod: v("m_mod"),
      con: v("m_con"),
      est: v("m_est"),
      cm: v("m_cm") || 0,
      cmen: v("m_cmen") || 0,
      pag: v("m_pag") || 0,
    }),
    y = +d.nac.slice(0, 4);
  if (!e.length && !catOk(y))
    e.push(`Fecha de nacimiento fuera del rango: solo nacidos entre ${anioLimaActual() - 17} y ${anioLimaActual() - 5}`);
  if (!S.sedes.some((s) => s.id === v("m_sed")) || !S.deportes.some((x) => x.id === v("m_dep")))
    e.push("Sede o deporte inválido");
  if (e.length) return toast(e[0]);
  const mesesRaw = v("m_mes");
  const mesesContratados = mesesRaw === "" ? 0 : Number(mesesRaw);
  if (!Number.isInteger(mesesContratados) || mesesContratados < 0 || mesesContratados > 36)
    return toast("Los meses contratados deben ser un número entero entre 0 y 36.");
  const old = ED ? S.alu.find((x) => x.id === ED) : null,
    horarioId = v("m_hor"),
    hh = horarioId ? S.hor.find((h) => h.id === horarioId) : null;
  const requiereHorario = !old ||
    old.sede !== v("m_sed") ||
    old.dep !== v("m_dep") ||
    old.nac !== d.nac;
  if (requiereHorario && !horarioId)
    return toast("Selecciona un horario válido para la nueva matrícula o el cambio de sede, deporte o fecha de nacimiento.");
  if (
    horarioId &&
    (!hh ||
      hh.est === "Inactivo" ||
      hh.sede !== v("m_sed") ||
      hh.dep !== v("m_dep") ||
      +hh.cat !== y)
  )
    return toast("El horario seleccionado no corresponde a la sede, deporte y categoría del alumno, o está inactivo.");
  Object.assign(d, {
    dep: v("m_dep"),
    sede: v("m_sed"),
    hor: hh ? hh.id : "",
    foto: IMG_OK.test(DW.foto || "") ? DW.foto : "",
    mes: mesesContratados,
    cons: !!($("#m_cons") && $("#m_cons").checked),
    mp: ["Efectivo", "Transferencia", "Yape/Plin"].includes(v("m_mp")) ? v("m_mp") : "Efectivo",
    hoy: monto(v("m_hoy") || 0) ?? 0,
  });
  const centimos = (n) => Math.round((Number(n) || 0) * 100);
  const tieneAbonosCuotas = old && S.cuotas.some(
    (cuota) => cuota.aid === old.id && (+cuota.a || 0) > 0.009,
  );
  if (old && ((+old.pag || 0) > 0.009 || tieneAbonosCuotas) &&
      (centimos(old.cm) !== centimos(d.cm) ||
       centimos(old.cmen) !== centimos(d.cmen) ||
       (+old.mes || 0) !== (+d.mes || 0)))
    return toast("No puedes modificar los importes o meses del contrato mientras existan pagos registrados. Primero revierte todos los pagos y luego actualiza el contrato.");
  const totalContrato = Math.round(((+d.cm || 0) + (+d.cmen || 0) * (+d.mes || 0)) * 100) / 100;
  if ((+d.pag || 0) > totalContrato + 0.009)
    return toast("El monto pagado no puede superar el total de matrícula y mensualidades contratadas.");
  if (d.dni && S.alu.some((x) => x.dni === d.dni && x.id !== ED))
    return toast("Ese DNI ya está registrado");
  let id = old ? old.id : "";
  if (!old) {
    const qaId = window.__ERP_QA_NEXT_ALUMNO_ID__;
    const qaOverride =
      SB === "https://yiredilknlwbzwvwlqyx.supabase.co" &&
      U?.rol === "ADM" &&
      /^QA-MAT-[0-9]{8}$/.test(String(qaId || "")) &&
      !S.alu.some((a) => a.id === qaId);
    if (qaOverride) {
      id = nid();
    } else {
      const anio = Number(String(Y).slice(-2));
      try {
        const reserva = await sb("/rest/v1/rpc/siguiente_id_matricula", {
          method: "POST",
          body: JSON.stringify({ p_anio: anio }),
        });
        if (!reserva.ok) {
          console.error("No se pudo reservar el código de matrícula:", await reserva.text());
          return toast("No se pudo reservar un código de matrícula. No se guardó ningún cambio.");
        }
        id = await reserva.json();
        const prefijo = String(anio).padStart(2, "0");
        if (typeof id !== "string" || !new RegExp("^" + prefijo + "[0-9]{4}$").test(id) ||
            S.alu.some((a) => a.id === id)) {
          return toast("Supabase devolvió un código de matrícula inválido o repetido. No se guardó ningún cambio.");
        }
      } catch (error) {
        console.error("Error reservando código de matrícula:", error);
        return toast("No se pudo reservar un código de matrícula por un problema de conexión.");
      }
    }
  }
  const pagadoAnterior = old ? Math.max(0, +old.pag || 0) : 0,
    delta = Math.round((d.pag - pagadoAnterior) * 100) / 100,
    dc = { qt: old && old.qt ? old.qt : tok() };
  const reversas = delta < 0 ? calcularReversionesCaja(S.caja, id, -delta) : [];
  if (delta < 0) {
    const disponible = reversas.reduce((s, x) => s + x.monto, 0);
    if (Math.abs(disponible - -delta) > 0.009)
      return toast("No se puede reducir el pago: los ingresos originales disponibles en caja no cubren la reversión.");
  }
  if (PREID && (Object.keys(DP).length || DW.foto !== (PRE.foto || "")))
    return toast("Conserva los documentos de la solicitud al convertir. Puedes revisar la ficha después.");
  try {
    await adjCommit(id);
  } catch (e) {
    return toast("No se pudo subir un archivo (solo JPG, PNG o PDF de hasta 5 MB)");
  }
  Object.assign(d, { foto: DW.foto, dnf: DW.dnf, dsg: DW.dsg, dfm: DW.dfm });
  Object.assign(d, dc);
  if (old) Object.assign(old, d);
  else S.alu.push({ id, fecha: today(), ...d });
  regenCuotas(
    id,
    S.alu.find((x) => x.id === id),
  );
  if (delta > 0) {
    S.caja.push({
      _id: uid(),
      f: today(),
      sede: d.sede,
      t: "I",
      c: "Matrícula / mensualidad",
      d: id,
      m: delta,
      // La aplicación por concepto/cuota queda ligada al ingreso original.
      k: "matricula:" + id + "|aplicacion:" + encodeURIComponent(JSON.stringify(
        distribuirAbonoMatricula(d.cm, d.cmen, d.mes, pagadoAnterior, d.pag),
      )),
    });
  } else if (delta < 0) {
    reversas.forEach((x) => {
      S.caja.push({
        _id: uid(),
        f: today(),
        sede: x.sede,
        t: "E",
        c: "Reversión de pago de matrícula",
        d: id,
        m: x.monto,
        k: "reversion:" + x.originalId,
      });
    });
  }
  if (PREID) {
    await preregistroConvertir(id);
    return;
  }
  save();
  const pf = falta(d);
  sv.then(() => {
    if (!SAVE_OK) return;
    adjLimpiar(id);
    if (!old || FRESH === id) {
      FRESH = id;
      ED = id;
      R();
      toast(pf.length
        ? "Matrícula guardada con datos pendientes: " + pf.join(", ")
        : "Matrícula guardada. Ya puedes generar el carnet.");
    } else {
      go("dir");
      toast(pf.length
        ? "Matrícula actualizada con datos pendientes: " + pf.join(", ")
        : "Matrícula actualizada");
    }
  });
  } finally { PRE_GUARDANDO = false; }
}
const addMes = (f, n) => {
  const [y, m, d] = f.split("-").map(Number),
    x = new Date(Date.UTC(y, m - 1 + n, 1)),
    ult = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(d, ult));
  return x.toISOString().slice(0, 10);
};
/* Distribuye el pago primero a matrícula y luego a cuotas en orden cronológico. */
function cronograma(a) {
  const n = Math.min(36, Math.max(0, parseInt(a.mes) || 0)),
    m = Math.max(0, Math.round((+a.cmen || 0) * 100) / 100),
    matricula = Math.max(0, Math.round((+a.cm || 0) * 100) / 100),
    base = a.fecha || today(),
    r = [];
  let resto = Math.max(0, Math.round((+a.pag || 0) * 100) / 100),
    pagadoMatricula = Math.min(matricula, resto);
  resto = Math.round((resto - pagadoMatricula) * 100) / 100;
  for (let i = 1; i <= n; i++) {
    const abonado = Math.min(m, resto),
      saldo = Math.round((m - abonado) * 100) / 100,
      e = saldo <= 0.009 ? "Pagada" : abonado > 0 ? "Parcial" : "Pendiente";
    resto = Math.round((resto - abonado) * 100) / 100;
    r.push({ n: i, f: addMes(base, i), m, a: abonado, s: saldo, e });
  }
  return { cuotas: r, matricula: { m: matricula, a: pagadoMatricula, s: Math.round((matricula - pagadoMatricula) * 100) / 100 } };
}
function regenCuotas(id, a) {
  const plan = cronograma(a).cuotas;
  for (const c of plan) {
    const existente = S.cuotas.find((x) => x.aid === id && +x.n === c.n);
    if (existente) Object.assign(existente, c, { e: c.e });
    else S.cuotas.push({ id: `CUO-${id}-${c.n}`, aid: id, ...c });
  }
  // No se eliminan cuotas históricas si se reduce el número de meses contratado.
  S.cuotas.filter((x) => x.aid === id && !plan.some((c) => c.n === +x.n)).forEach((x) => {
    x.e = "Anulada";
  });
}
/* Calcula cuánto puede revertirse de cada ingreso, sin alterar ni borrar movimientos previos. */
function calcularReversionesCaja(caja, alumnoId, importe) {
  let pendiente = Math.round(Math.max(0, importe) * 100) / 100;
  const ingresos = caja.filter((x) => x.d === alumnoId && x.t === "I" &&
    (x.c === "Matrícula / mensualidad" || (typeof x.k === "string" && x.k.startsWith("matricula:" + alumnoId + "|"))));
  const resultado = [];
  // Ordenar por marca temporal de registro, no por el orden del lote ni por UUID.
  // En filas antiguas la marca se aproxima a medianoche de su fecha histórica.
  const fechaRegistro = (ingreso) => {
    const registrada = Date.parse(ingreso.ts || "");
    if (Number.isFinite(registrada)) return registrada;
    return Date.parse(ingreso.f + "T00:00:00-05:00") || 0;
  };
  const ordenados = ingresos.sort((a, b) =>
    fechaRegistro(b) - fechaRegistro(a) ||
    String(b._id || "").localeCompare(String(a._id || "")),
  );
  for (const ingreso of ordenados) {
    // Los movimientos persistidos reciben _id desde la capa de datos. No inventar
    // identificadores aquí: esta función también se usa para prevalidar el ajuste.
    const originalId = ingreso._id;
    if (!originalId) continue;
    const revertido = caja.filter((x) => x.t === "E" && x.k === "reversion:" + originalId)
      .reduce((s, x) => s + (+x.m || 0), 0);
    const disponible = Math.max(0, Math.round(((+ingreso.m || 0) - revertido) * 100) / 100);
    const monto = Math.min(disponible, pendiente);
    if (monto > 0.009) {
      const tramo = { originalId, monto: Math.round(monto * 100) / 100 };
      if (ingreso.sede !== undefined) tramo.sede = ingreso.sede;
      resultado.push(tramo);
      pendiente = Math.round((pendiente - monto) * 100) / 100;
    }
    if (pendiente <= 0.009) break;
  }
  // Si no alcanza el saldo original, devolver solo lo realmente reversible.
  // saveAlu compara la suma con el importe solicitado y bloquea el guardado.
  return resultado;
}
function cronRender() {
  const t = $("#cron_t");
  if (!t) return;
  const old = ED ? S.alu.find((x) => x.id === ED) : null,
    a = {
      fecha: (old && old.fecha) || today(),
      cm: v("m_cm"),
      cmen: v("m_cmen"),
      mes: v("m_mes"),
      pag: v("m_pag"),
    },
    plan = cronograma(a),
    c = plan.cuotas,
    tot = plan.matricula.m + c.reduce((s, x) => s + x.m, 0),
    hoy = today();
  t.innerHTML =
    tbl(
      ["Cuota #", "Fecha venc.", "Importe S/", "Abonado S/", "Saldo S/", "Estado"],
      c.map((x) => {
        const venc = x.e !== "Pagada" && x.f < hoy;
        return `<tr><td>${x.n}</td><td>${esc(x.f)}</td><td>${money(x.m)}</td><td>${money(x.a)}</td><td>${money(x.s)}</td><td><span class="b ${x.e === "Pagada" ? "ok" : x.e === "Parcial" ? "wa" : "no"}">${venc && x.e !== "Parcial" ? "Vencida" : x.e}</span></td></tr>`;
      }),
    ) + `<p><b>Matrícula: ${money(plan.matricula.m)}</b> · Abonado: ${money(plan.matricula.a)} · Saldo: ${money(plan.matricula.s)}</p><p><b>Monto total proyectado: ${money(tot)}</b> <span class=mu>(matrícula + cuotas)</span></p>`;
}
/* "Monto a pagar hoy" y "Monto pagado" se mantienen coherentes; el flujo de caja sigue usando Monto pagado. */
function cronSync(el) {
  const old = ED ? (S.alu.find((x) => x.id === ED) || {}).pag || 0 : 0,
    r2 = (n) => Math.round(n * 100) / 100;
  if (el.id === "m_hoy" && $("#m_pag")) {
    const abonoHoy = Number(el.value);
    if (Number.isFinite(abonoHoy) && abonoHoy < 0) {
      el.value = "0";
      $("#m_pag").value = r2(old);
      toast("El monto a pagar hoy no puede ser negativo.");
    } else {
      $("#m_pag").value = r2(old + (Number.isFinite(abonoHoy) ? abonoHoy : 0));
    }
  } else if (el.id === "m_pag" && $("#m_hoy")) {
    $("#m_hoy").value = Math.max(0, r2((+el.value || 0) - old));
  }
  cronRender();
}
const fotoBox = () =>
  DW && DW.foto && IMG_OK.test(DW.foto)
    ? `<img src="${esc(DW.foto)}" alt="Foto del alumno"><span class="foto-cambiar">Cambiar foto</span>`
    : `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Elegir foto...</span>`;
function carnet(id) {
  const a = S.alu.find((x) => x.id === id);
  if (!a) return;
  // Esperar a que Supabase confirme el qr_token antes de mostrar/imprimir el QR.
  carnetUrl(a);
  sv.then(() => {
    if (!SAVE_OK) {
      toast("No se pudo guardar el código QR. Inténtalo de nuevo antes de imprimir.");
      return;
    }
    modal(
      `<h3>${esc(a.nom + " " + a.ape)}</h3>${IMG_OK.test(a.foto || "") ? `<img src="${esc(a.foto)}" width=90 height=90 class="u-rounded-6">` : "<p class=mu>Sin foto</p>"}<p><b>${esc(a.id)}</b><br>${esc(dn(a.dep))} · CAT-${esc(a.nac.slice(0, 4))} · ${esc(sn(a.sede))}</p>${qr(carnetUrl(a))}<div class="row u-jc-center"><button data-f=print>Imprimir (PVC / papel)</button></div>`,
    );
  }).catch((e) => {
    console.error("No se pudo confirmar el código QR:", e);
    toast("No se pudo guardar el código QR. Inténtalo de nuevo.");
  });
}
const ed = (id) => {
  V = "mat";
  ED = id;
  R();
};
const dirL = () => {
  const q = (DF.q || "").toLowerCase().trim();
  return S.alu.filter(
    (a) =>
      (!DF.s || a.sede === DF.s) &&
      (!DF.d || a.dep === DF.d) &&
      (!DF.c || a.nac.slice(0, 4) === DF.c) &&
      (!DF.e || (DF.e === "Incompleto" ? falta(a).length : a.est === DF.e)) &&
      (!DF.p || (DF.p === "Moroso") === deuda(a) > 0) &&
      (!q ||
        (String(a.nom || "") + " " + String(a.ape || "")).toLowerCase().includes(q) ||
        String(a.dni || "").includes(q) ||
        String(a.id || "").includes(q)),
  );
};
const dirT = () =>
  tbl(
    ["Código", "Alumno", "DNI", "Sede", "Deporte", "Cat.", "Edad", "Estado", "Datos", "Pago", ""],
    dirL().map((a) => {
      const f = falta(a),
        dd = deuda(a);
      return `<tr class="${f.length ? "inc" : ""}"><td>${esc(a.id)}</td><td>${esc(a.nom + " " + a.ape)}</td><td>${a.dni ? esc(a.dni) : "<b class=u-neg>falta</b>"}</td><td>${esc(sn(a.sede))}</td><td>${esc(dn(a.dep))}</td><td>${esc(a.nac.slice(0, 4))}</td><td>${age(a.nac)}</td><td>${esc(a.est)}</td><td>${f.length ? `<span class="b no">Falta: ${f.join(", ")}</span>` : '<span class="b ok">Completa</span>'}</td><td><span class="b ${dd > 0 ? "no" : "ok"}">${dd > 0 ? "Moroso " + money(dd) : "Al día"}</span></td><td><button class="s" data-f="ed" data-i="${esc(a.id)}">Abrir</button></td></tr>`;
    }),
  );
VW.dir = () => {
  const sel = (k, l, a) =>
    fl(l, `<select data-ch=dfSet data-i=${k}>${o(a, DF[k], "Todos")}</select>`);
  return `<div class=card><div class=fg>${fl("Buscar por nombre, DNI o código", `<input id=q placeholder="Ej. Luis, 71234567 o 260001" value="${esc(DF.q || "")}" data-in=dirQ>`)}${sel(
    "s",
    "Sede",
    S.sedes.map((s) => [s.id, s.nombre]),
  )}${sel(
    "d",
    "Deporte",
    S.deportes.map((s) => [s.id, s.nombre]),
  )}${sel(
    "c",
    "Categoría",
    cats().map((c) => [c, "CAT-" + c]),
  )}${sel(
    "e",
    "Estado",
    ["Activo", "Inactivo", "Incompleto"].map((x) => [x, x]),
  )}${sel(
    "p",
    "Pago",
    ["Al día", "Moroso"].map((x) => [x, x]),
  )}</div><div class=row><button data-f=go data-i=mat>+ Nueva matrícula</button><button class=g data-f=clearDF>Limpiar filtros</button></div></div><div class=card><div id=dt>${dirT()}</div><div class=row><button class=g data-f=cp data-i=dir>Copiar para Excel</button></div></div>`;
};
VW.asis = () => {
  const hs = S.hor.filter((h) => U.rol !== "ENT" || h.profs.includes(U.id)),
    ss = [...new Set(hs.map((h) => h.sede))],
    g = hs.filter((h) => h.sede === AS.s),
    gk = [
      ...new Map(
        g.map((h) => [h.dep + "|" + h.cat, [h.dep + "|" + h.cat, dn(h.dep) + " " + h.cat]]),
      ).values(),
    ],
    hh = g.filter((h) => h.dep + "|" + h.cat === AS.g),
    H = hh.find((h) => h.id === AS.h),
    rec = (t, r) =>
      S.asis.find((x) => x.f === today() && x.t === t && x.ref === r && x.h === AS.h) || {};
  const row = (t, r, n) => {
    const c = rec(t, r);
    return `<tr><td>${n}</td><td><button class="s ${c.ok === true ? "" : "g"}" data-f="mkA" data-i="${t}" data-j="${esc(r)}" data-k="1">Asistió</button> <button class="s ${c.ok === false ? "r" : "g"}" data-f="mkA" data-i="${t}" data-j="${esc(r)}" data-k="0">Faltó</button></td>${t === "A" && U.rol !== "ENT" ? `<td><button class="s ${c.pc === true ? "" : "g"}" data-f="mkP" data-i="${esc(r)}" data-j="1">${Number(S.fee ?? 5) === 0 && !pagoCampoActivo(r, AS.h) ? "Sin costo" : "Pagó"}</button> <button class="s ${c.pc === false ? "r" : "g"}" data-f="mkP" data-i="${esc(r)}" data-j="0">Debe</button></td>` : ""}</tr>`;
  };
  let list = "";
  if (H && AS.t === "A")
    list = tbl(
      U.rol === "ENT" ? ["Alumno", "Asistencia"] : ["Alumno", "Asistencia", "Pago de campo"],
      S.alu
        .filter((a) => a.est === "Activo" && a.hor === H.id)
        .filter((a) => !AS.only || rec("A", a.id).ok === true)
        .map((a) => row("A", a.id, esc(a.nom + " " + a.ape))),
    );
  if (H && AS.t === "P")
    list = tbl(
      ["Profesor", "Asistencia"],
      H.profs
        .filter((p) => U.rol !== "ENT" || p === U.id)
        .map((p) => row("P", p, esc((S.personal.find((x) => x.id === p) || {}).nom))),
    );
  const sl = (k, l, a, ph) => fl(l, `<select data-ch=setA data-i=${k}>${o(a, AS[k], ph)}</select>`);
  return `<div class=card><div class=fg>${sl(
    "s",
    "1. Sede",
    ss.map((s) => [s, sn(s)]),
    "Elige sede",
  )}${sl("g", "2. Deporte + categoría", gk, "Elige grupo")}${sl(
    "h",
    "3. Hora",
    hh.map((h) => [h.id, h.ini + " - " + h.fin]),
    "Elige hora",
  )}${sl(
    "t",
    "4. Tomar a",
    [
      ["A", "Alumnos"],
      ["P", "Personal"],
    ],
    "Elige",
  )}${fl("Pago de campo por alumno (S/)", `<input type=number min=0 step=0.01 ${U.rol === "ADM" ? "" : "disabled"} value="${S.fee ?? 5}" data-ch=setFee>`)}</div><div class=row><button data-f=qrFotoAbrir>Tomar foto del QR (cámara del celular)</button><button class=g data-f=scan>Escanear en vivo</button></div></div><div class=card>${list ? `<h3>${hl(H)} · ${today()}</h3><div class="row u-m-0-0-8"><button class="s ${AS.only ? "" : "g"}" data-f=toggleOnly>Solo los que asistieron</button></div>${list}<p class=mu>${Number(S.fee ?? 5) === 0 ? 'Al marcar "Sin costo" se liquida la asistencia sin crear un movimiento de Caja.' : 'Al marcar "Pagó" se registra un ingreso en la caja de la sede.'} Los alumnos inactivos no aparecen, pero conservan su historial.</p>` : "<p class=mu>Completa los 4 filtros para ver la lista.</p>"}</div>`;
};
const setA = (k, x) => {
  AS[k] = x;
  if (k === "s") AS.g = AS.h = "";
  if (k === "g") AS.h = "";
  R();
};
function mkA(t, r, ok) {
  let x = S.asis.find((x) => x.f === today() && x.t === t && x.ref === r && x.h === AS.h);
  if (x) x.ok = ok;
  else S.asis.push({ f: today(), t, ref: r, h: AS.h, ok });
  save();
  R();
}
function pagoCampoActivo(r, h, fecha = today()) {
  const base = `campo|${fecha}|${r}|${h}`;
  return S.caja.some((ingreso) => {
    if (ingreso.t !== "I" || (ingreso.k !== base && !String(ingreso.k || "").startsWith(base + "|"))) return false;
    const revertido = S.caja
      .filter((movimiento) => movimiento.t === "E" && movimiento.k === `reversion-campo:${ingreso._id}`)
      .reduce((total, movimiento) => total + (+movimiento.m || 0), 0);
    return (+ingreso.m || 0) - revertido > 0.009;
  });
}
function mkP(r, pc) {
  const fee = monto(S.fee ?? 5);
  if (pc && fee === null)
    return toast("El pago de campo debe ser un importe válido no negativo, con máximo dos decimales.");
  let x = S.asis.find((x) => x.f === today() && x.t === "A" && x.ref === r && x.h === AS.h);
  if (!x) {
    x = { f: today(), t: "A", ref: r, h: AS.h };
    S.asis.push(x);
  }

  const base = `campo|${today()}|${r}|${AS.h}`;
  const ingresos = S.caja.filter((c) =>
    c.t === "I" && (c.k === base || String(c.k || "").startsWith(base + "|")),
  );
  const activos = ingresos.filter((ingreso) => {
    const revertido = S.caja
      .filter((c) => c.t === "E" && c.k === `reversion-campo:${ingreso._id}`)
      .reduce((total, c) => total + (+c.m || 0), 0);
    return (+ingreso.m || 0) - revertido > 0.009;
  });

  if (pc) {
    if (activos.length > 1) {
      return toast("Se detectaron varios ingresos activos para esta asistencia. Marca «Debe» para revertirlos antes de volver a cobrar.");
    }
    const actual = activos[0];
    if (actual) {
      if (x.pc === true && x.pcId === actual._id) return;
      x.pc = true;
      x.pcId = actual._id;
    } else {
      x.pc = true;
      x.pcId = null;
      if (fee > 0) {
        const alumno = S.alu.find((a) => a.id === r);
        if (!alumno) return toast("No se encontró el alumno para registrar el pago de campo.");
        const movementId = window.__ERP_QA_NEXT_CAJA_ID__ || uid();
        if (window.__ERP_QA_NEXT_CAJA_ID__) delete window.__ERP_QA_NEXT_CAJA_ID__;
        x.pcId = movementId;
        S.caja.push({
          _id: movementId,
          f: today(),
          sede: alumno.sede,
          t: "I",
          c: "Pago de campo",
          d: r,
          m: fee,
          k: base + "|" + movementId,
        });
      }
    }
  } else {
    // El ledger admite una sola reversión por ingreso de campo. Si encuentra
    // una reversión parcial heredada, no crea otra ni desvincula la asistencia:
    // requiere revisión controlada para no perder trazabilidad.
    const reversasParciales = activos.filter((pagoActivo) => {
      const yaRevertido = S.caja
        .filter((c) => c.t === "E" && c.k === `reversion-campo:${pagoActivo._id}`)
        .reduce((total, c) => total + (+c.m || 0), 0);
      const pendiente = Math.round(((+pagoActivo.m || 0) - yaRevertido) * 100) / 100;
      return yaRevertido > 0.009 && pendiente > 0.009;
    });
    if (reversasParciales.length) {
      return toast("Existe una reversión parcial de campo. Se requiere revisión administrativa antes de cambiar el estado del pago.");
    }

    x.pc = false;
    x.pcId = null;
    for (const pagoActivo of activos) {
      S.caja.push({
        _id: uid(),
        f: today(),
        sede: pagoActivo.sede,
        t: "E",
        c: "Reversión de pago de campo",
        d: r,
        m: Math.round((+pagoActivo.m || 0) * 100) / 100,
        k: `reversion-campo:${pagoActivo._id}`,
      });
    }
  }

  save();
  R();
  return sv;
}
VW.kits = () => {
  const adm = KS && U.rol === "ADM",
    edKey = String(KE ?? "").trim(),
    ed = edKey
      ? S.kits.find(
          (x) =>
            String(x._id ?? "").trim() === edKey ||
            String(x.id ?? "").trim() === edKey ||
            String(x.code ?? "").trim() === edKey ||
            String(x.codigo ?? "").trim() === edKey
        ) || {}
      : {};
  return `<div class=card><h3>${KE ? "Editar venta" : "Nueva venta"}</h3><div class=kitw><div class=kitf><div class=fg><label class="u-col-full">Buscar alumno (código, DNI, nombres o apellidos)<input id=k_q value="${esc(KQ)}" data-in=kitQ autocomplete=off placeholder="Escribe al menos 2 letras o números"></label><div id=k_res class="u-col-full"></div><input type=hidden id=k_a value="${esc(ed.aid || KSEL || "")}">${kSelHtml()}${fl("Prenda", "<select id=k_p>" + o(["Kit completo", "Polo", "Short", "Calcetines"].map((x) => [x, x]), ed.p || "Kit completo") + "</select>")}${fl("Talla", "<select id=k_t>" + o(["6", "8", "10", "12", "14", "S", "M", "L", "XL"].map((x) => [x, x]), ed.t || "6") + "</select>")}${fl("Nombre en camiseta", '<input id=k_n autocomplete=off placeholder="Ej. JUAN" data-in=shirtDraw value="' + esc(ed.n || "") + '">')}${fl("Número elegido", '<input id=k_u inputmode=numeric autocomplete=off maxlength=3 placeholder="00" data-in=kNumTyped value="' + esc(ed.u || KNUM || "") + '">')}${fl("Fecha de pedido", `<input id=k_f type=date value="${esc(ed.f || today())}">`)}${fl("Fecha de entrega", "<input id=k_e type=date value=" + esc(ed.e || "") + ">")}${fl("Precio público (S/)", "<input id=k_pr type=number min=0 value=" + esc(ed.pr ?? 90) + ">")}${fl("Costo de confección (S/)", "<input id=k_c type=number min=0 value=" + esc(ed.c ?? 45) + ">")}</div><div class=row><button data-f=kitPay>${KE ? "Guardar cambios" : "Registrar venta"}</button>${KE ? "<button class=g data-f=cancelKit>Cancelar</button>" : ""}</div></div>${shirtHtml()}</div></div><div class=card>${tbl(
    ["Código", "Alumno", "Prenda", "Talla", "Camiseta", "Pedido", "Entrega", "Cobrado", "Estado"].concat(
      adm ? ["Costo", "Utilidad", "Acciones"] : ["Acciones"],
    ),
    S.kits.map((k) => {
      const anulada = k.est === "Anulada";
      const key = esc(k._id || k.id || k.code || k.codigo || "");
      return `<tr><td>${esc(k.code)}</td><td>${esc(k.al)}</td><td>${esc(k.p)}</td><td>${esc(k.t)}</td><td>${esc(k.n)} ${esc(k.u)}</td><td>${esc(k.f)}</td><td>${esc(k.e || "Pendiente")}</td><td>${money(k.pr)}</td><td><span class="b ${anulada ? "no" : "ok"}">${anulada ? "Anulada" : "Activa"}</span></td>${adm ? `<td>${money(k.c)}</td><td><b>${money(anulada ? 0 : k.pr - k.c)}</b></td>` : ""}<td>${anulada ? "—" : `<button class="s g act" data-f=kitEd data-i="${key}" title="Modificar" aria-label="Modificar">${iac("edit")}</button> <button class="s r act" data-f=delKit data-i="${key}" title="Anular" aria-label="Anular">${iac("trash")}</button>`}</td></tr>`;
    }))}<div class=row><button class=g data-f=cp data-i=kits>Copiar para Excel</button>${U.rol === "ADM" ? `<button class=g data-f=toggleKS>${KS ? "Ocultar" : "Mostrar"} costos y utilidad</button>` : ""}</div>${adm ? `<p><b>Utilidad total de indumentaria: ${money(S.kits.filter((k) => k.est !== "Anulada").reduce((t, k) => t + k.pr - k.c, 0))}</b></p>` : ""}</div>`;
};
let KIT_SAVE_PENDING = false;
const prefijoKitPendiente = () => `erp.kits.pendiente.${SB}.${UID}.`;
function kitPendiente(signature) {
  try {
    const prefijo = prefijoKitPendiente();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefijo)) continue;
      const operation = JSON.parse(localStorage.getItem(key) || "null");
      if (operation?.signature === signature && typeof operation.id === "string") {
        return { key, ...operation };
      }
    }
  } catch (_) {}
  return null;
}
function saveKit() {
  if (KIT_SAVE_PENDING) return;
  const a = S.alu.find((x) => x.id === v("k_a"));
  if (!a) return toast("Elige un alumno");
  const pr = monto(v("k_pr") || 0),
    cc = monto(v("k_c") || 0);
  if (pr === null || cc === null) return toast("Precio o costo inválido");
  if (
    !["Kit completo", "Polo", "Short", "Calcetines"].includes(v("k_p")) ||
    !["6", "8", "10", "12", "14", "S", "M", "L", "XL"].includes(v("k_t"))
  )
  return toast("Prenda o talla inválida");

  const editKey = String(KE ?? "").trim();
  const findKitMatch = (key) => {
    const cleanKey = String(key ?? "").trim();
    if (!cleanKey) return undefined;
    return S.kits.find(
      (x) =>
        String(x._id ?? "").trim() === cleanKey ||
        String(x.id ?? "").trim() === cleanKey ||
        String(x.code ?? "").trim() === cleanKey ||
        String(x.codigo ?? "").trim() === cleanKey
    );
  };

  const existingEdit = editKey ? findKitMatch(editKey) : null;
  const nu = KNUM ? +KNUM : "";
  if (
    nu &&
    a.mod === "Competitivo" &&
    ocup(a).has(nu) &&
    (!existingEdit || String(existingEdit.u ?? "") !== String(nu))
  )
    return toast("Ese número ya está ocupado en su categoría (±2 años)");

  if (!RX.fecha.test(v("k_f")) || (v("k_e") && !RX.fecha.test(v("k_e"))))
    return toast("Fechas inválidas");
  if (v("k_e") && v("k_e") < v("k_f"))
    return toast("La fecha de entrega no puede ser anterior a la fecha del pedido");

  const kit = {
    code: `KIT-${a.dep.slice(4)}-${v("k_t")}`,
    aid: a.id,
    al: a.nom + " " + a.ape,
    sede: a.sede,
    p: v("k_p"),
    t: v("k_t"),
    n: limpiar(v("k_n"), 30),
    u: limpiar(v("k_u"), 3).replace(/\D/g, ""),
    f: v("k_f"),
    e: v("k_e"),
    pr,
    c: cc,
    est: existingEdit?.est || "Activa",
  };

  let mensajeGuardadoKit = "";
  let kitPendingStorageKey = "";
  if (editKey) {
    if (!existingEdit) {
      KE = null;
      return toast("La venta ya no existe. Recarga e inténtalo de nuevo.");
    }
    if (existingEdit.est === "Anulada") return toast("Una venta anulada no se puede modificar.");
    const mismoImporte = (anterior, nuevo) =>
      Math.abs((Number(anterior) || 0) - (Number(nuevo) || 0)) < 0.01;
    if (
      existingEdit.aid !== kit.aid ||
      existingEdit.sede !== kit.sede ||
      existingEdit.f !== kit.f ||
      !mismoImporte(existingEdit.pr, kit.pr) ||
      !mismoImporte(existingEdit.c, kit.c)
    ) {
      return toast("Alumno, sede, fecha de pedido, precio y costo no se pueden cambiar en una venta registrada. Anúlala y registra una nueva.");
    }
    const realId = String(existingEdit._id ?? "").trim();
    const movimientos = S.caja.filter((c) => String(c.k ?? "").trim() === "kit|" + realId);
    const ingreso = movimientos[0];
    if (
      !realId || movimientos.length !== 1 || ingreso.t !== "I" ||
      ingreso.c !== "Indumentaria" || ingreso.sede !== existingEdit.sede ||
      ingreso.d !== existingEdit.aid || ingreso.f !== existingEdit.f ||
      !mismoImporte(ingreso.m, existingEdit.pr)
    ) {
      return toast("No se puede editar esta venta: el ingreso original de Caja no está conciliado de forma única. No se modificó nada.");
    }
    // Caja es un ledger inmutable: solo se editan datos operativos de entrega
    // y camiseta; alumno, sede, fecha del pedido, precio y costo quedan fijados.
    Object.assign(existingEdit, {
      code: kit.code, p: kit.p, t: kit.t, n: kit.n, u: kit.u, e: kit.e,
    });
    KE = null;
    mensajeGuardadoKit = "Venta actualizada";
  } else {
    const signature = JSON.stringify({ aid: kit.aid, sede: kit.sede, p: kit.p, t: kit.t,
      n: kit.n, u: kit.u, f: kit.f, e: kit.e, pr: kit.pr, c: kit.c });
    const pending = kitPendiente(signature);
    const qaId = window.__ERP_QA_NEXT_KIT_ID__;
    const id = pending?.signature === signature && typeof pending.id === "string"
      ? pending.id
      :
      QA_PERSISTENCIA &&
      U?.rol === "ADM" &&
      /^QA-KIT-\d{13}$/.test(String(qaId || "")) &&
      !S.kits.some((x) => x._id === qaId)
        ? (delete window.__ERP_QA_NEXT_KIT_ID__, qaId)
        : uid();
    const confirmada = pending?.signature === signature && S.kits.find((x) => String(x._id) === id);
    if (confirmada) {
      try { localStorage.removeItem(pending.key); } catch (_) {}
      return toast("La venta pendiente ya quedó registrada.");
    }
    const storageKey = pending?.key || prefijoKitPendiente() + id;
    kitPendingStorageKey = storageKey;
    try { localStorage.setItem(storageKey, JSON.stringify({ id, signature })); } catch (_) {}
    S.kits.push({ _id: id, ...kit });
    S.caja.push({ f: kit.f || today(), sede: kit.sede, t: "I", c: "Indumentaria", d: kit.aid, m: kit.pr, k: "kit|" + id });
    mensajeGuardadoKit = "Venta registrada";
  }

  KIT_SAVE_PENDING = true;
  save(mensajeGuardadoKit).then(() => {
    KIT_SAVE_PENDING = false;
    const errorTransporteIncierto = /Failed to fetch|NetworkError|network|connection|AbortError|aborted|timed? out|ERR_/i.test(SAVE_ERROR);
    if (!editKey && (SAVE_OK || !errorTransporteIncierto)) {
      if (kitPendingStorageKey) try { localStorage.removeItem(kitPendingStorageKey); } catch (_) {}
    }
  });
  KSEL = KNUM = KQ = "";
  R();
}
function delKit(id) {
  const targetId = String(id ?? "").trim();
  if (!targetId) {
    return toast("No se pudo identificar la venta a eliminar");
  }

  const match = S.kits.find(
    (k) =>
      String(k._id ?? "").trim() === targetId ||
      String(k.id ?? "").trim() === targetId ||
      String(k.code ?? "").trim() === targetId ||
      String(k.codigo ?? "").trim() === targetId
  );

  if (!match) {
    return toast("La venta no se encontró en la lista");
  }

  const realId = String(match._id ?? "").trim();
  const movimientos = S.caja.filter((c) => String(c.k ?? "").trim() === "kit|" + realId);
  if (match.est === "Anulada") return toast("La venta ya está anulada.");
  if (!realId || movimientos.length !== 1 || movimientos[0].t !== "I" || movimientos[0].c !== "Indumentaria" || movimientos[0].sede !== match.sede || Math.abs((+movimientos[0].m || 0) - (+match.pr || 0)) >= 0.01) {
    return toast("No se puede anular: el ingreso original de Caja no está vinculado y conciliado de forma única.");
  }
  if (S.caja.some((c) => c.k === "reversion-kit|" + realId)) return toast("La venta ya tiene una reversión registrada.");
  if (!confirm("¿Anular esta venta? Se conservará el ingreso original y se registrará un egreso de reversión en Caja.")) return;

  // La reversión la crea el trigger trg_auditar_anulacion_kit dentro
  // de la misma transacción que cambia el estado de la venta. No insertar otra
  // fila aquí: duplicaría el movimiento protegido por origen único.
  match.est = "Anulada";
  save();
  sv = sv.then(async () => {
    if (!SAVE_OK) return;
    try {
      await pull();
      R();
      toast("Venta anulada y reversión registrada en Caja");
    } catch (e) {
      console.error("La venta se anuló, pero no se pudo refrescar la vista de Caja.", e);
      toast("Venta anulada. Recarga para actualizar la reversión de Caja.");
    }
  });
  R();
}
function cajaAuditoria(x) {
  const origen = String(x.k || "");
  if (origen.startsWith("matricula:")) {
    const raw = origen.split("|aplicacion:")[1];
    if (raw) {
      try {
        const partes = JSON.parse(decodeURIComponent(raw));
        return partes.map((p) =>
          `${p.destino}${p.cuota ? " " + p.cuota : ""}: ${money(p.monto)}`
        ).join(" · ");
      } catch (e) {
        return "Abono de matrícula (detalle no disponible)";
      }
    }
  }
  if (origen.startsWith("reversion-campo:")) {
    const id = origen.slice("reversion-campo:".length),
      ingreso = S.caja.find((m) => m._id === id);
    return ingreso
      ? `Reversión vinculada al pago de campo del ${ingreso.f} por ${money(ingreso.m)}`
      : `Reversión vinculada al pago de campo ${id}`;
  }
  if (origen.startsWith("reversion-kit|")) {
    const id = origen.slice("reversion-kit|".length);
    return `Reversión de venta de indumentaria ${id}`;
  }
  if (origen.startsWith("reversion-manual:")) {
    return "Reversión del movimiento " + origen.slice("reversion-manual:".length);
  }
  if (origen.startsWith("reversion:")) {
    const id = origen.slice("reversion:".length),
      ingreso = S.caja.find((m) => m._id === id);
    return ingreso
      ? `Reversión vinculada al ingreso del ${ingreso.f} por ${money(ingreso.m)}`
      : `Reversión vinculada al ingreso ${id}`;
  }
  return "—";
}
const gastoCalculadoCaja = (concepto) => ["Pago de alquiler", "Planilla de entrenadores"].includes(concepto);
const conceptosCaja = (tipo) => tipo === "I"
  ? ["Otros"]
  : tipo === "E"
    ? ["Pago de alquiler", "Planilla de entrenadores", "Compras", "Otros"]
    : [];
const todasLasSedesCaja = "*";
const sedeCajaActual = () => AS.cs === todasLasSedesCaja
  ? todasLasSedesCaja
  : S.sedes.find((x) => x.id === AS.cs)?.id || S.sedes[0]?.id;
const enPeriodoCaja = (x) => !AS.cajaMes || x.f?.startsWith(AS.cajaMes + "-");
const movimientosVisiblesCaja = (sede) => S.caja.filter(
  (x) => (sede === todasLasSedesCaja || x.sede === sede) && enPeriodoCaja(x),
);
const origenReversionManual = "reversion-manual:";
let cajaOriginalId = "";

const claveCajaSesion = () => "erp.caja." + UID;
const prefijoCajaPendiente = () => `erp.caja.pendiente.${SB}.${UID}.`;
function cajaPendiente(id) {
  try {
    const prefijo = prefijoCajaPendiente();
    const clave = id ? prefijo + id : Object.keys(localStorage).find((k) => k.startsWith(prefijo));
    const actual = clave ? JSON.parse(localStorage.getItem(clave) || "null") : null;
    if (actual) return actual;
    const anterior = JSON.parse(sessionStorage.getItem(claveCajaSesion()) || "null");
    return !id || anterior?.p_id === id ? anterior : null;
  } catch {
    return null;
  }
}

function saldoReversibleCaja(x, reversiones) {
  if ((x.k && x.k !== "manual") || !x.f || !conceptosCaja(x.t).includes(x.c)) return 0;
  return (Math.round(x.m * 100) - (reversiones.get(x._id) || 0)) / 100;
}

function cajaParaUtilidad() {
  const excluidos = new Set(S.caja.filter((x) => x.t === "E" && gastoCalculadoCaja(x.c))
    .map((x) => origenReversionManual + x._id));
  // La recuperación de un pago de planilla tampoco es ingreso operativo:
  // su egreso se excluyó al reconocer el devengo.
  return S.caja.filter((x) => !excluidos.has(x.k) && !x.k?.startsWith("planilla-reversion:"));
}

VW.caja = () => {
  if (U?.rol !== "ADM" || !S.sedes.length) return "";
  const pendiente = cajaPendiente();
  const s = sedeCajaActual();
  const global = s === todasLasSedesCaja;
  const L = S.caja.filter((x) => x.sede === s);
  const reversiones = new Map();
  for (const x of L) {
    if (!x.k?.startsWith(origenReversionManual)) continue;
    const id = x.k.slice(origenReversionManual.length);
    reversiones.set(id, (reversiones.get(id) || 0) + Math.round(x.m * 100));
  }
  const visibles = movimientosVisiblesCaja(s);
  const b = visibles.reduce((t, x) => t + (x.t === "I" ? 1 : -1) * Math.round(x.m * 100), 0) / 100;
  const original = L.find((x) => x._id === cajaOriginalId);
  const saldo = original ? saldoReversibleCaja(original, reversiones) : 0;
  const reversa = saldo > 0;
  const hoy = today();
  const ocupado = PAYB ? " disabled" : "";
  const sede = fl("Sede", `<select data-ch=asCs>${o([[todasLasSedesCaja, "Todas las sedes"], ...S.sedes.map((x) => [x.id, x.nombre])], s)}</select>`);
  const periodo = fl("Mes del saldo", `<input type=month data-ch=cajaPeriodo value="${esc(AS.cajaMes || "")}">`);
  const campos = reversa
    ? `<p>Revertir ${esc(original.c)} · ${esc(original.d)} · Saldo ${money(saldo)}</p>`
    : `${fl("Tipo", '<select id=c_t data-ch=cajaTipo><option value=I>Ingreso</option><option value=E>Egreso</option></select>')}
      ${fl("Concepto", "<select id=c_c>" + o(conceptosCaja("I").map((x) => [x, x]), "", "Selecciona un concepto") + "</select>")}
      ${fl("Detalle", '<input id=c_d maxlength=120>')}`;
  const formulario = pendiente
    ? `<p>Operación por confirmar · ${esc(pendiente.p_fecha)} · ${money(pendiente.p_monto)}</p>
      <div class=row><button data-f=addCaja data-k="${esc(pendiente.p_id)}"${ocupado}>Reintentar operación</button></div>`
    : `<div class=fg>${campos}
      ${fl("Fecha", `<input id=c_f type=date min="${esc(reversa ? original.f : "1900-01-01")}" max="${hoy}" value="${hoy}">`)}
      ${fl("Monto (S/)", `<input id=c_m type=number min=0.01 step=0.01 max="${reversa ? saldo : 99999}">`)}
      </div><div class=row><button data-f=addCaja data-i="${esc(s)}" data-j="${esc(reversa ? original._id : "")}"${ocupado}>${reversa ? "Confirmar reversión" : "Registrar movimiento"}</button>
      ${reversa ? '<button class=g data-f=seleccionarReversionCaja>Cancelar</button>' : ""}</div>`;
  return `<div class=card>${sede}${global && !pendiente ? "" : formulario}</div><div class=card>${periodo}<h3>${global ? "Saldo global" : "Saldo de " + esc(sn(s))}: ${money(b)}</h3>${tbl(
    ["Fecha", ...(global ? ["Sede"] : []), "Tipo", "Concepto", "Detalle", "Trazabilidad", "Monto", "Acciones"],
    visibles.slice().reverse().map((x) => `<tr><td>${esc(x.f)}</td>${global ? `<td>${esc(sn(x.sede))}</td>` : ""}<td><span class="b ${x.t === "I" ? "ok" : "no"}">${x.t === "I" ? "Ingreso" : "Egreso"}</span></td><td>${esc(x.c)}</td><td>${esc(x.d)}</td><td>${esc(cajaAuditoria(x))}</td><td>${money(x.m)}</td><td>${
      !global && !pendiente && saldoReversibleCaja(x, reversiones) > 0
        ? `<button class=g data-f=seleccionarReversionCaja data-i="${esc(x._id)}">Revertir</button>` : ""
    }</td></tr>`),
  )}<div class=row><button class=g data-f=cp data-i=caja>Copiar para Excel</button></div></div>`;
};

function cajaPay(sede, original, boton, idPendiente) {
  if (U?.rol !== "ADM" || PAYB) return;
  if (busy || PULLING) return toast("Espera a que termine la sincronización.");
  let operacion = cajaPendiente(idPendiente);
  const reintento = !!idPendiente;
  if (reintento !== !!operacion) {
    R();
    return toast(reintento ? "La operación pendiente ya no está disponible." : "Confirma primero la operación pendiente.");
  }
  if (!operacion) {
    const fecha = v("c_f");
    const montoManual = monto(v("c_m"));
    if (montoManual === null || montoManual <= 0) return toast("Monto inválido");
    if (!fechaOk(fecha) || fecha > today()) return toast("Fecha inválida");
    operacion = { p_id: crypto.randomUUID(), p_fecha: fecha, p_monto: montoManual };
    if (original) {
      const movimiento = S.caja.find((x) => x._id === original && x.sede === sede);
      if (!movimiento || fecha < movimiento.f) return toast("Fecha o movimiento original inválido");
      operacion.p_original = original;
    } else {
      const concepto = v("c_c"), tipo = v("c_t");
      if (!concepto) return toast("Concepto obligatorio");
      if (!conceptosCaja(tipo).includes(concepto)) return toast("El concepto no corresponde al tipo de movimiento.");
      if (!S.sedes.some((x) => x.id === sede)) return toast("Sede inválida");
      Object.assign(operacion, { p_sede: sede, p_tipo: tipo, p_concepto: concepto, p_detalle: limpiar(v("c_d"), 120) });
    }
  }

  const prefijo = prefijoCajaPendiente();
  const clave = prefijo + operacion.p_id;
  try {
    localStorage.setItem(clave, JSON.stringify(operacion));
    const anterior = sessionStorage.getItem(claveCajaSesion());
    if (anterior && JSON.parse(anterior).p_id === operacion.p_id) sessionStorage.removeItem(claveCajaSesion());
  } catch {
    return toast("No se pudo guardar la clave de la operación en este navegador.");
  }
  PAYB = 1;
  busy++;
  if (boton) boton.disabled = true;
  // La confirmación y su snapshot preceden a los próximos lotes del ERP.
  sv = sv.then(() => persistirCajaManual(operacion, clave, prefijo, reintento, boton)).catch(console.error);
  return sv;
}

async function persistirCajaManual(operacion, clave, prefijo, reintento, boton) {
  let asiento;
  let redibujar = false;
  try {
    const respuesta = await sb("/rest/v1/rpc/caja_registrar_manual", {
      method: "POST",
      body: JSON.stringify(operacion),
    });
    if (!respuesta.ok) {
      const error = await respuesta.json().catch(() => ({}));
      if (["23514", "23503", "22P02", "22008", "PT409"].includes(error.code)) {
        localStorage.removeItem(clave);
        redibujar = reintento;
        toast(error.message || "Movimiento rechazado.");
        return;
      }
      throw new Error("Caja respondió HTTP " + respuesta.status);
    }
    const fila = await respuesta.json();
    if (fila?.id !== operacion.p_id) throw new Error("Confirmación de Caja inválida");
    asiento = fila;
    localStorage.removeItem(clave);
    if (prefijoCajaPendiente() === prefijo) {
      integrarMovimientoCaja(asiento);
      cajaOriginalId = "";
      AS.cs = asiento.sede_id;
      redibujar = true;
      toast(operacion.p_original ? "Reversión registrada" : "Movimiento registrado");
    }
  } catch (error) {
    console.error(error);
    redibujar = true;
    toast("Operación por confirmar. Reintenta con la misma clave.");
  } finally {
    busy--;
    PAYB = 0;
    if (boton) boton.disabled = false;
    if (U && prefijoCajaPendiente() === prefijo && V === "caja" && redibujar) R();
  }
  if (U && prefijoCajaPendiente() === prefijo && V === "caja" && asiento?.tipo === "I" && !operacion.p_original) {
    try {
      recibo({ c: CAJA.leerFila(asiento), fechaCaja: asiento.fecha });
    } catch (error) {
      console.error(error);
    }
  }
}
let GR = "anio";
let GS = "*";
let gerPreferenciasCargadas = "";
function clavePreferenciasGerencial() {
  const backend = window.__ERP_CONFIG__?.supabaseUrl || "sin-backend";
  const usuario = typeof UID === "string" && UID ? UID : U?.id || "anonimo";
  return `cdmt:dashboard-gerencial:v1:${backend}:${usuario}`;
}
function guardarPreferenciasGerencial() {
  try { localStorage.setItem(clavePreferenciasGerencial(), JSON.stringify({ GM, GS, GR })); } catch {}
}
const MFULL = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const WARN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.01"/></svg>';

const supabaseDashboardUrl = window.__ERP_CONFIG__?.supabaseUrl || "";
if (supabaseDashboardUrl === "https://yiredilknlwbzwvwlqyx.supabase.co" || supabaseDashboardUrl === "http://127.0.0.1:54321") {
  Object.defineProperty(window, "__ERP_QA_GERENCIAL__", {
    configurable: true,
    value: Object.freeze({
      probarPlanillaFuturaQA() {
        if (typeof U === "undefined" || U?.rol !== "ADM") {
          throw new Error("La prueba gerencial requiere una sesión administradora QA.");
        }
        const p = S.personal.find((x) => Number(x.activo) === 1 && Number(x.precio) > 0);
        const h = S.hor.find((x) => x.sede && hrs(x) > 0);
        const s = h && S.sedes.find((x) => x.id === h.sede);
        if (!p || !h || !s) throw new Error("No hay personal, horario y sede válidos para la prueba QA.");
        const hoy = today();
        const [y, m, d] = hoy.split("-").map(Number);
        const fecha = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
        const mes = fecha.slice(0, 7);
        const original = S.asis;
        const antes = gerRow(s, mes).pl;
        try {
          S.asis = [...original, { t: "P", ref: p.id, ok: true, f: fecha, h: h.id }];
          const despues = gerRow(s, mes).pl;
          return { hoy, fecha, diferencia: despues - antes };
        } finally {
          S.asis = original;
        }
      },
      estadoPlanillasQA(mes) {
        if (U?.rol !== "ADM") throw new Error("Requiere ADM.");
        const datos = PLANILLA_UTILIDAD[mes];
        return { revision: PLANILLA_UTILIDAD_REVISION.get(mes) || 0, pendiente: PLANILLA_UTILIDAD_PENDIENTE.has(mes), error: PLANILLA_UTILIDAD_ERROR.has(mes), devengo: datos?.devengo, sedes: datos ? [...datos.devengoSedes] : [] };
      },
      async esperarPlanillasQA() {
        const limite = Date.now() + 15000;
        while (PLANILLA_UTILIDAD_PENDIENTE.size && Date.now() < limite) {
          await new Promise((resolver) => setTimeout(resolver, 25));
        }
        if (PLANILLA_UTILIDAD_PENDIENTE.size) throw new Error("El Dashboard no terminó de consultar las planillas.");
      },
    }),
  });
}

function gerRow(s, ym) {
  const sumaCentimos = (valores) => valores.reduce((t, n) => t + Math.round((Number(n) || 0) * 100), 0) / 100;
  const mc = cajaParaUtilidad().filter((x) => x.sede === s.id && x.f?.startsWith(ym)),
    ing = sumaCentimos(mc.filter((x) => x.t === "I").map((x) => x.m)),
    // Alquiler y planilla se calculan por separado abajo; no deben repetirse en "otros egresos".
    eg = mc
      .filter((x) => x.t === "E" && !gastoCalculadoCaja(x.c))
      .reduce((t, x) => t + Math.round((Number(x.m) || 0) * 100), 0) / 100,
    kc = sumaCentimos(S.kits.filter((k) => k.est !== "Anulada" && k.sede === s.id && k.f.startsWith(ym)).map((k) => k.c)),
    datosPlanilla = U?.rol === "ADM" ? PLANILLA_UTILIDAD[ym] : null,
    plEstimado = U?.rol === "ADM" ? S.asis
      .filter((x) => x.t === "P" && x.ok && x.f.startsWith(ym) && x.f <= today()
        && !datosPlanilla?.asistenciasFormalizadas.has(x._id))
      .reduce((t, x) => {
        const h = S.hor.find((h) => h.id === x.h);
        const p = S.personal.find((p) => p.id === x.ref);
        return t + (h && p && h.sede === s.id ? Math.round(hrs(h) * p.precio * 100) : 0);
      }, 0) / 100 : 0,
    pl = datosPlanilla
      ? (datosPlanilla.devengoSedes.get(s.id) || 0) + plEstimado
      : plEstimado;
  const al = Math.round(costoSedeEnMes(s, ym) * 100) / 100;
  const egCentimos = Math.round(eg * 100), plCentimos = Math.round(pl * 100), alCentimos = Math.round(al * 100);
  return { s, ing, eg: egCentimos / 100, kc, pl: plCentimos / 100, al, u: (Math.round(ing * 100) - egCentimos - Math.round(kc * 100) - plCentimos - alCentimos) / 100 };
}
const gerIni = () =>
  ([
    ...S.caja.map((x) => x.f),
    ...S.alu.map((a) => a.fecha),
    ...S.asis.map((x) => x.f),
    ...S.kits.map((k) => k.f),
  ].filter(Boolean).sort()[0] || today()).slice(0, 7);
const gerU = (s, ym, ini) => (ym < ini ? 0 : gerRow(s, ym).u);
const gerNet = (ym, ini, sedeId = GS) => sedeId === "*"
  ? S.sedes.reduce((t, s) => t + Math.round(gerU(s, ym, ini) * 100), 0) / 100
  : gerU(S.sedes.find((s) => s.id === sedeId) || { id: "" }, ym, ini);
const lastMonths = (ym, n) => {
  let [y, m] = ym.split("-").map(Number);
  const r = [];
  for (let i = 0; i < n; i++) {
    r.unshift(`${y}-${String(m).padStart(2, "0")}`);
    if (--m < 1) {
      m = 12;
      y--;
    }
  }
  return r;
};
const mesesRango = () =>
  GR === "anio"
    ? Array.from({ length: 12 }, (_, i) => `${GM.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`)
    : lastMonths(today().slice(0, 7), 12);
const mLbl = (ym) => MS[+ym.slice(5, 7) - 1];
function spark(vs) {
  const W = 84,
    H = 24,
    mn = Math.min(...vs),
    mx = Math.max(...vs),
    rg = mx - mn || 1,
    pts = vs
      .map((x, i) => `${((i / (vs.length - 1)) * W).toFixed(1)},${(H - 2 - ((x - mn) / rg) * (H - 4)).toFixed(1)}`)
      .join(" ");
  return `<svg class=spk width=${W} height=${H} viewBox="0 0 ${W} ${H}" role=img aria-label="Tendencia de rendimiento, últimos 6 meses"><title>Tendencia de rendimiento por sede (6 meses)</title><polyline points="${pts}" fill=none stroke="${vs[vs.length - 1] < 0 ? "var(--rd)" : "var(--ac)"}" stroke-width=2 stroke-linejoin=round stroke-linecap=round /></svg>`;
}
function svgBars(ms, vals, hoyYm) {
  const W = 600,
    H = 220,
    P = 30,
    mn = Math.min(0, ...vals),
    mx = Math.max(0, ...vals),
    rg = mx - mn || 1,
    y = (x) => P + ((mx - x) / rg) * (H - 2 * P - 14),
    z = y(0),
    bw = (W - 2 * P) / ms.length;
  return `<svg viewBox="0 0 ${W} ${H}" class=gch role=img aria-label="Utilidad neta por mes"><line x1=${P} x2=${W - P} y1=${z} y2=${z} stroke=currentColor opacity=.3 />${ms
    .map((m, i) => {
      const x = vals[i],
        h = Math.max(2, Math.abs(y(x) - z)),
        fut = m > hoyYm,
        px = P + i * bw;
      return `<g class=gb data-f=gerMes data-i=${m}><title>${MFULL[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}: ${money(x)}${fut ? " (proyectado)" : ""}</title><rect x=${px} y=0 width=${bw} height=${H} fill=transparent /><rect class=bv x=${(px + bw * 0.16).toFixed(1)} y=${(x >= 0 ? z - h : z).toFixed(1)} width=${(bw * 0.68).toFixed(1)} height=${h.toFixed(1)} rx=3 fill="${x < 0 ? "var(--rd)" : "var(--ac)"}" opacity=${m === GM ? 1 : fut ? 0.3 : 0.62} /><text x=${(px + bw / 2).toFixed(1)} y=${H - 6} text-anchor=middle font-size=11 fill=currentColor opacity=${m === GM ? 1 : 0.7}>${mLbl(m)}</text></g>`;
    })
    .join("")}</svg>`;
}
function svgLine(ms, vals) {
  const W = 600,
    H = 220,
    P = 30,
    mx = Math.max(4, ...vals),
    x = (i) => P + (i * (W - 2 * P)) / Math.max(1, ms.length - 1),
    y = (n) => H - P - (n / mx) * (H - 2 * P - 6),
    d = vals.map((n, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class=gch role=img aria-label="Matrículas registradas por mes"><line x1=${P} x2=${W - P} y1=${y(0)} y2=${y(0)} stroke=currentColor opacity=.3 /><text x=4 y=${y(mx) + 4} font-size=11 fill=currentColor opacity=.7>${mx}</text><text x=4 y=${y(0) + 4} font-size=11 fill=currentColor opacity=.7>0</text><path d="${d}" fill=none stroke="var(--ac)" stroke-width=2.5 stroke-linejoin=round />${ms
    .map(
      (m, i) =>
        `<g class=gb data-f=gerMes data-i=${m}><title>${MFULL[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}: ${vals[i]} matrículas</title><rect x=${(x(i) - 14).toFixed(1)} y=0 width=28 height=${H} fill=transparent /><circle cx=${x(i).toFixed(1)} cy=${y(vals[i]).toFixed(1)} r=${m === GM ? 6 : 3.5} fill="var(--ac)" /><text x=${x(i).toFixed(1)} y=${H - 6} text-anchor=middle font-size=11 fill=currentColor opacity=${m === GM ? 1 : 0.7}>${mLbl(m)}</text></g>`,
    )
    .join("")}</svg>`;
}
VW.ger = () => {
  const clavePreferencias = clavePreferenciasGerencial();
  if (gerPreferenciasCargadas !== clavePreferencias) {
    gerPreferenciasCargadas = clavePreferencias;
    // Los valores en memoria pertenecen a la sesión anterior. Una cuenta sin
    // preferencias debe iniciar con los valores predeterminados, no heredarlos.
    GM = today().slice(0, 7);
    GS = "*";
    GR = "anio";
    try {
      const preferencias = JSON.parse(localStorage.getItem(clavePreferencias) || "null");
      if (preferencias && /^\d{4}-(0[1-9]|1[0-2])$/.test(preferencias.GM)) GM = preferencias.GM;
      if (typeof preferencias?.GS === "string") GS = preferencias.GS;
      if (["anio", "12m"].includes(preferencias?.GR)) GR = preferencias.GR;
    } catch {}
  }
  const mesesVista = [...new Set([GM, ...mesesRango(), ...lastMonths(GM, 6)])];
  if (U?.rol === "ADM") {
    cargarPlanillasUtilidad(mesesVista);
    const pendientes = mesesVista.filter((m) => PLANILLA_UTILIDAD_PENDIENTE.has(m));
    const fallidos = mesesVista.filter((m) => PLANILLA_UTILIDAD_ERROR.has(m));
    if (pendientes.length || fallidos.length) {
      const detalle = fallidos.length
        ? `No se pudo consultar el devengo de ${fallidos.join(", ")}. Las cifras definitivas y exportaciones están bloqueadas.`
        : "Consultando devengos de planilla; las cifras y exportaciones estarán disponibles al completar la consulta.";
      return `<div class=card role=status aria-live=polite><h3>Balance de utilidad por sede</h3><p class=${fallidos.length ? "bad" : "mu"}>${esc(detalle)}</p>${fallidos.length ? '<button class=g data-f=gerReintentar>Reintentar consulta financiera</button>' : ""}</div>`;
    }
  }
  const mm = GM.slice(5, 7),
    yy = GM.slice(0, 4),
    hoyYm = today().slice(0, 7),
    parcial = GM === hoyYm,
    ini = gerIni(),
    yrs = [
      ...new Set([
        +hoyYm.slice(0, 4),
        +yy,
        ...S.alu.map((a) => +(a.fecha || "").slice(0, 4)).filter(Boolean),
        ...S.caja.map((x) => +(x.f || "").slice(0, 4)).filter(Boolean),
        ...S.asis.map((x) => +(x.f || "").slice(0, 4)).filter(Boolean),
        ...S.kits.map((k) => +(k.f || "").slice(0, 4)).filter(Boolean),
      ]),
    ].sort(),
    sedesFiltradas = GS === "*" ? S.sedes : S.sedes.filter((s) => s.id === GS),
    rows = sedesFiltradas.map((s) => ({ ...gerRow(s, GM), tr: lastMonths(GM, 6).map((m) => gerU(s, m, ini)) })),
    mx = Math.max(1, ...rows.map((r) => Math.abs(r.u))),
    tot = rows.reduce((t, r) => t + Math.round(r.u * 100), 0) / 100,
    ms = mesesRango(),
    nets = ms.map((m) => gerNet(m, ini, GS)),
    mats = ms.map((m) => S.alu.filter((a) => (a.fecha || "").startsWith(m) && (GS === "*" || a.sede === GS)).length),
    gerExportUrl = urlTsv("ger"),
    gerExportName = `dashboard-gerencial-${GM}-${GS === "*" ? "global" : GS}.tsv`,
    aviso = `Datos de ${MFULL[+mm - 1].toLowerCase()} parciales: fin de mes en progreso`;
  return `<div class=card><div class="row u-m-0">${fl("Mes a analizar", `<select data-ch=setGMm>${o(MFULL.map((n, i) => [String(i + 1).padStart(2, "0"), n]), mm)}</select>`)}${fl("Año", `<select data-ch=setGMy>${o(yrs.map((n) => [String(n), String(n)]), yy)}</select>`)}${fl("Sede", `<select data-ch=setGers>${o([["*", "Todas las sedes"], ...S.sedes.map((s) => [s.id, s.nombre])], GS)}</select>`)}<p class=mu>Utilidad neta = Ingresos − Alquileres − Planilla − Costo de kits − Otros egresos</p></div></div><div class=card><h3>Balance de utilidad por sede</h3>${tbl(
    ["Sede", "Ingresos", "Alquiler", "Planilla", "Costo kits", "Otros egresos", "Utilidad neta", "Rendimiento"],
    rows.map(
      (r, ri) =>
        `<tr><td>${esc(r.s.nombre)}</td><td>${money(r.ing)}</td><td>${money(r.al)}</td><td>${money(r.pl)}</td><td>${money(r.kc)}</td><td>${money(r.eg)}</td><td><b class="${r.u < 0 ? "u-neg" : "u-pos"}">${money(r.u)}</b>${parcial ? `<span class=warn title="${aviso}" aria-label="${aviso}">${WARN}</span>` : ""}</td><td><div class=rend><div class="bar ${r.u < 0 ? "n" : ""}${NAVF ? " ga" : ""}" data-dw="${(Math.abs(r.u) / mx) * 100}" data-dx=${ri}></div>${spark(r.tr)}</div></td></tr>`,
    ),
  )}<p><b>Utilidad neta total del mes: ${money(tot)}</b></p><div class=row><button class=g data-f=cp data-i=ger>Copiar para Excel</button><a class=g data-export=gerencial href="${esc(gerExportUrl)}" download="${esc(gerExportName)}">Descargar TSV</a></div>${parcial ? `<p class=mu>${aviso}.</p>` : ""}</div><div class=gcharts><div class=card><div class="row ghd"><h3>Utilidad neta por mes <span class=mu>(clic en barra para ver mes)</span></h3><button class="g s" data-f=gerRango>Filtrar</button></div><p class=mu>Filtro de fecha: ${GR === "anio" ? "Año " + yy : "Últimos 12 meses"}</p>${svgBars(ms, nets, hoyYm)}</div><div class=card><h3>Matrículas registradas por mes</h3><p class=mu>Filtro de fecha: ${GR === "anio" ? "Año " + yy : "Últimos 12 meses"}</p>${svgLine(ms, mats)}</div></div>`;
};
