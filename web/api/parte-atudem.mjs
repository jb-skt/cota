/* COTA · el parte resumido de ATUDEM, leído al momento (función de Vercel).
 *
 * `parte_atudem.json` se escribe con la previsión, cinco veces al día: entre
 * la de las 12:40 y la de las 18:10 la estación abre remontes y COTA seguía
 * con las cifras del mediodía (el 2026-12-21 a las 16:37, 49 pistas y 74 km
 * en COTA; 54 y 78 en ATUDEM y en la web de Baqueira). Esta función lee la
 * misma página y la portada se queda con el parte más reciente de los dos
 * (mundo/parte.js → parteAlDia).
 *
 * La respuesta lleva todas las estaciones y la guarda la red de Vercel
 * (GUARDA_S), la pida quien la pida. Por eso no admite parámetros, que se
 * saltarían esa copia.
 *
 * El lector es el de cota/parte_atudem.py, regla por regla; los compara
 * tests/parte_vivo.test.mjs con la misma página guardada. El candado es el de
 * cota/registro.py → atudem_parte: con la fuente PENDIENTE, parte_atudem.json
 * lo dice y la portada no llama aquí.
 */
/** Cuánto guarda Vercel cada lectura. Javier, 2026-12-27: el estado de cada
 *  estación, nunca con más de 5 minutos. 3 de copia y 1 entre dos consultas de
 *  la web (mundo/parte.js → CADA_MS) son 4, y queda 1 de margen para lo que
 *  tarde la fuente. Sin `stale-while-revalidate`: serviría una copia caducada
 *  al primero que llega después de un rato sin visitas. */
export const GUARDA_S = 180;
export const GUARDA_FALLO_S = 60;

const URL_ATUDEM = 'https://www.atudem.es/20151009/Partes-nieve.aspx';
const CITA = 'Parte de nieve de ATUDEM';
const ESTACIONES = {
  'baqueira-beret': 'Baqueira Beret',
  'astun-candanchu': 'Astún - Candanchú',
  'sierra-nevada': 'Sierra Nevada',
};

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í',
                    oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó',
                    Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü' };
export const texto = f => f.replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&([a-z]+);/gi, (t, n) => ENTIDADES[n] ?? t)
  .replace(/\s+/g, ' ').trim();
const numero = t => (/^-?\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null);
const clave = n => n.replace(/\(.*?\)/g, ' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
// Baqueira manda el tipo de nieve en inglés: las palabras de cota/parte.py →
// _TIPO_NIEVE (las compara la prueba). Lo desconocido se deja tal cual.
export const TIPO_NIEVE = { powder: 'polvo', fresh: 'reciente', hard: 'dura', packed: 'compactada', spring: 'primavera',
                            wet: 'húmeda', crust: 'costra', windblown: 'venteada', icy: 'helada', ice: 'helada',
                            artificial: 'producida' };
const calidad = t => (!t || ['n-a', 'n/a', '-'].includes(t.toLowerCase()) ? null
  : t.toLowerCase().split('-').map(p => p.trim()).filter(Boolean).map(p => TIPO_NIEVE[p] ?? p).join(', '));

function filas(html) {
  const salida = {};
  const fila = /<tr>\s*<td>\s*<b>\s*<div id="ficha_img_estado"[^>]*title="([^"]*)"[^>]*>\s*<\/div>([\s\S]*?)<\/b>\s*<\/td>([\s\S]*?)<\/tr>/g;
  for (const [, titulo, nombre, resto] of html.matchAll(fila)) {
    const c = [...resto.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => texto(m[1]));
    if (c.length < 10) continue;
    const n = texto(nombre);
    salida[clave(n)] = { nombre: n.replace(/\s*\([^)]*\)\s*$/, ''), titulo: titulo.trim().toLowerCase(), c };
  }
  return salida;
}

const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit',
                                                day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** La hora a la que ATUDEM rehace su página, varias veces al día: no es la del
 *  parte de cada estación, que no la da (`hora_propia: false`). Va sin fecha: la del día de la lectura, o la víspera si
 *  esa hora aún no ha llegado. */
function emitido(html, ahora) {
  const m = /Última actualización\s*(\d{1,2}):(\d{2})/.exec(html);
  if (!m) return null;
  const p = Object.fromEntries(FMT.formatToParts(ahora).map(x => [x.type, x.value]));
  const dia = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  if (+m[1] * 60 + +m[2] > +p.hour * 60 + +p.minute + 5) dia.setUTCDate(dia.getUTCDate() - 1);
  return `${dia.toISOString().slice(0, 10)}T${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Del HTML al parte de cada estación, con las claves de parte_atudem.json.
 *  La que no esté en la tabla no sale; sin hora, ninguna: nunca se inventa. */
export function lee(html, ahora = new Date()) {
  const hora = emitido(html, ahora);
  if (!hora) return {};
  const f = filas(html), salida = {};
  for (const [id, nombre] of Object.entries(ESTACIONES)) {
    const x = f[clave(nombre)];
    if (!x) continue;
    const abierta = x.titulo.startsWith('abiert') ? true : x.titulo.startsWith('cerrad') ? false : null;
    const n = x.c.slice(0, 8).map(numero);
    salida[id] = {
      estado: 'ok', fuente: CITA, url: URL_ATUDEM, consultado_en: ahora.toISOString().replace(/\.\d+Z$/, 'Z'),
      emitido: hora, hora_propia: false, abierta,
      rotulo: abierta ? 'Estación abierta' : abierta === false ? 'Estación cerrada' : null,
      aviso: x.c[9] || null,
      cifras: { remontes: n[0], pistas: n[2], km: n[4], temperatura_c: null,
                espesor_cm: { min: n[6], max: n[7] }, calidad: calidad(x.c[8]) },
      totales: { remontes: n[1], pistas: n[3], km: n[5] },
      fila: x.nombre,
    };
  }
  return salida;
}

export const responde = (cuerpo, status, guarda) => new Response(JSON.stringify(cuerpo), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8',
                     'Cache-Control': `public, max-age=0, must-revalidate, s-maxage=${guarda}` },
});

export async function GET(req) {
  if (new URL(req.url, 'https://cotameteo.es').search) return responde({ error: 'Sin parámetros.' }, 400, 86400);
  try {
    const r = await fetch(URL_ATUDEM, { headers: { 'User-Agent': 'COTA/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`ATUDEM responde ${r.status}`);
    const estaciones = lee(await r.text());
    if (!Object.keys(estaciones).length) throw new Error('La página de ATUDEM ha cambiado su forma.');
    return responde({ estaciones }, 200, GUARDA_S);
  } catch (e) {
    // El fallo también se guarda un rato: si ATUDEM está caída, no se insiste.
    return responde({ error: e.message }, 502, GUARDA_FALLO_S);
  }
}
