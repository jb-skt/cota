/* COTA · los partes de Formigal-Panticosa y Cerler (Aramón), leídos al momento
 * (función de Vercel).
 *
 * `parte.json` se escribe con la previsión, unas cinco veces al día: entre dos
 * actualizaciones la estación abre y cierra remontes y COTA no se enteraba.
 * Javier, 2026-12-27: el estado de cada estación, nunca con más de 5 minutos.
 * Los plazos están en parte-atudem.mjs → GUARDA_S.
 *
 * Las dos estaciones van juntas y sin parámetros, para que todos los
 * visitantes compartan la misma copia. Si una página falla sale la otra.
 *
 * El lector es el de cota/parte_aramon.py, regla por regla; los compara
 * tests/parte_aramon_vivo.test.mjs con la misma página guardada. El candado es
 * el de cota/registro.py → aramon_parte: con la fuente PENDIENTE, parte.json lo
 * dice y la web no llama aquí.
 */
import { GUARDA_S, GUARDA_FALLO_S, responde, texto } from './parte-atudem.mjs';

export const PAGINAS = {
  'formigal-panticosa': ['https://www.aramon.com/formigal-panticosa/partes/parteNieve',
                         'Parte de nieve de Formigal-Panticosa (Aramón)'],
  cerler: ['https://www.aramon.com/cerler/partes/parteNieve', 'Parte de nieve de Cerler (Aramón)'],
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre',
               'noviembre', 'diciembre'];
const CIFRAS = { 'remontes abiertos': 'remontes', 'kilómetros esquiables': 'km', 'pistas abiertas': 'pistas',
                 temperatura: 'temperatura_c', 'espesor de nieve': 'espesor_cm' };

const numero = t => {
  const n = t.replaceAll(',', '.').trim();
  return /^-?(\d+\.?\d*|\.\d+)$/.test(n) ? Number(n) : null;
};
/** «12/40» → [12, 40]. Vacío o sin barra: null. */
function par(t) {
  const m = /^\s*(-?[\d.,]+)\s*\/\s*(-?[\d.,]+)\s*$/.exec(t);
  const p = m && [numero(m[1]), numero(m[2])];
  return p && p[0] != null && p[1] != null ? p : null;
}

/** «Emitido a las 13:32 h del 26 de noviembre de 2026» → «2026-11-26T13:32». */
function emitido(t) {
  const m = /Emitido a las (\d{1,2}):(\d{2})\s*h del (\d{1,2}) de ([a-záéíóú]+) de (\d{4})/i.exec(t);
  const mes = m ? MESES.indexOf(m[4].toLowerCase()) + 1 : 0;
  const dos = n => String(n).padStart(2, '0');
  return mes ? `${m[5]}-${dos(mes)}-${dos(m[3])}T${dos(m[1])}:${m[2]}` : null;
}

/** Del HTML al parte, con las claves de parte.json. Sin hora de emisión, null:
 *  la página ha cambiado y no se inventa nada. */
export function lee(html, estacion, ahora = new Date()) {
  const hora = emitido(texto(html));
  if (!hora) return null;
  // El párrafo DENTRO del bloque de etiquetas, que abierta suele ir vacío.
  const tag = /class="intro-page__tags"[^>]*>(?:(?!<\/div>)[\s\S])*?<p[^>]*>([\s\S]*?)<\/p>/.exec(html);
  const aviso = tag ? texto(tag[1]) : null;
  const fuerte = tag && /<strong>([\s\S]*?)<\/strong>/.exec(tag[1]);
  const rotulo = fuerte ? texto(fuerte[1]) : aviso;
  const r = (rotulo || '').toLowerCase();

  const crudo = {}, cifras = {};
  const franja = /class="item-stats__value">([\s\S]*?)<\/p>[\s\S]*?class="item-stats__label">([\s\S]*?)<\/p>/g;
  for (const [, valor, etiqueta] of html.matchAll(franja)) {
    const k = CIFRAS[texto(etiqueta).toLowerCase()];
    if (k && !(k in crudo)) crudo[k] = texto(valor);
  }
  for (const [k, v] of Object.entries(crudo)) {
    const p = par(v);
    cifras[k] = k === 'temperatura_c' ? numero(v)
      : k === 'espesor_cm' ? p && { min: p[0], max: p[1] }
      : v.includes('/') ? p && { abiertos: p[0], total: p[1] } : numero(v);
  }
  const [url, fuente] = PAGINAS[estacion];
  return { estado: 'ok', fuente, url, consultado_en: ahora.toISOString().replace(/\.\d+Z$/, 'Z'), emitido: hora,
           abierta: r.includes('cerrad') ? false : r.includes('abiert') ? true : null, rotulo, aviso, cifras, crudo };
}

async function pide(estacion) {
  const r = await fetch(PAGINAS[estacion][0], { headers: { 'User-Agent': 'COTA/1.0' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Aramón responde ${r.status}`);
  const parte = lee(await r.text(), estacion);
  if (!parte) throw new Error('La página de Aramón ha cambiado su forma.');
  return parte;
}

export async function GET(req) {
  if (new URL(req.url, 'https://cotameteo.es').search) return responde({ error: 'Sin parámetros.' }, 400, 86400);
  const ids = Object.keys(PAGINAS), estaciones = {}, errores = {};
  (await Promise.allSettled(ids.map(pide))).forEach((x, i) => {
    if (x.status === 'fulfilled') estaciones[ids[i]] = x.value;
    else errores[ids[i]] = x.reason.message;
  });
  // Con algún fallo se guarda menos: se reintenta antes, pero sin insistir.
  const falla = Object.keys(errores).length > 0;
  return responde({ estaciones, ...(falla && { errores }) }, Object.keys(estaciones).length ? 200 : 502,
                  falla ? GUARDA_FALLO_S : GUARDA_S);
}
