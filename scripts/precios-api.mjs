/* precios-api.mjs — POST /api/precios: los precios de la carpeta de venta y trade (web/venta.js), solo cuando la persona
   aprieta «Generar precios». Corre en el servidor local porque TCGmatch no se puede leer desde el navegador.

   Para no cargarle el sitio a nadie:
   - TCGmatch: una página pública por carta (/producto/catalogo/<id>), de a una, con una pausa entre cada una.
     Nunca api.tcgmatch.cl (su robots.txt pide no entrar a /api/).
   - Todo queda guardado 24 horas en data/precios/cache.json; dentro de ese plazo no se vuelve a pedir.
   - El vínculo carta de TCGdex → carta de TCGmatch lo pega la persona una vez y queda guardado para todas las cuentas.
   TCGplayer sale de TCGdex (pricing.tcgplayer, en dólares) y el dólar del día de mindicador.cl. */
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { idTcgmatch, leerTcgmatch, leerTcgplayer } from '../web/precios.js';

const DIA = 24 * 3600e3, PAUSA = 1500, MAX_CARTAS = 200;
const AGENTE = 'ByePass-mod/1.0 (carpeta de venta, uso personal; una consulta por carta, con caché de 24 h)';

export function crearPreciosApi({ directorio = new URL('../data/precios/', import.meta.url), traer = fetch, pausa = PAUSA, ahora = Date.now } = {}){
  const archivo = new URL('cache.json', directorio);
  let C = null, cola = Promise.resolve(), ultimaTm = 0;
  async function cache(){
    if (C) return C;
    try { C = JSON.parse(await readFile(archivo, 'utf8')); } catch(e){ if (e.code !== 'ENOENT') throw e; C = {}; }
    C.tp ??= {}; C.tm ??= {}; C.vinc ??= {};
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
  async function tcgmatch(cat){
    const c = await cache();
    if (fresco(c.tm[cat])) return c.tm[cat];
    const espera = ultimaTm + pausa - ahora(); if (espera > 0) await new Promise(r => setTimeout(r, espera));
    ultimaTm = ahora();
    try { return c.tm[cat] = { t: ahora(), d: leerTcgmatch(await pedir('https://tcgmatch.cl/producto/catalogo/' + cat, 'text/html')) }; }
    finally { ultimaTm = ahora(); }
  }

  /* cartas: [{ id: id de TCGdex, tm?: enlace o número de TCGmatch }] → { dolar, cartas: { id: { tp, tm, tmId, errores } } } */
  async function precios(cartas){
    const c = await cache(), r = {}, ids = new Set();
    for (const x of cartas){
      const id = String(x?.id || '');
      if (!/^[A-Za-z0-9._-]{1,40}-[A-Za-z0-9._-]{1,20}$/.test(id)) throw Error('Carta inválida.');
      if (x.tm !== undefined && x.tm !== null && x.tm !== ''){ const n = idTcgmatch(x.tm); if (!n) throw Error('Ese enlace no es de una carta de TCGmatch.'); c.vinc[id] = n; }
      ids.add(id);
    }
    const d = await dolar();
    for (const id of ids){
      const o = r[id] = { tmId: c.vinc[id] || null, errores: [] };
      try { o.tp = (await tcgplayer(id)).d; } catch(e){ o.tp = null; o.errores.push('TCGplayer: ' + e.message); }
      if (o.tmId) try { const p = await tcgmatch(o.tmId); o.tm = p.d; o.tmT = p.t; } catch(e){ o.tm = null; o.errores.push('TCGmatch: ' + e.message); }
    }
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
