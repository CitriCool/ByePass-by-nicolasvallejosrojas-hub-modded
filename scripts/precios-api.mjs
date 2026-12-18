/* precios-api.mjs — POST /api/precios: los precios de la carpeta de venta y trade (web/venta.js), solo cuando la persona
   aprieta «Generar precios». Corre en el servidor local porque TCGmatch no se puede leer desde el navegador.

   Para no cargarle el sitio a nadie:
   - TCGmatch: una página pública por carta (/producto/catalogo/<id>), de a una, con una pausa entre cada una.
     Nunca api.tcgmatch.cl (su robots.txt pide no entrar a /api/).
   - Todo queda guardado 24 horas en data/precios/cache.json; dentro de ese plazo no se vuelve a pedir.
   - Cada carta se busca sola en TCGmatch: el servidor abre la búsqueda pública (/cartas/busqueda/q=<nombre número>) en un
     navegador sin ventana (Edge o Chrome del PC, con playwright-core), lee las cartas que muestra y elige la del mismo
     número y set (elegirTcgmatch). El vínculo queda guardado para siempre; si no la encuentra, no reintenta en 24 horas.
     También se puede pegar el enlace a mano para elegir otra versión.
   TCGplayer sale de TCGdex (pricing.tcgplayer, en dólares) y el dólar del día de mindicador.cl. */
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { idTcgmatch, leerTcgmatch, leerTcgplayer, elegirTcgmatch } from '../web/precios.js';

const DIA = 24 * 3600e3, PAUSA = 1500, MAX_CARTAS = 200;
const AGENTE = 'ByePass-mod/1.0 (carpeta de venta, uso personal; una consulta por carta, con caché de 24 h)';

/* Un navegador sin ventana para la búsqueda de TCGmatch (la página arma los resultados con JavaScript).
   Usa el Edge o el Chrome instalado; no descarga navegadores. Solo carga lo de tcgmatch.cl: nada de imágenes ni analítica. */
export function crearBuscador({ pausar = async () => {} } = {}){
  let nav = null, pag = null;
  async function abrir(){
    if (pag) return pag;
    const { chromium } = await import('playwright-core').catch(() => { throw Error('Falta playwright-core: corre npm install.'); });
    let error;
    for (const channel of ['msedge', 'chrome']){
      try { nav = await chromium.launch({ channel, headless: true }); break; } catch(e){ error = e; }
    }
    if (!nav) throw Error('No se encontró Edge ni Chrome para buscar en TCGmatch (' + String(error?.message || '').split('\n')[0] + ')');
    const ctx = await nav.newContext({ userAgent: AGENTE, locale: 'es-CL' });
    await ctx.route('**/*', r => { const u = new URL(r.request().url()), t = r.request().resourceType();
      return /(^|\.)tcgmatch\.cl$/.test(u.hostname) && !['image', 'media', 'font'].includes(t) ? r.continue() : r.abort(); });
    return pag = await ctx.newPage();
  }
  /* carta: { n, num } → [{ id, nombre, set, numero }] de una búsqueda */
  async function buscar(q){
    const p = await abrir(); await pausar();
    await p.goto('https://tcgmatch.cl/cartas/busqueda/q=' + encodeURIComponent(q), { waitUntil: 'domcontentloaded', timeout: 20000 });
    await p.waitForSelector('a[href*="/producto/catalogo/"]', { timeout: 12000 }).catch(() => {});
    await p.waitForTimeout(400);
    return p.$$eval('a[href*="/producto/catalogo/"]', as => as.map(a => {
      const t = a.innerText.split('\n').map(x => x.trim()).filter(Boolean);
      return { id: (a.getAttribute('href').match(/catalogo\/(\d+)/) || [])[1], nombre: a.querySelector('h3')?.textContent?.trim() || t[0] || '',
        set: t[1] || '', numero: t.find(x => /^#/.test(x)) || '' };
    }).filter(r => r.id));
  }
  async function encontrar(carta){
    for (const q of [`${carta.n} ${String(carta.num || '').replace(/^0+(?=\d)/, '')}`, carta.n]){
      const id = elegirTcgmatch(await buscar(q), carta);
      if (id) return id;
    }
    return null;
  }
  return { encontrar, async cerrar(){ const n = nav; nav = pag = null; await n?.close().catch(() => {}); } };
}

export function crearPreciosApi({ directorio = new URL('../data/precios/', import.meta.url), traer = fetch, pausa = PAUSA, ahora = Date.now, buscador } = {}){
  const archivo = new URL('cache.json', directorio);
  let C = null, cola = Promise.resolve(), ultimaTm = 0;
  async function cache(){
    if (C) return C;
    try { C = JSON.parse(await readFile(archivo, 'utf8')); } catch(e){ if (e.code !== 'ENOENT') throw e; C = {}; }
    C.tp ??= {}; C.tm ??= {}; C.vinc ??= {}; C.noEsta ??= {};
    return C;
  }
  async function guardar(){ await mkdir(directorio, { recursive: true }); const tmp = new URL('cache.tmp', directorio);
    await writeFile(tmp, JSON.stringify(C)); await rename(tmp, archivo); }
  const fresco = x => x && ahora() - x.t < DIA;
  async function pedir(url, tipo){
    const r = await traer(url, { headers: { 'User-Agent': AGENTE, Accept: tipo }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw Error(`${new URL(url).hostname} respondió ${r.status}`);
    return tipo.includes('json') ? r.json() : r.text();
  }

  async function dolar(){
    const c = await cache();
    if (fresco(c.dolar)) return c.dolar;
    try {
      const j = await pedir('https://mindicador.cl/api/dolar', 'application/json'), s = j?.serie?.[0];
      if (!(+s?.valor > 0)) throw Error('sin valor');
      c.dolar = { t: ahora(), valor: +s.valor, fecha: String(s.fecha || '').slice(0, 10) };
    } catch(e){ if (!c.dolar) return null; }   // sin internet: el último que se guardó
    return c.dolar;
  }
  async function tcgplayer(id){
    const c = await cache();
    if (fresco(c.tp[id])) return c.tp[id];
    const ficha = await pedir('https://api.tcgdex.net/v2/en/cards/' + encodeURIComponent(id), 'application/json');
    return c.tp[id] = { t: ahora(), d: leerTcgplayer(ficha) };
  }
  /* entre dos consultas a TCGmatch (páginas o búsquedas), al menos «pausa» milisegundos */
  async function turnoTm(){ const espera = ultimaTm + pausa - Date.now(); if (espera > 0) await new Promise(r => setTimeout(r, espera)); ultimaTm = Date.now(); }
  const B = buscador || crearBuscador({ pausar: turnoTm });
  async function tcgmatch(cat){
    const c = await cache();
    if (fresco(c.tm[cat]) && 'pt' in (c.tm[cat].d || {})) return c.tm[cat];   // lo guardado antes de leer más idiomas se vuelve a pedir
    await turnoTm();
    try { return c.tm[cat] = { t: ahora(), d: leerTcgmatch(await pedir('https://tcgmatch.cl/producto/catalogo/' + cat, 'text/html')) }; }
    finally { ultimaTm = Date.now(); }
  }

  /* cartas: [{ id: id de TCGdex, n, s, num, a, tm?: enlace o número de TCGmatch }] → { dolar, cartas: { id: { tp, tm, tmId, errores } } } */
  async function precios(cartas){
    const c = await cache(), r = {}, ids = new Map();
    for (const x of cartas){
      const id = String(x?.id || '');
      if (!/^[A-Za-z0-9._-]{1,40}-[A-Za-z0-9._-]{1,20}$/.test(id)) throw Error('Carta inválida.');
      if (x.tm !== undefined && x.tm !== null && x.tm !== ''){ const n = idTcgmatch(x.tm); if (!n) throw Error('Ese enlace no es de una carta de TCGmatch.'); c.vinc[id] = n; }
      ids.set(id, { n: String(x.n || '').slice(0, 80), s: String(x.s || '').slice(0, 80), num: String(x.num || id.slice(id.lastIndexOf('-') + 1)).slice(0, 20), a: String(x.a || '').slice(0, 40) });
    }
    const d = await dolar();
    try { for (const [id, carta] of ids){
      /* sin vínculo: se busca en TCGmatch (si no se encontró hace menos de 24 horas, no se vuelve a buscar) */
      if (!c.vinc[id] && carta.n && !fresco(c.noEsta[id])){
        try { const n = await B.encontrar(carta); if (n){ c.vinc[id] = n; delete c.noEsta[id]; } else c.noEsta[id] = { t: ahora() }; }
        catch(e){ (r[id] = { errores: [] }).errores.push('Buscar en TCGmatch: ' + e.message); }
      }
      const o = r[id] = { tmId: c.vinc[id] || null, errores: r[id]?.errores || [] };
      if (!o.tmId && !o.errores.length) o.errores.push(`TCGmatch: no se encontró ${carta.n || id} ${carta.num}`);
      try { o.tp = (await tcgplayer(id)).d; } catch(e){ o.tp = null; o.errores.push('TCGplayer: ' + e.message); }
      if (o.tmId) try { const p = await tcgmatch(o.tmId); o.tm = p.d; o.tmT = p.t; } catch(e){ o.tm = null; o.errores.push('TCGmatch: ' + e.message); }
    } } finally { await B.cerrar(); }
    await guardar();
    return { dolar: d, cartas: r };
  }

  return async function preciosApi(req, res){
    if (new URL(req.url, 'http://localhost').pathname !== '/api/precios') return false;
    const enviar = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
    if (req.method !== 'POST'){ enviar(405, { error: 'Método no permitido.' }); return true; }
    if (req.headers.origin !== `http://127.0.0.1:${res.socket.localPort}` || !req.headers['content-type']?.startsWith('application/json')){ enviar(403, { error: 'Origen no permitido.' }); return true; }
    try {
      let texto = ''; for await (const t of req){ texto += t; if (texto.length > 64000) throw Error('Solicitud demasiado grande.'); }
      const b = JSON.parse(texto);
      if (!Array.isArray(b.cartas) || !b.cartas.length || b.cartas.length > MAX_CARTAS) throw Error(`Manda entre 1 y ${MAX_CARTAS} cartas.`);
      /* de a una solicitud a la vez: dos pestañas no pueden duplicar las consultas a TCGmatch */
      const tarea = cola.then(() => precios(b.cartas)); cola = tarea.catch(() => {});
      enviar(200, await tarea);
    } catch(e){ enviar(400, { error: e.message }); }
    return true;
  };
}
export const preciosApi = crearPreciosApi();
