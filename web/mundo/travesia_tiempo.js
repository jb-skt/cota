/* COTA · tiempo y sol fuera de la estación (Travesía y Planifica tu travesía).
 *
 * Sin DOM y sin estado: cada función recibe la previsión (prevision.json)
 * que necesita. Lo usan travesia.js (cimas y caras) y travesia_ruta.js (la
 * ruta por paradas), para que las dos páginas digan lo mismo del mismo sitio.
 *
 *   · aAltitud: una variable del punto COTA más cercano llevada a otra
 *     altitud con el gradiente de sus tres cotas. ESTIMADO.
 *   · solDelDia: sol, sombra o noche cada 15 min con el horizonte real.
 *   · indicioViento: nieve con viento y una cara a sotavento. Indicio, no
 *     evaluación: COTA no evalúa el riesgo de aludes.
 *   · pideBoletin: el boletín de aludes del ICGC, en directo.
 */

import { posicionSolar } from './meteo.js';
import { instanteDe } from './datos.js';

export const SOL_DESDE = 6 * 60, SOL_HASTA = 21 * 60, SOL_PASO = 15;
const hhmm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

/* ------------------------------------------------------------------- sol */

export function horizonteEn(h, az) {
  const n = h.length, p = az / 360 * n;
  const i0 = Math.floor(p) % n, i1 = (i0 + 1) % n, f = p - Math.floor(p);
  return h[i0] * (1 - f) + h[i1] * f;
}

/** Sol, sombra o noche en un punto (lat, lon, pend, ori, horizonte), cada
 *  15 min de SOL_DESDE a SOL_HASTA. */
export function solDelDia(m, dia) {
  const out = [];
  const R = Math.PI / 180;
  for (let t = SOL_DESDE; t < SOL_HASTA; t += SOL_PASO) {
    const f = instanteDe(`${dia}T${hhmm(t).padStart(5, '0')}`);
    const { altitud: alt, azimut: az } = posicionSolar(f, m.lat, m.lon);
    if (alt <= 0) { out.push('noche'); continue; }
    const ci = Math.sin(alt * R) * Math.cos(m.pend * R) +
               Math.cos(alt * R) * Math.sin(m.pend * R) * Math.cos((az - m.ori) * R);
    out.push(alt > horizonteEn(m.horizonte, az) && ci > 0 ? 'sol' : 'sombra');
  }
  return out;
}

/** Primera y última hora de sol de una serie. */
export function tramoSol(serie) {
  const i0 = serie.indexOf('sol'), i1 = serie.lastIndexOf('sol');
  return i0 < 0 ? null : [SOL_DESDE + i0 * SOL_PASO, SOL_DESDE + (i1 + 1) * SOL_PASO];
}

/* ---------------------------------------------------------------- tiempo */

/** Valor de una variable a una altitud, con las tres cotas del sector del
 *  punto más cercano: interpola entre ellas y, fuera, prolonga el gradiente
 *  de las dos más próximas (acotado a ±1,2 °C/100 m). ESTIMADO. */
export function aAltitud(sector, variable, i, z, { prolonga = true } = {}) {
  const cotas = ['baja', 'media', 'alta'].map(k => sector.cotas[k]).filter(c => c.series[variable]?.[i] != null);
  if (!cotas.length) return null;
  cotas.sort((a, b) => a.m - b.m);
  const v = c => c.series[variable][i];
  if (cotas.length === 1) return v(cotas[0]);
  let a = cotas[0], b = cotas[1];
  if (z >= cotas.at(-1).m) { a = cotas.at(-2); b = cotas.at(-1); if (!prolonga) return v(b); }
  else if (z > cotas[1].m && cotas.length > 2) { a = cotas[1]; b = cotas[2]; }
  else if (z <= cotas[0].m && !prolonga) return v(cotas[0]);
  let g = (v(b) - v(a)) / (b.m - a.m);
  if (variable === 'temperatura') g = Math.max(-0.012, Math.min(0.012, g));
  return v(a) + g * (z - a.m);
}

/** Indicio de placas: nieve con viento fuerte en las horas previstas hasta
 *  `hasta` (por defecto, el final del día elegido), y la orientación a
 *  sotavento de ese viento. */
export function indicioViento(prev, orientacion, sector, dia, hasta = null) {
  const fin = hasta ?? prev.horas.findLastIndex(h => h.startsWith(dia));
  let peor = null;
  for (let i = 0; i <= fin; i++) {
    const s = sector.cotas.alta.series;
    const pr = s.precipitacion?.[i] ?? 0, fase = s.fase?.[i], v = Math.max(s.viento?.[i] ?? 0, (s.rachas?.[i] ?? 0) * 0.7);
    if (pr > 0.1 && fase === 'nieve' && v >= 30 && s.direccion?.[i] != null) {
      if (!peor || v > peor.v) peor = { v, dir: s.direccion[i], i };
    }
  }
  if (!peor) return null;
  const sotavento = (peor.dir + 180) % 360;
  const dif = Math.abs(((orientacion - sotavento + 540) % 360) - 180);
  return dif <= 67 ? peor : null;
}

/** El punto del motor COTA más cercano: su sector da el tiempo. */
export function puntoCercano(prev, lat, lon) {
  let mejor = null;
  for (const [sid, s] of Object.entries(prev?.sectores || {})) {
    for (const c of Object.values(s.cotas)) {
      const km = Math.hypot((c.lat - lat) * 111.32, (c.lon - lon) * 111.32 * Math.cos(lat * Math.PI / 180));
      if (!mejor || km < mejor.km) mejor = { sector: sid, ref: c.ref, km: Math.round(km * 10) / 10 };
    }
  }
  return mejor;
}

/* ------------------------------------------------- boletín oficial (ICGC) */

/** El boletín global del ICGC de hoy: { zonas, pedido } o { error: true }. */
export async function pideBoletin() {
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  try {
    const r = await fetch(`https://bpa.icgc.cat/api/apiext/butlletiglobal?values=${hoy};1`);
    return { zonas: await r.json(), pedido: hoy };
  } catch {
    return { error: true };
  }
}
