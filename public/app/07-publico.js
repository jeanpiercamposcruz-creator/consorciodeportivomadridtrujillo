/* [ERP 07/18] 07-publico.js — Páginas públicas: carnet digital y pre-registro (sección 9). Código sin cambios respecto a script.js (líneas 1538-1675). */
/* ==================================================================
   9. PÁGINAS PÚBLICAS (carnet digital y formulario de pre-registro)
   ================================================================== */
async function pubCarnet(t) {
  DOM.app.innerHTML = `<main class=login><section class="card u-text-center"><img src="${LOGO}" class=lg alt="CDMT"><p class=mu>Cargando carnet...</p></section></main>`;
  let a = null;
  try {
    const r = await sb("/rest/v1/rpc/carnet_publico", {
      method: "POST",
      body: JSON.stringify({ t }),
    });
    a = (await r.json())[0];
  } catch (e) {}
  DOM.app.innerHTML = `<main class=login><section class="card u-text-center"><img src="${LOGO}" class=lg alt="CDMT">${a ? `${IMG_OK.test(a.foto || "") ? `<img src="${esc(a.foto)}" width=110 height=110 class="carnet-photo">` : ""}<h3 class="u-m-10-0-2">${esc(a.nombres + " " + a.apellidos)}</h3><p class="u-m-0">Código <b>${esc(a.codigo)}</b></p><p class="mu u-m-4-0">${esc(a.deporte || "")} · CAT-${esc(a.categoria || "")} · ${esc(a.sede || "")}</p><span class="b ${a.estado === "Activo" ? "ok" : "no"}">${esc(a.estado || "")}</span><p class="mu u-mt-12">Carnet digital oficial del Consorcio Deportivo Madrid Trujillo</p>` : "<p>Carnet no encontrado.</p>"}</section></main>`;
}
let PRE_OFERTAS = [];
let PRE_ENVIANDO = false;
function filtrarOfertaPre() {
  const year = Number(v("pp_f").slice(0, 4));
  const options = PRE_OFERTAS.filter((h) => h.categoria === year && h.deporte_id === v("pp_dp") && h.sede_id === v("pp_sd"));
  const select = $("#pp_h");
  select.innerHTML = o(options.map((h) => [h.horario_id, `CAT-${h.categoria} · ${["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"][Number(h.dia)]} ${h.inicio}–${h.fin}`]), "", "Elige un horario disponible");
  select.disabled = !options.length;
}
let PREPASO = 1;
function prePaso(n) {
  PREPASO = n;
  document.querySelectorAll(".pre-p").forEach((p) => { p.hidden = +p.dataset.p !== n; });
  document.querySelectorAll(".pre-st").forEach((p) => { p.classList.toggle("now", +p.dataset.p === n); p.classList.toggle("ok", +p.dataset.p < n); });
  $("#pp_ant").hidden = n === 1; $("#pp_sig").hidden = n === 3; $("#pp_b").hidden = n !== 3;
  if (n === 3) preResumen();
}
function preErrAlumno() {
  const { d, e } = validarAlumno({
    nom: v("pp_n"), ape: v("pp_a"), dni: v("pp_d"), ac: v("pp_c"), am: v("pp_e"),
    an: v("pp_ap"), seg: v("pp_sg"), nac: v("pp_f"), sex: v("pp_s"), mod: "Formativo", con: "Ninguna", est: "Activo", cm: 0, cmen: 0, pag: 0,
  });
  if (!RX.dni.test(d.dni)) e.push("El DNI debe tener 8 dígitos");
  if (!/^[0-9]{9}$/.test(d.ac)) e.push("El celular debe tener 9 dígitos");
  if (!d.an) e.push("Escribe el nombre del apoderado");
  if (!catOk(Number(d.nac.slice(0, 4)))) e.push(`Solo se aceptan nacidos entre ${anioLimaActual() - 17} y ${anioLimaActual() - 5}`);
  return { d, e };
}
function preOferta(d) {
  return PRE_OFERTAS.find((h) => h.horario_id === v("pp_h") && h.sede_id === v("pp_sd") && h.deporte_id === v("pp_dp") && h.categoria === Number(d.nac.slice(0, 4)));
}
function preSig() {
  const { d, e } = preErrAlumno();
  if (PREPASO === 1) return e.length ? toast(e[0]) : prePaso(2);
  if (e.length) return toast(e[0]);
  if (!preOferta(d)) return toast("Elige un horario disponible para la sede, deporte y categoría");
  prePaso(3);
}
function preResumen() {
  const t = (id) => $("#" + id).selectedOptions[0]?.textContent || "";
  const n = ["pp_fo", "pp_dn", "pp_sf", "pp_fm"].filter((id) => $("#" + id).files[0]).length;
  $("#pp_res").innerHTML = [["Modalidad", t("pp_m")], ["Alumno", v("pp_n") + " " + v("pp_a")], ["DNI", v("pp_d")], ["Nacimiento", v("pp_f")], ["Apoderado", v("pp_ap")], ["Celular", v("pp_c")], ["Deporte", t("pp_dp")], ["Sede", t("pp_sd")], ["Horario", t("pp_h")], ["Documentos", n ? n + " adjunto" + (n > 1 ? "s" : "") : "Ninguno"]]
    .map(([k, x]) => `<div><b>${esc(k)}</b><span>${esc(x)}</span></div>`).join("");
}
async function pubPre() {
  document.title = "Pre-registro | CDMT";
  PRE_OFERTAS = [];
  PREPASO = 1;
  DOM.app.innerHTML = `<main class="login login--wide pre"><section class=card><img src="${LOGO}" class=lg alt="CDMT"><h3>Pre-registro de alumno</h3><div class=pre-steps>${[[1, "Alumno y apoderado"], [2, "Sede y horario"], [3, "Resumen y envío"]].map(([n, t]) => `<div class="pre-st${n === 1 ? " now" : ""}" data-p=${n}><b>${n}</b><span>${t}</span></div>`).join("")}</div>
<div class="pre-p fg pre-g5" data-p=1>${fl("Nombres *", "<input id=pp_n maxlength=60 required>")}${fl("Apellidos *", "<input id=pp_a maxlength=60 required>")}${fl("DNI del alumno *", "<input id=pp_d maxlength=8 inputmode=numeric data-in=digits required>")}${fl("Sexo *", "<select id=pp_s>" + o([["M", "Masculino"], ["F", "Femenino"]]) + "</select>")}${fl("Fecha de nacimiento *", "<input id=pp_f type=date required>")}${fl("Apoderado *", "<input id=pp_ap maxlength=80 required>")}${fl("Celular *", "<input id=pp_c maxlength=9 inputmode=numeric data-in=digits required>")}${fl("Correo", "<input id=pp_e maxlength=120 type=email>")}${fl("Seguro médico", "<input id=pp_sg maxlength=60>")}<p class="mu pre-doc">Documentos opcionales · JPG, PNG o PDF · máx. 5 MB</p>${fl("Foto del alumno", '<input type=file id=pp_fo accept="image/jpeg,image/png">')}${fl("DNI (ambos lados)", '<input type=file id=pp_dn accept="image/jpeg,image/png,application/pdf">')}${fl("Seguro médico", '<input type=file id=pp_sf accept="image/jpeg,image/png,application/pdf">')}${fl("Ficha de notaría", '<input type=file id=pp_fm accept="image/jpeg,image/png,application/pdf">')}</div>
<div class="pre-p fg pre-g2" data-p=2 hidden>${fl("Modalidad *", "<select id=pp_m>" + o([["Presencial", "Presencial (en la sede)"], ["Virtual", "Virtual (desde casa)"]]) + "</select>")}${fl("Deporte *", "<select id=pp_dp disabled></select>")}${fl("Sede *", "<select id=pp_sd disabled></select>")}${fl("Horario / categoría *", "<select id=pp_h disabled></select>")}</div>
<div class="pre-p" data-p=3 hidden><div id=pp_res class=pre-res></div></div>
<input id=pp_w class="u-hidden" tabindex=-1 autocomplete=off><div class="row pre-btn"><button id=pp_ant class=g data-f=preAnt hidden>Anterior</button><button id=pp_sig data-f=preSig>Siguiente</button><button id=pp_b data-f=enviarPre disabled hidden>Enviar pre-registro</button></div></section></main>`;
  for (const id of ["pp_f", "pp_dp", "pp_sd"]) $("#" + id).addEventListener("change", filtrarOfertaPre);
  try {
    const response = await sb("/rest/v1/rpc/preregistro_catalogo", { method: "POST", body: "{}", timeout: 8000 });
    if (!response.ok) throw Error("Catálogo no disponible");
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error("Catálogo inválido");
    PRE_OFERTAS = rows;
    for (const [id, key, name] of [["pp_dp", "deporte_id", "deporte"], ["pp_sd", "sede_id", "sede"]]) {
      const values = [...new Map(rows.map((h) => [h[key], h[name]])).entries()];
      $("#" + id).innerHTML = o(values, "", "Elige");
      $("#" + id).disabled = !values.length;
    }
    $("#pp_b").disabled = !rows.length;
    filtrarOfertaPre();
    if (!rows.length) toast("No hay horarios disponibles para el pre-registro.");
  } catch {
    toast("No se pudo cargar la oferta. Intenta recargar.");
  }
}
async function enviarPre() {
  const b = $("#pp_b");
  if (!b || b.disabled || PRE_ENVIANDO || v("pp_w")) return;
  const { d, e } = preErrAlumno();
  const offer = preOferta(d);
  if (!offer) e.push("Elige un horario disponible para la sede, deporte y categoría");
  if (!["Presencial", "Virtual"].includes(v("pp_m"))) e.push("Elige Presencial o Virtual");
  if (e.length) return toast(e[0]);
  const data = new FormData();
  for (const [k, value] of Object.entries({ modalidad: v("pp_m"), nombres: d.nom, apellidos: d.ape, dni: d.dni, sexo: d.sex, fecha_nacimiento: d.nac, deporte_id: offer.deporte_id, sede_id: offer.sede_id, horario_id: offer.horario_id, apoderado: d.an, celular_apoderado: d.ac, correo_apoderado: d.am, seguro: d.seg })) data.append(k, value);
  for (const [id, name] of [["pp_fo", "foto"], ["pp_dn", "dni_documento"], ["pp_sf", "seguro_documento"], ["pp_fm", "ficha_documento"]]) {
    const file = $("#" + id).files[0];
    if (!file) continue;
    if (!file.size || file.size > 5e6) return toast("Cada archivo debe pesar entre 1 byte y 5 MB");
    if (!(name === "foto" ? /^image\/(jpeg|png)$/.test(file.type) : DOC_OK[file.type])) return toast("Solo JPG, PNG o PDF");
    if (name === "foto") {
      try {
        PRE_ENVIANDO = true;
        const converted = await fotoData(file);
        const bytes = Uint8Array.from(atob(converted.split(",")[1]), (c) => c.charCodeAt(0));
        data.append(name, new Blob([bytes], { type: "image/jpeg" }), "foto.jpg");
      } catch { return toast("La foto no contiene una imagen válida"); } finally { PRE_ENVIANDO = false; }
    } else data.append(name, file);
  }
  b.disabled = true;
  b.textContent = "Enviando...";
  try {
    // Clave pública explícita: no enviar la sesión ADM de otra pestaña. No
    // reintentar automáticamente un POST cuya confirmación pueda perderse.
    const response = await fetch(SB + "/functions/v1/preregistro-submit", {
      method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + KEY }, body: data,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Error(result.error || "No se pudo enviar. Revisa tus datos e intenta de nuevo.");
    }
    DOM.app.innerHTML = `<main class=login><section class="card u-text-center"><img src="${LOGO}" class=lg alt="CDMT"><h3>Pre-registro enviado</h3><p>Gracias. Presenta tu DNI en la sede para confirmar la matrícula.</p></section></main>`;
  } catch (error) {
    b.disabled = false;
    b.textContent = "Enviar pre-registro";
    toast(error.message || "No se pudo confirmar el envío. Consulta en la sede antes de reenviar.");
  }
}
