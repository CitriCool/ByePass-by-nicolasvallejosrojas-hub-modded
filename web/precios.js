/* precios.js — lo que se lee de cada fuente de precios para la carpeta de venta y trade (web/venta.js).
   Solo funciones puras: las usa la página (venta.js) y el servidor local (scripts/precios-api.mjs); se prueban en scripts/precios.test.mjs.

   TCGmatch: la página pública de la carta (https://tcgmatch.cl/producto/catalogo/<id>) trae sus datos en el JSON
   __NEXT_DATA__ de Next.js. Ahí está el precio de mercado en pesos, también separado en español e inglés.
   No se usa api.tcgmatch.cl: su robots.txt pide no entrar a /api/ y es la API interna del sitio.
   TCGplayer: el precio de mercado en dólares viene en la ficha de TCGdex (pricing.tcgplayer), por impresión. */

/* «https://tcgmatch.cl/producto/catalogo/232714», «tcgmatch.cl/producto/catalogo/232714?x» o «232714» → 232714 */
export function idTcgmatch(texto){
  const t = String(texto ?? "").trim();
  const m = t.match(/^\d{1,9}$/) || t.match(/^(?:https?:\/\/)?(?:www\.)?tcgmatch\.cl\/producto\/catalogo\/(\d{1,9})(?:[/?#].*)?$/i);
  return m ? Number(m[1] ?? m[0]) : null;
}

const precio = p => p && typeof p === "object" ? {
  mercado: num(p.market), min: num(p.low), max: num(p.high) } : null;
const num = v => Number.isFinite(+v) && v !== null && v !== "" ? Math.round(+v * 100) / 100 : null;

/* El HTML de la página de una carta de TCGmatch → { id, nombre, codigo, set, general, es, en } con precios en CLP. */
export function leerTcgmatch(html){
  const m = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw Error("La página de TCGmatch no trae datos de la carta.");
  const c = JSON.parse(m[1])?.props?.pageProps?.catalog;
  if (!c || !c._id) throw Error("La página de TCGmatch no trae datos de la carta.");
  const t = c.markets?.tcgmatch || {}, idioma = x => x ? { ...precio(x.prices), vendedores: x.countSellers ?? 0, ventas: x.sales?.count ?? 0, mediana: num(x.sales?.median) } : null;
  return {
    id: Number(c._id), nombre: String(c.name || ""), codigo: String(c.cardInfo?.code || ""), set: String(c.set?.name || ""),
    general: idioma(t), es: idioma(t.byLanguage?.spanish), en: idioma(t.byLanguage?.english)
  };
}

/* La ficha de TCGdex → { impresion: dólares de mercado } (normal, holofoil, reverse-holofoil…). */
export function leerTcgplayer(ficha){
  const t = ficha?.pricing?.tcgplayer || {}, r = {};
  for (const [k, v] of Object.entries(t)) if (v && typeof v === "object" && num(v.marketPrice ?? v.midPrice) !== null) r[k] = num(v.marketPrice ?? v.midPrice);
  return r;
}

/* La impresión de TCGplayer que corresponde al acabado que anotó la persona («Holo», «Reverse Poké Ball», «Normal»…). */
export function impresion(precios, acabadoTexto){
  const k = Object.keys(precios || {}); if (!k.length) return null;
  const a = String(acabadoTexto || "").toLowerCase();
  const quiere = /reverse/.test(a) ? /reverse/i : /1\.ª|primera|1st/.test(a) ? /1st/i : /holo|full art|arte|promo|cosmos/.test(a) ? /^holo|holofoil/i : /^normal$/i;
  const elegida = k.find(x => quiere.test(x)) ?? k.find(x => /^normal$/i.test(x)) ?? k.find(x => /holo/i.test(x) && !/reverse/i.test(x)) ?? k[0];
  return { impresion: elegida, usd: precios[elegida] };
}

/* El precio de mercado de una fila según la fuente y el idioma, redondeado a $100. No se descuenta nada por el estado
   (Vicente no lo quiso): el estado se muestra aparte y la persona puede poner su propio precio.
   fuente "tcgmatch": usa el mercado del idioma de la carta (sin idioma: el general); "tcgplayer": dólares × dólar del día. */
export function precioFila({ fuente, tcgmatch, tcgplayer, dolar, idioma, acabado }){
  let base = null, detalle = "";
  if (fuente === "tcgplayer"){
    const i = impresion(tcgplayer, acabado);
    if (i && dolar) { base = i.usd * dolar; detalle = `US$${i.usd} (${i.impresion})`; }
  } else if (tcgmatch){
    const l = idioma === "es" ? "es" : idioma ? "en" : null;
    const p = (l && tcgmatch[l]?.mercado ? tcgmatch[l] : null) || tcgmatch.general;
    if (p?.mercado) { base = p.mercado; detalle = p === tcgmatch.es ? "español" : p === tcgmatch.en ? "inglés" : "todos los idiomas"; }
  }
  if (base === null) return null;
  return { clp: Math.max(100, Math.round(base / 100) * 100), detalle };
}
