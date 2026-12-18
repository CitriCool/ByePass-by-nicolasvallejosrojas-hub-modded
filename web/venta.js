/* ============================================================
   venta.js — «Venta y trade», la cuarta parte de Mi colección: una carpeta con las cartas que la persona vende o cambia,
   cada una con su estado (NM, LP, MP, HP, DMG), cantidad y si es para venta, para trade o para las dos.
   ------------------------------------------------------------
   Vive en colecciones/<uid>/venta (privada, como el resto de la colección):
     venta/n            nombre de la carpeta
     venta/cfg          { f: fuente del precio ("tcgmatch" | "tcgplayer"), pt, pc, pn: título, contacto y nota del PDF }
     venta/precios/<id> lo último que trajo «Generar precios» de cada carta (id de TCGdex con «.» → «_»):
                        { tm: precios de TCGmatch por idioma, tmId, tp: dólares de TCGplayer por impresión, t }
     venta/dolar        { valor, fecha } el dólar que se usó para TCGplayer
     venta/cartas/<k>   { id, n, s, num, img, a, l, e, c, p, de, t }
                        e = estado, c = cantidad, p = "v" | "t" | "vt" (venta, trade o las dos), pm = precio propio,
                        tm = la carta de TCGmatch (su número de catálogo; lo pega la persona una vez),
                        de = la carta de la colección de donde salió (si salió de ahí), t = cuándo se agregó.
   Las cartas se sacan de la colección (sin quitarlas de ella) o se agregan nuevas buscándolas en TCGdex.
   La monta coleccion.js la primera vez que se abre la pestaña: montarVenta(opciones) → { pintar() }.
   ============================================================ */
import { acabado, setDe, rutaFoto, esPocket, IDIOMAS, SIGLA, sets, pocket } from "./coleccion.js?v=cc43896d6eb0";
import { idTcgmatch, precioFila, sinPrecioPorIdioma } from "./precios.js?v=cc43896d6eb0";

const API = "https://api.tcgdex.net/v2/en/";
export const ESTADOS = {
  NM: "Near Mint: como nueva",
  LP: "Lightly Played: detalles mínimos",
  MP: "Moderately Played: desgaste visible",
  HP: "Heavily Played: muy jugada",
  DMG: "Damaged: dañada"
};
/* idiomas con la misma numeración que la edición en inglés: TCGdex guarda su imagen en assets.tcgdex.net/<carpeta>/… */
const FOTO_IDIOMA = { es: "es", fr: "fr", de: "de", it: "it", pt: "pt" };
export const PARA = { vt: "Venta o trade", v: "Solo venta", t: "Solo trade" };
const MAX = 999;

/* La fila de la carpeta de venta que ya tiene esta carta igual (mismo id, acabado, idioma y estado): se suman copias. */
export const mismaVenta = (cartas, id, a, l, e) => Object.keys(cartas || {}).find(k => { const c = cartas[k];
  return c.id === id && (c.a || "") === (a || "") && (c.l || "") === (l || "") && (c.e || "NM") === (e || "NM"); });
/* Cuántas copias de una carta de la colección ya están en la carpeta de venta. */
export const enVenta = (cartas, de) => Object.values(cartas || {}).reduce((s, c) => s + (c.de === de ? c.c : 0), 0);
/* Las filas en orden: primero lo que se agregó antes. */
export const ordenadas = cartas => Object.entries(cartas || {}).sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
/* Firebase no acepta «.» en las claves: «sv08.5-060» → «sv08_5-060». */
export const claveP = id => String(id).replace(/\./g, "_");
export const FUENTES = { tcgmatch: "TCGmatch", tcgplayer: "TCGplayer" };
const pesos = n => "$" + Math.round(n).toLocaleString("es-CL");
/* El precio que se muestra de una fila: el propio si lo puso, o el calculado con la fuente elegida. */
export function precioDe(v, c){
  if (c.pm > 0) return { clp: c.pm, propio: true };
  const pr = v.precios?.[claveP(c.id)], f = v.cfg?.f || "tcgmatch";
  const x = precioFila({ fuente: f, tcgmatch: pr?.tm, tcgplayer: pr?.tp, dolar: v.dolar?.valor, idioma: c.l, acabado: c.a });
  return x ? { ...x, fuente: f } : null;
}

export function montarVenta({ raiz, datos, guardar, nuevaClave, avisar, img, e, carpetas, nombreCarpeta, ICO }){
  const $ = id => raiz.querySelector("#" + id);
  const V = () => datos().venta || {};
  const cartas = () => V().cartas || {};

  raiz.innerHTML = `
  <div class="card vt">
    <div class="tit"><div class="vt-nom"><label for="vtNom" class="solo-lector">Nombre de la carpeta</label><input id="vtNom" maxlength="60" autocomplete="off" placeholder="Venta y trade"><span id="vtN"></span></div>
      <span class="acc-c"><button class="btn chico" type="button" id="vtPdfB">Exportar PDF</button><button class="btn chico" type="button" id="vtDesdeB">${ICO.mas}Desde mi colección</button><button class="btn primario chico" type="button" id="vtNuevaB">${ICO.mas}Carta nueva</button></span></div>
    <p class="co-baj">Las cartas que vendes o cambias, con su estado. Sacarlas de tu colección no las quita de tus carpetas.</p>
    <div class="vt-precios" id="vtPre">
      <div class="seg" id="vtF" role="group" aria-label="Precio de">${Object.entries(FUENTES).map(([k, t]) => `<button type="button" data-f="${k}">${t}</button>`).join("")}</div>
      <button class="btn primario chico" type="button" id="vtGen">Generar precios</button>
      <span class="vt-est" id="vtEst" aria-live="polite"></span>
      <p class="vt-aviso" id="vtAviso" hidden><b>Precios de referencia para cartas NM.</b> TCGmatch y TCGplayer dan un solo valor de mercado por carta, sin separar por estado. Para LP, MP, HP o DMG no hay precio propio: escribe el tuyo en «Tu precio».</p>
    </div>
    <div class="vt-filtro chips" id="vtFil"><button type="button" data-f="" aria-pressed="true">Todas</button>${Object.entries(PARA).map(([k, t]) => `<button type="button" data-f="${k}" aria-pressed="false">${t}</button>`).join("")}</div>
    <div class="vt-lista" id="vtLista"></div>
  </div>

  <dialog class="co-dlg vt-dlg" id="vtDesde" aria-labelledby="vtDT">
    <button class="cerrar" type="button" data-cerrar aria-label="Cerrar">${ICO.cerrar}</button>
    <div class="vt-cuerpo">
      <h2 id="vtDT">Agregar desde tu colección</h2>
      <p class="co-baj">Toca una carta para sumarla a la carpeta de venta. Después le eliges el estado y si es para venta o trade.</p>
      <div class="vt-ctl"><select id="vtDC" aria-label="Carpeta"></select><input id="vtDQ" type="search" placeholder="Filtrar por nombre…" aria-label="Filtrar por nombre" autocomplete="off"></div>
      <div class="x-grid" id="vtDG" aria-live="polite"></div>
    </div>
  </dialog>

  <dialog class="co-dlg chico vt-pdf" id="vtPdf" aria-labelledby="vtPT">
    <button class="cerrar" type="button" data-cerrar aria-label="Cerrar">${ICO.cerrar}</button>
    <div class="dlg-der">
      <h4 id="vtPT">Exportar PDF</h4><p class="co-baj">Para publicar en los grupos de compra y venta: la foto de cada carta, su estado y su precio.</p>
      <label>Título<input id="vtPTit" maxlength="60" autocomplete="off"></label>
      <label>Contacto<input id="vtPCon" maxlength="80" autocomplete="off" placeholder="Ej: WhatsApp +56 9 1234 5678 · Santiago"></label>
      <label>Nota al pie<input id="vtPNota" maxlength="120" autocomplete="off" placeholder="Ej: Precios conversables. Entregas en metro."></label>
      <label>Cartas<select id="vtPQue"><option value="">Todas</option><option value="v">Las que vendo</option><option value="t">Las que cambio</option></select></label>
      <label>Precios<select id="vtPFue"><option value="si">Mostrar precios</option><option value="no">Sin precios</option></select></label>
      <p class="nota" id="vtPInfo"></p>
      <button class="btn primario" type="button" id="vtPOk">Descargar PDF</button>
      <button class="btn" type="button" id="vtPComp" hidden>Compartir</button>
    </div>
  </dialog>

  <dialog class="co-dlg" id="vtNueva" aria-labelledby="vtNT">
    <button class="cerrar" type="button" data-cerrar aria-label="Cerrar">${ICO.cerrar}</button>
    <div class="dlg">
      <div class="dlg-izq">
        <h2 id="vtNT">Agregar carta nueva</h2><p class="co-baj">Una carta que no está en tus carpetas. Búscala por nombre, como sale en la carta (en inglés).</p>
        <form class="buscar" id="vtNF" role="search"><input id="vtNQ" type="search" placeholder="Ej: Umbreon ex, Pikachu…" aria-label="Nombre de la carta" autocomplete="off"><button class="btn primario" type="submit">${ICO.lupa}Buscar</button></form>
        <div class="resultados" id="vtNRes" aria-live="polite"></div>
      </div>
      <div class="dlg-der" id="vtNDet"><div class="vacio">Elige una carta de la lista.</div></div>
    </div>
  </dialog>`;

  let filtro = "";
  const opciones = (obj, v, corto) => Object.entries(obj).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""} title="${e(t)}">${e(corto ? k : t)}</option>`).join("");
  const opIdioma = l => `<option value="">Sin indicar</option>` + Object.entries(IDIOMAS).map(([v, t]) => `<option value="${v}" ${l === v ? "selected" : ""}>${t}</option>`).join("");

  /* El precio de una fila, con de dónde sale; y el vínculo con TCGmatch, que lo pega la persona una vez por carta. */
  function filaPrecio(v, k, c){
    const x = precioDe(v, c), f = v.cfg?.f || "tcgmatch", pr = v.precios?.[claveP(c.id)];
    const busca = "https://tcgmatch.cl/cartas/busqueda/q=" + encodeURIComponent(c.n);
    const tmId = c.tm || pr?.tmId;
    const vinc = tmId ? `<a href="https://tcgmatch.cl/producto/catalogo/${+tmId}" target="_blank" rel="noopener">Ver en TCGmatch</a> · <button type="button" class="vt-link" data-vinc="${k}">¿Otra versión?</button>`
      : pr ? `<button type="button" class="vt-link" data-vinc="${k}">Elegirla a mano</button>` : "";
    const abierto = vinculando === k ? `<div class="vt-vinc"><a class="btn chico" href="${e(busca)}" target="_blank" rel="noopener">${ICO.lupa}Buscar «${e(c.n)}» en TCGmatch</a>
        <input type="url" data-tm="${k}" placeholder="Pega el enlace de la carta" aria-label="Enlace de ${e(c.n)} en TCGmatch" value="${c.tm ? "https://tcgmatch.cl/producto/catalogo/" + (+c.tm) : ""}">
        <button class="btn primario chico" type="button" data-tmok="${k}">Guardar</button><button class="btn chico" type="button" data-tmno>Cancelar</button>
        <small>Solo si la búsqueda automática no la encontró o eligió otra versión: abre la carta correcta en TCGmatch y copia la dirección de la página.</small></div>` : "";
    const txt = x ? `<b>${pesos(x.clp * c.c)}</b>${c.c > 1 ? ` <span>${pesos(x.clp)} c/u</span>` : ""} <span>${x.propio ? "tu precio" : `mercado ${FUENTES[x.fuente]} ${e(x.detalle)}${(c.e || "NM") !== "NM" ? ` · es el precio NM, no hay precio para ${e(c.e)}` : ""}`}</span>`
      : `<span>${!pr ? "Sin precio todavía: aprieta «Generar precios»" : sinPrecioPorIdioma(f, c.l) ? `TCGmatch no tiene precio de referencia para cartas en ${e(IDIOMAS[c.l] || "ese idioma").toLowerCase()}: escribe el tuyo en «Tu precio»` : f === "tcgmatch" && !tmId ? "No se encontró en TCGmatch" : `Sin precio en ${FUENTES[f]}`}</span>`;
    return `<div class="vt-precio">${txt}</div><div class="vt-tm">${f === "tcgmatch" || c.tm ? vinc : ""}</div>${abierto}`;
  }
  let vinculando = null;

  /* ── la lista ── */
  function pintar(){
    const v = V(), filas = ordenadas(v.cartas), n = filas.reduce((s, [, c]) => s + c.c, 0);
    const f = v.cfg?.f || "tcgmatch";
    $("vtF").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.f === f));
    $("vtPre").hidden = !filas.length;
    if (!generando){
      const ts = filas.map(([, c]) => v.precios?.[claveP(c.id)]?.t).filter(Boolean), total = filas.reduce((s, [, c]) => s + ((c.p || "vt") !== "t" ? (precioDe(v, c)?.clp || 0) * c.c : 0), 0);
      const sinV = f === "tcgmatch" ? filas.filter(([, c]) => v.precios?.[claveP(c.id)] && !c.tm && !v.precios[claveP(c.id)].tmId && !(c.pm > 0)).length : 0;
      $("vtEst").innerHTML = (ts.length ? `Precios del ${new Date(Math.min(...ts)).toLocaleDateString("es-CL")}` : "Aún sin precios")
        + (total ? ` · <b>venta total ${pesos(total)}</b>` : "")
        + (sinV ? ` · ${sinV} no ${sinV === 1 ? "se encontró" : "se encontraron"} en TCGmatch` : "");
      $("vtAviso").hidden = !ts.length;
    }
    if (document.activeElement !== $("vtNom")) $("vtNom").value = v.n || "";
    $("vtN").textContent = n ? `${n} ${n === 1 ? "carta" : "cartas"}` : "";
    $("vtFil").hidden = !filas.length;
    $("vtFil").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.f === filtro));
    const ver = filas.filter(([, c]) => !filtro || (c.p || "vt") === filtro || (c.p || "vt") === "vt");
    $("vtLista").innerHTML = ver.map(([k, c]) => `<div class="vt-fila" data-k="${k}">
        ${img(c.img, c.n, "low", c.num)}
        <div class="vt-info"><b>${e(c.n)}</b><small>${e(c.s || setDe(c.id))} · ${e(c.num || c.id.slice(c.id.lastIndexOf("-") + 1))}${c.a ? " · " + e(c.a) : ""}${c.l ? " · " + SIGLA[c.l] : ""}</small>
          ${c.de ? `<small class="vt-de">De tu colección</small>` : ""}${filaPrecio(v, k, c)}</div>
        <div class="vt-ctl2">
          <label>Estado<select data-campo="e" aria-label="Estado de ${e(c.n)}">${opciones(ESTADOS, c.e || "NM", true)}</select></label>
          <label>Para<select data-campo="p" aria-label="Para qué es ${e(c.n)}">${opciones(PARA, c.p || "vt")}</select></label>
          <label>Cantidad<input data-campo="c" type="number" min="1" max="${MAX}" value="${c.c}" aria-label="Cantidad de ${e(c.n)}"></label>
          <label>Idioma<select data-campo="l" aria-label="Idioma de ${e(c.n)}">${opIdioma(c.l)}</select></label>
          <label>Tu precio<input data-campo="pm" type="number" min="0" step="100" value="${c.pm || ""}" placeholder="${(x => x && !x.propio ? x.clp : "")(precioDe(v, c))}" aria-label="Tu precio para ${e(c.n)}, en pesos"></label>
          <button class="btn chico solo-ico" type="button" data-quitar aria-label="Quitar ${e(c.n)} de la carpeta de venta">${ICO.cerrar}</button>
        </div></div>`).join("")
      || `<div class="vacia vt-vacia"><p>${filas.length ? "No hay cartas con ese filtro." : "Tu carpeta de venta y trade está vacía. Agrega cartas de tus carpetas o cartas nuevas."}</p>
          ${filas.length ? "" : `<button class="btn chico" type="button" data-abre="desde">${ICO.mas}Desde mi colección</button> <button class="btn primario chico" type="button" data-abre="nueva">${ICO.mas}Carta nueva</button>`}</div>`;
    if ($("vtDesde").open) pintarDesde();
  }

  let tNom;
  $("vtNom").oninput = ev => { clearTimeout(tNom); const n = ev.target.value.trim().slice(0, 60); tNom = setTimeout(() => guardar({ "venta/n": n || null }), 600); };
  $("vtFil").onclick = ev => { const b = ev.target.closest("[data-f]"); if (b){ filtro = b.dataset.f; pintar(); } };
  $("vtLista").addEventListener("change", ev => {
    const f = ev.target.closest("[data-campo]"), fila = ev.target.closest(".vt-fila"); if (!f || !fila) return;
    const k = fila.dataset.k, c = cartas()[k]; if (!c) return;
    const campo = f.dataset.campo;
    let v = f.value;
    if (campo === "pm"){ const n = Math.round(+v); return guardar({ [`venta/cartas/${k}/pm`]: n > 0 ? Math.min(n, 1e8) : null }); }
    if (campo === "c"){
      const tope = c.de ? Math.max(1, (datos().cartas?.[c.de]?.c ?? MAX) - enVenta(cartas(), c.de) + c.c) : MAX;
      v = Math.min(tope, MAX, Math.max(1, Math.round(+v) || 1));
      if (v !== +f.value){ f.value = v; if (c.de) avisar("Tienes " + tope + (tope === 1 ? " copia" : " copias"), "Es lo que hay de esa carta en tu colección."); }
    }
    /* Si al cambiar el estado o el idioma queda igual a otra fila, se juntan en una. */
    if (campo === "e" || campo === "l"){
      const otra = mismaVenta(cartas(), c.id, c.a, campo === "l" ? v : c.l, campo === "e" ? v : c.e);
      if (otra && otra !== k && (cartas()[otra].de || "") === (c.de || "")){
        return guardar({ ["venta/cartas/" + k]: null, [`venta/cartas/${otra}/c`]: Math.min(MAX, cartas()[otra].c + c.c) }, ["Se juntaron dos filas iguales", c.n]);
      }
    }
    guardar({ [`venta/cartas/${k}/${campo}`]: v === "" ? null : v });
  });
  $("vtLista").addEventListener("click", ev => {
    const a = ev.target.closest("[data-abre]"); if (a) return a.dataset.abre === "desde" ? abrirDesde() : abrirNueva();
    const vi = ev.target.closest("[data-vinc]"); if (vi){ vinculando = vi.dataset.vinc; pintar(); $("vtLista").querySelector(`[data-tm="${vinculando}"]`)?.focus(); return; }
    if (ev.target.closest("[data-tmno]")){ vinculando = null; return pintar(); }
    const ok = ev.target.closest("[data-tmok]"); if (ok){
      const k = ok.dataset.tmok, n = idTcgmatch($("vtLista").querySelector(`[data-tm="${k}"]`).value);
      if (!n) return avisar("Ese enlace no es de una carta de TCGmatch", "Debe verse como tcgmatch.cl/producto/catalogo/232714");
      const c = cartas()[k]; vinculando = null;
      /* el mismo vínculo sirve para las otras filas de la misma carta */
      const r = {}; for (const [x, y] of Object.entries(cartas())) if (y.id === c.id) r[`venta/cartas/${x}/tm`] = n;
      return guardar(r, ["Carta de TCGmatch elegida", c.n + " · vuelve a generar los precios"]);
    }
    if (!ev.target.closest("[data-quitar]")) return;
    const k = ev.target.closest(".vt-fila").dataset.k, c = cartas()[k];
    guardar({ ["venta/cartas/" + k]: null }, ["Quitada de la carpeta de venta", c?.n || ""]);
  });

  /* ── precios ── */
  $("vtF").onclick = ev => { const b = ev.target.closest("[data-f]"); if (b) guardar({ "venta/cfg/f": b.dataset.f }); };
  let generando = false;
  /* Solo acá se piden precios: al servidor local (scripts/precios-api.mjs), que los guarda 24 horas. */
  $("vtGen").onclick = async () => {
    const filas = ordenadas(cartas()); if (!filas.length || generando) return;
    const pedir = new Map(); for (const [, c] of filas) if (!pedir.has(c.id) || c.tm) pedir.set(c.id, { id: c.id, n: c.n, s: c.s || "", num: c.num || c.id.slice(c.id.lastIndexOf("-") + 1), a: c.a || "", ...(c.tm ? { tm: c.tm } : {}) });
    const nTm = pedir.size;
    generando = true; $("vtGen").disabled = true;
    $("vtEst").textContent = `Consultando ${pedir.size} ${pedir.size === 1 ? "carta" : "cartas"}…` + (nTm > 1 ? ` En TCGmatch se buscan de a una, la primera vez puede tardar unos ${Math.ceil(nTm * 5)} segundos.` : "");
    try {
      const r = await fetch("/api/precios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cartas: [...pedir.values()] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || (r.status === 404 ? "Los precios necesitan el servidor local (npm start)." : "El servidor respondió " + r.status));
      const t = Date.now(), up = { ...(j.dolar ? { "venta/dolar": { valor: j.dolar.valor, fecha: j.dolar.fecha || "" } } : {}) }, errores = [];
      for (const [id, x] of Object.entries(j.cartas || {})){
        up["venta/precios/" + claveP(id)] = { t, ...(x.tm ? { tm: x.tm } : {}), ...(x.tmId ? { tmId: x.tmId } : {}), ...(x.tp && Object.keys(x.tp).length ? { tp: x.tp } : {}) };
        errores.push(...(x.errores || []));
      }
      generando = false;
      await guardar(up, errores.length ? ["Precios generados, con avisos", errores[0] + (errores.length > 1 ? ` (y ${errores.length - 1} más)` : "")] : ["Precios generados", `${pedir.size} ${pedir.size === 1 ? "carta" : "cartas"}`]);
    } catch(err){ generando = false; avisar("No se pudieron generar los precios", err.message === "Failed to fetch" ? "Revisa que el servidor local esté corriendo." : err.message); pintar(); }
    finally { generando = false; $("vtGen").disabled = false; }
  };

  /* ── PDF (ventapdf.js) ── */
  /* el PDF usa el mercado elegido arriba, junto a «Generar precios» (venta/cfg/f), o el precio propio de cada carta */
  const filasPdf = () => { const v = V(), q = $("vtPQue").value, fu = $("vtPFue").value, vv = v;
    return ordenadas(v.cartas).filter(([, c]) => !q || (c.p || "vt") === q || (c.p || "vt") === "vt").map(([, c]) => {
      const pr = (c.p || "vt") === "t" ? "Solo trade" : fu === "no" ? "" : precioDe(vv, c)?.clp || "Consultar";
      /* la imagen en el idioma de la carta cuando TCGdex la tiene con el mismo número (idiomas de la edición internacional);
         japonés, chino, coreano… son otras ediciones, así que va la inglesa y la etiqueta del idioma lo deja claro */
      const foto = c.img ? [FOTO_IDIOMA[c.l], "en"].filter(Boolean).map(l => `https://assets.tcgdex.net/${l}/${c.img}/high.webp`) : "";
      return { n: c.n, linea: [c.s || setDe(c.id), c.num || c.id.slice(c.id.lastIndexOf("-") + 1), c.a].filter(Boolean).join(" · "), idioma: c.l && c.l !== "otro" ? SIGLA[c.l] : "",
        e: c.e || "NM", para: { v: "Venta", t: "Trade", vt: "Venta o trade" }[c.p || "vt"], c: c.c, precio: pr, foto };
    }); };
  const infoPdf = () => { const l = filasPdf(), sin = l.filter(x => x.precio === "Consultar").length;
    $("vtPInfo").textContent = `${l.length} ${l.length === 1 ? "carta" : "cartas"}, ${Math.max(1, Math.ceil(l.length / 12))} ${l.length > 12 ? "hojas" : "hoja"}.`
      + ($("vtPFue").value === "no" ? "" : ` Precios del mercado de ${FUENTES[V().cfg?.f || "tcgmatch"]}, el que elegiste en la carpeta, o el tuyo.`) + (sin ? ` ${sin} sin precio dirán «Consultar» (genera los precios o pon el tuyo).` : ""); };
  $("vtPdfB").onclick = () => { const v = V(), cf = v.cfg || {};
    $("vtPTit").value = cf.pt || v.n || "Venta y trade"; $("vtPCon").value = cf.pc || ""; $("vtPNota").value = cf.pn || "";
    $("vtPFue").value = "si"; infoPdf(); $("vtPdf").showModal(); };
  ["vtPQue", "vtPFue"].forEach(id => $(id).onchange = infoPdf);
  let pdf = null;
  async function hacerPdf(){
    const l = filasPdf(); if (!l.length){ avisar("No hay cartas para el PDF", "Revisa el filtro de cartas."); return null; }
    const fu = $("vtPFue").value === "no" ? "no" : V().cfg?.f || "tcgmatch", v = V(), hoy = new Date().toLocaleDateString("es-CL");
    guardar({ "venta/cfg/pt": $("vtPTit").value.trim() || null, "venta/cfg/pc": $("vtPCon").value.trim() || null, "venta/cfg/pn": $("vtPNota").value.trim() || null });
    const bajada = fu === "no" ? `${l.length} cartas · ${hoy}` : `Precios de referencia: mercado de ${FUENTES[fu]} · ${hoy}`;
    $("vtPOk").disabled = true;
    try {
      const m = await import("./ventapdf.js?v=cc43896d6eb0");
      return await m.pdfVenta({ titulo: $("vtPTit").value.trim() || "Venta y trade", bajada, contacto: $("vtPCon").value.trim(), nota: $("vtPNota").value.trim(), cartas: l },
        (h, de) => $("vtPOk").textContent = de > 1 ? `Armando hoja ${h} de ${de}…` : "Armando el PDF…");
    } catch(err){ console.warn("PDF de venta", err); avisar("No se pudo armar el PDF", "Revisa la conexión (las fotos vienen de TCGdex)."); return null; }
    finally { $("vtPOk").disabled = false; $("vtPOk").textContent = "Descargar PDF"; }
  }
  const nombrePdf = () => ($("vtPTit").value.trim() || "venta-y-trade").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() + ".pdf";
  $("vtPOk").onclick = async () => { pdf = await hacerPdf(); if (!pdf) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(pdf); a.download = nombrePdf(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $("vtPComp").hidden = !navigator.canShare?.({ files: [new File([pdf], nombrePdf(), { type: "application/pdf" })] }); };
  $("vtPComp").onclick = () => pdf && navigator.share({ files: [new File([pdf], nombrePdf(), { type: "application/pdf" })], title: $("vtPTit").value }).catch(() => {});

  /* ── desde la colección ── */
  const D = { carp: "*", q: "" };
  function abrirDesde(){
    $("vtDC").innerHTML = `<option value="*">Todas tus carpetas</option>` + carpetas().map(([k, c]) => `<option value="${k}">${e(c.n)}</option>`).join("") + `<option value="">Sin carpeta</option>`;
    $("vtDC").value = D.carp; if ($("vtDC").value !== D.carp){ D.carp = "*"; $("vtDC").value = "*"; }
    $("vtDQ").value = D.q;
    pintarDesde(); $("vtDesde").showModal();
  }
  function pintarDesde(){
    const q = D.q.toLowerCase(), vc = cartas();
    const mias = Object.entries(datos().cartas || {}).filter(([, c]) => !c.m && (D.carp === "*" || (c.f || "") === D.carp) && (!q || c.n.toLowerCase().includes(q)))
      .sort((a, b) => a[1].n.localeCompare(b[1].n, "es") || a[1].id.localeCompare(b[1].id, "es", { numeric: true }));
    $("vtDG").innerHTML = mias.map(([k, c]) => { const ya = enVenta(vc, k), num = c.id.slice(c.id.lastIndexOf("-") + 1);
      return `<button type="button" data-k="${k}" aria-pressed="${ya > 0}" class="${ya >= c.c ? "tiene" : ""}" title="${e(c.n)}">${img(c.img, c.n, "low", num)}<span>${e(num)} · ${e(c.n)}</span>
        <small>${e(c.a)}${c.l ? " · " + SIGLA[c.l] : ""} · ${ya ? `${ya} de ${c.c} en venta` : `Tienes ${c.c}`} · ${e(nombreCarpeta(c.f || ""))}</small></button>`; }).join("")
      || `<p class="nota">${Object.keys(datos().cartas || {}).length ? "No hay cartas con ese filtro." : "Todavía no tienes cartas en tu colección."}</p>`;
  }
  $("vtDesdeB").onclick = abrirDesde;
  $("vtDC").onchange = () => { D.carp = $("vtDC").value; pintarDesde(); };
  $("vtDQ").oninput = () => { D.q = $("vtDQ").value.trim(); pintarDesde(); };
  $("vtDG").onclick = ev => {
    const b = ev.target.closest("[data-k]"); if (!b) return;
    const k = b.dataset.k, c = datos().cartas?.[k]; if (!c) return;
    const vc = cartas(), ya = enVenta(vc, k);
    if (ya >= c.c) return avisar("Ya están todas en venta", `${c.n}: tienes ${c.c}.`);
    /* una copia más: a la fila de esa carta en estado NM, o una fila nueva */
    const fila = Object.keys(vc).find(x => vc[x].de === k && (vc[x].e || "NM") === "NM");
    guardar(fila ? { [`venta/cartas/${fila}/c`]: vc[fila].c + 1 }
      : { ["venta/cartas/" + nuevaClave()]: { id: c.id, n: c.n, s: c.s || setDe(c.id), num: c.id.slice(c.id.lastIndexOf("-") + 1), img: c.img || "", a: c.a || "", ...(c.l ? { l: c.l } : {}), e: "NM", c: 1, p: "vt", de: k, t: Date.now() } },
      [`${c.n} en tu carpeta de venta`, `${ya + 1} de ${c.c} · NM`]);
  };

  /* ── carta nueva (TCGdex) ── */
  let busca = null, J = null;
  function abrirNueva(){ J = null; $("vtNDet").innerHTML = '<div class="vacio">Elige una carta de la lista.</div>'; $("vtNueva").showModal(); $("vtNQ").focus(); }
  $("vtNuevaB").onclick = abrirNueva;
  $("vtNF").onsubmit = async ev => {
    ev.preventDefault(); const t = $("vtNQ").value.trim(); if (t.length < 2) return;
    busca?.abort(); busca = new AbortController(); $("vtNRes").innerHTML = '<p class="nota">Buscando…</p>';
    let l, S, P;
    try { [l, S, P] = await Promise.all([fetch(API + "cards?name=" + encodeURIComponent(t), { signal: busca.signal }).then(r => r.ok ? r.json() : []), sets(), pocket()]); }
    catch(err){ if (err.name !== "AbortError") $("vtNRes").innerHTML = '<p class="nota">No se pudo buscar en TCGdex. Revisa la conexión.</p>'; return; }
    const orden = c => (S.get(setDe(c.id)) || { orden: -1 }).orden;
    const r = l.filter(c => !P.has(setDe(c.id)) && !esPocket(rutaFoto(c.image))).sort((a, b) => orden(b) - orden(a));
    $("vtNRes").innerHTML = r.slice(0, 40).map(c => `<button type="button" data-id="${e(c.id)}" aria-pressed="false">${img(rutaFoto(c.image), "", "low", c.localId)}<span><b>${e(c.name)}</b>${e((S.get(setDe(c.id)) || {}).nombre || setDe(c.id))} · ${e(c.localId)}</span></button>`).join("")
      + (r.length > 40 ? `<p class="nota">Hay ${r.length} resultados: escribe más para afinar.</p>` : "")
      || '<p class="nota">No encontramos cartas con ese nombre. Prueba en inglés, como sale en la carta.</p>';
  };
  $("vtNRes").onclick = async ev => {
    const b = ev.target.closest("[data-id]"); if (!b) return;
    $("vtNRes").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
    J = null; $("vtNDet").innerHTML = '<div class="vacio">Cargando la carta…</div>';
    const j = await fetch(API + "cards/" + encodeURIComponent(b.dataset.id)).then(r => r.ok ? r.json() : null).catch(() => null);
    if (!j){ $("vtNDet").innerHTML = '<div class="vacio">No se pudo cargar la carta desde TCGdex.</div>'; return; }
    J = j;
    const fs = [...new Set((j.variants_detailed || []).map(acabado))];
    $("vtNDet").innerHTML = `<div class="b-cab">${img(rutaFoto(j.image), j.name, "high")}<div><h4>${e(j.name)}</h4><p class="meta">${e(j.set?.name || setDe(j.id))} · ${e(j.localId)}${j.rarity ? " · " + e(j.rarity) : ""}</p></div></div>
      <label>Acabado<select class="vt-a">${(fs.length ? fs : ["Normal"]).map(x => `<option>${e(x)}</option>`).join("")}</select></label>
      <div class="dos"><label>Estado<select class="vt-e">${opciones(ESTADOS, "NM", true)}</select></label><label>Cantidad<input class="vt-c" type="number" min="1" max="${MAX}" value="1"></label></div>
      <label>Para<select class="vt-p">${opciones(PARA, "vt")}</select></label>
      <label>Idioma<select class="vt-l">${opIdioma("")}</select></label>
      <p class="nota vt-ayuda">${e(ESTADOS.NM)}</p>
      <button class="btn primario vt-ok" type="button">Agregar a la carpeta de venta</button>`;
  };
  $("vtNDet").addEventListener("change", ev => { if (ev.target.matches(".vt-e")) $("vtNDet").querySelector(".vt-ayuda").textContent = ESTADOS[ev.target.value]; });
  $("vtNDet").addEventListener("click", ev => {
    if (!ev.target.closest(".vt-ok") || !J) return;
    const q = s => $("vtNDet").querySelector(s).value;
    const a = q(".vt-a"), es = q(".vt-e"), l = q(".vt-l"), p = q(".vt-p"), n = Math.min(MAX, Math.max(1, Math.round(+q(".vt-c")) || 1));
    const vc = cartas(), ya = Object.keys(vc).find(k => !vc[k].de && vc[k].id === J.id && (vc[k].a || "") === a && (vc[k].l || "") === l && (vc[k].e || "NM") === es);
    guardar(ya ? { [`venta/cartas/${ya}/c`]: Math.min(MAX, vc[ya].c + n) }
      : { ["venta/cartas/" + nuevaClave()]: { id: J.id, n: String(J.name).slice(0, 80), s: String(J.set?.name || setDe(J.id)).slice(0, 80), num: String(J.localId), img: rutaFoto(J.image), a, ...(l ? { l } : {}), e: es, c: n, p, t: Date.now() } },
      [`${J.name} en tu carpeta de venta`, `${n > 1 ? "×" + n + " · " : ""}${es} · ${PARA[p]}`]);
    $("vtNueva").close();
  });

  raiz.querySelectorAll("dialog").forEach(d => d.addEventListener("click", ev => { if (ev.target === d || ev.target.closest("[data-cerrar]")) d.close(); }));
  pintar();
  return { pintar };
}
