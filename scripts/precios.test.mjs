import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { idTcgmatch, leerTcgmatch, leerTcgplayer, impresion, precioFila, elegirTcgmatch, numeroCarta } from '../web/precios.js';
import { crearPreciosApi } from './precios-api.mjs';

/* La forma de la página de una carta de TCGmatch (Umbreon ex 092/128, 17-dic-2026), recortada. */
const catalogo = { _id: 232714, name: 'Umbreon ex', cardInfo: { code: '092/128' }, set: { name: 'ME: 30th Celebration' },
  markets: { tcgplayer: { id: '696835', prices: { market: 0.56 } }, tcgmatch: { prices: { low: 850, mid: 2222, high: 4500, market: 2011 }, countSellers: 142, sales: { count: 149, median: 1800 },
    byLanguage: { spanish: { prices: { low: 850, high: 5000, market: 1675 }, countSellers: 29, sales: { count: 20, median: 1100 } },
      english: { prices: { low: 1000, high: 4500, market: 2105 }, countSellers: 113, sales: { count: 129, median: 1990 } } } } } };
const html = `<!DOCTYPE html><html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { catalog: catalogo } } })}</script></body></html>`;
const ficha = { pricing: { tcgplayer: { unit: 'USD', holofoil: { marketPrice: 6.51, productId: 610415 }, 'reverse-holofoil': { marketPrice: 2.1 }, normal: { midPrice: 0.5 } } } };

test('reconoce el enlace o el número de una carta de TCGmatch', () => {
  assert.equal(idTcgmatch('https://tcgmatch.cl/producto/catalogo/232714'), 232714);
  assert.equal(idTcgmatch('tcgmatch.cl/producto/catalogo/232714?utm=x'), 232714);
  assert.equal(idTcgmatch(' 232714 '), 232714);
  assert.equal(idTcgmatch('https://otro.cl/producto/catalogo/232714'), null);
  assert.equal(idTcgmatch('https://tcgmatch.cl/producto/64e17c14a12aae3276013582'), null);
});

test('lee de la página de TCGmatch el precio general, en español y en inglés', () => {
  const p = leerTcgmatch(html);
  assert.equal(p.id, 232714); assert.equal(p.codigo, '092/128');
  assert.deepEqual(p.es, { mercado: 1675, min: 850, max: 5000, vendedores: 29, ventas: 20, mediana: 1100 });
  assert.equal(p.en.mercado, 2105); assert.equal(p.general.mercado, 2011);
  assert.throws(() => leerTcgmatch('<html></html>'), /no trae datos/);
});

test('lee de TCGdex el precio de TCGplayer por impresión y elige la del acabado', () => {
  const tp = leerTcgplayer(ficha);
  assert.deepEqual(tp, { holofoil: 6.51, 'reverse-holofoil': 2.1, normal: 0.5 });
  assert.equal(impresion(tp, 'Holo').impresion, 'holofoil');
  assert.equal(impresion(tp, 'Reverse Poké Ball').impresion, 'reverse-holofoil');
  assert.equal(impresion(tp, 'Normal').impresion, 'normal');
  assert.equal(impresion({}, 'Holo'), null);
});

test('el precio de la fila usa el idioma de la carta y redondea a $100', () => {
  const tm = leerTcgmatch(html), tp = leerTcgplayer(ficha);
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: tm, idioma: 'es' }).clp, 1700);
  assert.equal(leerTcgmatch(html).pt, null);   // la carta de ejemplo no trae portugués
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: tm, idioma: 'en' }).clp, 2100);
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: tm }).detalle, 'todos los idiomas');
  /* japonés y chino tienen su mercado; un idioma que TCGmatch no separa (alemán…) no tiene precio de referencia,
     y en TCGplayer sigue el de la impresión */
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: { ...tm, ja: { mercado: 1100 } }, idioma: 'ja' }).detalle, 'japonés');
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: tm, idioma: 'ja' }).detalle, 'todos los idiomas');
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: tm, idioma: 'de' }), null);
  assert.equal(precioFila({ fuente: 'tcgplayer', tcgplayer: tp, dolar: 950, acabado: 'Holo', idioma: 'de' }).clp, 6200);
  /* portugués: su propio mercado si TCGmatch lo trae; si no, el general (no el inglés) */
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: { ...tm, pt: { mercado: 1290 } }, idioma: 'pt' }).clp, 1300);
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: { ...tm, pt: { mercado: 1290 } }, idioma: 'pt' }).detalle, 'portugués');
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: { ...tm, pt: null }, idioma: 'pt' }).detalle, 'todos los idiomas');
  assert.equal(precioFila({ fuente: 'tcgplayer', tcgplayer: tp, dolar: 950, acabado: 'Holo' }).clp, 6200);   // 6,51 × 950
  assert.equal(precioFila({ fuente: 'tcgplayer', tcgplayer: tp, acabado: 'Holo' }), null);   // sin dólar no hay precio
  assert.equal(precioFila({ fuente: 'tcgmatch', tcgmatch: null }), null);
});

test('elige la carta de la búsqueda de TCGmatch por número, set y versión', () => {
  const R = [
    { id: '343037', nombre: 'Mega Rayquaza ex', set: 'ME06: Delta Reign', numero: '#084/103' },
    { id: '344604', nombre: 'Mega Rayquaza ex - 138/103', set: 'ME06: Delta Reign', numero: '#138/103' },
    { id: '1', nombre: 'Exeggcute', set: 'SV: Prismatic Evolutions', numero: '#001/131' },
    { id: '2', nombre: 'Exeggcute (Poke Ball Pattern)', set: 'SV: Prismatic Evolutions', numero: '#001/131' },
    { id: '3', nombre: 'Umbreon ex - 060/131 (Prismatic Evolutions Stamp)', set: 'Miscellaneous Cards & Products', numero: '#060/131' },
    { id: '4', nombre: 'Umbreon ex', set: 'SV: Prismatic Evolutions', numero: '#060/131' },
  ];
  assert.equal(elegirTcgmatch(R, { n: 'Mega Rayquaza ex', s: 'Delta Reign', num: '138', a: 'Holo' }), 344604);
  assert.equal(elegirTcgmatch(R, { n: 'Exeggcute', s: 'Prismatic Evolutions', num: '001', a: 'Normal' }), 1);
  assert.equal(elegirTcgmatch(R, { n: 'Exeggcute', s: 'Prismatic Evolutions', num: '1', a: 'Reverse Poké Ball' }), 2);
  assert.equal(elegirTcgmatch(R, { n: 'Umbreon ex', s: 'Prismatic Evolutions', num: '060', a: 'Holo' }), 4);
  assert.equal(elegirTcgmatch(R, { n: 'Mega Rayquaza ex', s: 'Delta Reign', num: '200' }), null);   // sin número igual, ninguna
  assert.equal(numeroCarta('#TG01/TG30'), 'tg1'); assert.equal(numeroCarta('SWSH001'), 'swsh1');
});

test('la API consulta una vez, guarda 24 horas y respeta el origen', async () => {
  const pedidos = [];
  let t = 1_000_000;
  const traer = async url => { pedidos.push(url);
    const ok = body => ({ ok: true, status: 200, json: async () => body, text: async () => body });
    if (url.includes('mindicador')) return ok({ serie: [{ fecha: '2026-12-17T03:00:00.000Z', valor: 950 }] });
    if (url.includes('api.tcgdex.net')) return ok(ficha);
    if (url.includes('tcgmatch.cl/producto/catalogo/232714')) return ok(html);
    return { ok: false, status: 404 };
  };
  const dir = await mkdtemp(path.join(tmpdir(), 'precios-'));
  const buscadas = [];
  const buscador = { encontrar: async c => { buscadas.push(c); return c.n === 'Umbreon ex' ? 232714 : null; }, cerrar: async () => {} };
  const api = crearPreciosApi({ directorio: pathToFileURL(dir + path.sep), traer, pausa: 0, ahora: () => t, buscador });
  const srv = http.createServer(async (req, res) => { if (!await api(req, res)) res.writeHead(404).end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port, origen = `http://127.0.0.1:${port}`;
  const post = (body, origin = origen) => fetch(origen + '/api/precios', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ cartas: [{ id: 'sv08.5-060' }] }, 'https://otro.cl')).status, 403);
    let r = await (await post({ cartas: [{ id: 'sv08.5-060', tm: 'https://tcgmatch.cl/producto/catalogo/232714' }, { id: 'sv08-057' }] })).json();
    assert.equal(r.dolar.valor, 950);
    assert.equal(r.cartas['sv08.5-060'].tm.es.mercado, 1675);
    assert.equal(r.cartas['sv08.5-060'].tp.holofoil, 6.51);
    assert.equal(r.cartas['sv08-057'].tmId, null);
    assert.equal(pedidos.filter(u => u.includes('tcgmatch')).length, 1);
    /* el vínculo queda guardado: la próxima vez basta el id de TCGdex, y dentro de 24 h no se vuelve a pedir nada */
    r = await (await post({ cartas: [{ id: 'sv08.5-060' }] })).json();
    assert.equal(r.cartas['sv08.5-060'].tmId, 232714);
    assert.equal(pedidos.length, 4);
    t += 25 * 3600e3;
    await post({ cartas: [{ id: 'sv08.5-060' }] });
    assert.equal(pedidos.filter(u => u.includes('tcgmatch')).length, 2);
    assert.ok(JSON.parse(await readFile(path.join(dir, 'cache.json'), 'utf8')).vinc['sv08.5-060']);
    assert.equal((await post({ cartas: [{ id: 'sv08.5-060', tm: 'https://tcgplayer.com/x' }] })).status, 400);
    assert.equal(pedidos.some(u => u.includes('api.tcgmatch.cl')), false);
    /* sin enlace: la carta se busca sola en TCGmatch y el vínculo queda guardado; si no aparece, no se reintenta en 24 h */
    r = await (await post({ cartas: [{ id: 'sv08.5-061', n: 'Umbreon ex', s: 'Prismatic Evolutions', num: '060', a: 'Holo' }, { id: 'sv08-058', n: 'Nadie', num: '1' }] })).json();
    assert.equal(r.cartas['sv08.5-061'].tmId, 232714);
    assert.equal(r.cartas['sv08.5-061'].tm.en.mercado, 2105);
    assert.match(r.cartas['sv08-058'].errores[0], /no se encontró Nadie/);
    await post({ cartas: [{ id: 'sv08.5-061', n: 'Umbreon ex', num: '060' }, { id: 'sv08-058', n: 'Nadie', num: '1' }] });
    assert.equal(buscadas.length, 2);
  } finally { srv.close(); }
});

test('el PDF de la carpeta tiene una hoja por imagen y su índice apunta bien', async () => {
  const { armarPdf } = await import('../web/ventapdf.js');
  const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]);
  const pdf = armarPdf([{ jpeg, w: 10, h: 14 }, { jpeg, w: 10, h: 14 }], 'Venta de Ñuñoa');
  const t = Buffer.from(pdf).toString('latin1');
  assert.ok(t.startsWith('%PDF-1.4'));
  assert.match(t, /\/Count 2 /);
  const xref = +t.match(/startxref\n(\d+)/)[1];
  assert.equal(t.slice(xref, xref + 4), 'xref');
  /* cada entrada del índice apunta a su objeto */
  const entradas = t.slice(xref).split('\n').slice(3, 3 + 9).map(l => +l.slice(0, 10));
  entradas.forEach((o, i) => assert.equal(t.slice(o, o + String(i + 1).length + 6), `${i + 1} 0 obj`));
  assert.ok(t.includes('/Title <FEFF00560065006E00740061')); assert.ok(t.includes('00D1007500F1006F0061>'));   // «Venta… Ñuñoa» en UTF-16
});

test('PDF: el QR de cada hoja lleva a QR_DESTINO', async () => {
  const { modulosQr, QR_DESTINO } = await import('../web/ventapdf.js');
  assert.equal(QR_DESTINO, 'https://byepass.cl');
  const m = modulosQr(QR_DESTINO);
  assert.equal(m.length, 25); assert.ok(m.every(f => f.length === 25));   // versión 2, nivel M
  /* los tres patrones de búsqueda (esquinas) tienen el borde negro de 7×7 */
  for (const [f, c] of [[0, 0], [0, 18], [18, 0]]) for (let i = 0; i < 7; i++) {
    assert.ok(m[f][c + i] && m[f + 6][c + i] && m[f + i][c] && m[f + i][c + 6]);
  }
});
