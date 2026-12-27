/* COTA · el día en la estación y las próximas horas.
 *
 * Lo que un esquiador busca al entrar, por orden: qué tal está hoy, cuándo
 * conviene subir y qué va a pasar en su cota. Todo sale de normaliza(), el
 * mismo estado que dibuja el panorama y rellena las fichas: si aquí pone
 * «niebla a las 10 h», el valle sale con niebla a las 10 h.
 *
 * La valoración «buena / regular / mala» es una CONVENCIÓN de COTA, no el
 * parte de la estación, y así se rotula en pantalla. Sus umbrales están
 * aquí abajo y en ningún otro sitio.
 */

import { iconoCota, iconoLineal, pestanasDia } from './ui.js';
import { sensacionTermica, vientoEnCristiano } from './meteo.js';
import { pastilla, iconoEstado, cuandoParte } from './parte.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// es-ES no agrupa los números de cuatro cifras: el punto se pone a mano.
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const grados = t => (t == null ? '—' : `${Math.round(t)}°`);
/** Sensación térmica en una celda. Destacada (cifra en negrita, no sólo
 *  color) cuando el viento la baja 3 °C o más, o cuando pasa de −15 °C. */
export const sensHTML = (s, t) => (s == null ? '<span class="pv-nada" title="Sin datos">—<span class="mu-oculto">sin datos</span></span>'
  : `<span class="pv-sens${s <= -15 ? ' is-muyfria' : t != null && t - s >= 3 ? ' is-fria' : ''}">${grados(s)}</span>`);
const FILA_SENS = 'Sensación <small>°C, por el viento</small>';

/** Horas de esquí que se valoran: de 9 a 17 h. Es el día útil de una
 *  estación del Pirineo; no es el horario oficial de Baqueira. */
export const DIA_ESQUI = { desde: 9, hasta: 17 };

/* ------------------------------------------------------------ calendario */

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «2026-10-15T14:00» en sus partes, sin pasar por Date: es hora de pared
 *  de Madrid y Date la reinterpretaría en la zona del navegador. Se pide
 *  miles de veces por pintado con las mismas horas: se guarda (congelado,
 *  para que nadie lo cambie por error). */
const PARTES = new Map();
export function partes(iso) {
  let r = PARTES.get(iso);
  if (!r) {
    const [f, h] = iso.split('T');
    const [y, m, d] = f.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    r = Object.freeze({ fecha: f, hora: Number(h.slice(0, 2)), dia: d, mes: m,
                        corto: DIAS[dow], largo: DIAS_LARGOS[dow] });
    PARTES.set(iso, r);
  }
  return r;
}

const hh = h => `${String(h).padStart(2, '0')} h`;

export function nombreDia(fecha, hoy) {
  const p = partes(`${fecha}T00:00`);
  const d0 = Date.UTC(...hoy.split('-').map((v, k) => (k === 1 ? v - 1 : +v)));
  const d1 = Date.UTC(...fecha.split('-').map((v, k) => (k === 1 ? v - 1 : +v)));
  const dif = Math.round((d1 - d0) / 864e5);
  if (dif === 0) return { corto: 'Hoy', largo: 'hoy' };
  if (dif === 1) return { corto: 'Mañana', largo: 'mañana' };
  if (dif === -1) return { corto: 'Ayer', largo: 'ayer' };
  return { corto: `${p.corto} ${p.dia}`, largo: `el ${p.largo} ${p.dia}` };
}

/* ------------------------------------------------------------ valoración */

export const NIVELES = [
  { id: 'buena', texto: 'Buena', simbolo: '●' },
  { id: 'regular', texto: 'Regular', simbolo: '▲' },
  { id: 'mala', texto: 'Mala', simbolo: '✕' },
];

/* Puntuación de esquí por el TIEMPO, de 0 a 100 (v1, 2026-11-15).
 *
 * Todos los pesos y umbrales están aquí. Es una convención de COTA, inicial y
 * SIN CALIBRAR: no hay con qué contrastarla todavía (la XEMA mide el tiempo,
 * no cómo se esquía; hará falta el parte y lo que digan esquiadores). No es
 * una probabilidad ni una precisión.
 *
 * Cada dimensión da una nota de 0 a 100 por tramos rectos entre los puntos de
 * su tabla. El tiempo de una cota es
 *     tiempo = MANDA_PEOR · peor + (1 − MANDA_PEOR) · media ponderada
 * porque un solo factor malo estropea la bajada aunque los demás acompañen
 * (con lluvia da igual que no haga viento). Sin dato, una dimensión vale
 * SIN_DATO (50): ni buena ni mala, y la nota total no pasa de TOPE_SIN_DATO.
 * Nada se cuenta dos veces: el frío es la temperatura del aire, no la
 * sensación (que ya lleva el viento); la niebla va en visibilidad y no en
 * nubosidad; el sol entra por el estado de la nieve (condiciones.js). */
export const PUNTUACION = {
  MANDA_PEOR: 0.75,
  SIN_DATO: 50,
  TOPE_SIN_DATO: 60,
  PESOS: { viento: 0.35, visibilidad: 0.30, precipitacion: 0.25, temperatura: 0.10 },
  // km/h de viento efectivo (el mayor entre el medio y el 72 % de la racha,
  // la misma regla de vientoEnCristiano): 40 es «viento fuerte», 60 «ventisca».
  VIENTO: [[0, 100], [15, 100], [25, 88], [40, 62], [60, 12], [80, 0]],
  // metros de visibilidad: 200 es «niebla densa», 1.200 es estar en la nube.
  VISIBILIDAD: [[0, 0], [200, 10], [1200, 42], [5000, 78], [15000, 100]],
  EN_NUBE_MAX: 45,                 // dentro de la nube, por buena que sea la cifra
  LUZ_PLANA: 8,                    // cubierto sin niebla: el relieve se lee peor
  // mm/h según lo que cae
  NIEVE: [[0, 100], [0.05, 78], [0.5, 66], [1.5, 50], [4, 30]],
  AGUANIEVE: [[0, 100], [0.05, 55], [0.5, 22], [2, 5]],
  LLUVIA: [[0, 100], [0.05, 50], [0.5, 10], [2, 0]],
  // °C del aire
  TEMPERATURA: [[-28, 0], [-22, 25], [-14, 72], [-8, 100], [40, 100]],
  // La nieve multiplica la nota del tiempo: con la peor nieve queda este
  // tanto; sin estado de nieve vale NIEVE_SIN_DATO (ni buena ni mala).
  NIEVE_SUELO: 0.3,
  NIEVE_SIN_DATO: 50,
};

/** La puntuación de esquí: la nota del tiempo (0–100) por lo que deja la
 *  nieve (0–100, null = sin dato). Es la única fórmula: la usan el ranking
 *  por sector y cota (condiciones.js) y la nota media de un plan (ruta.js).
 *  Con mal tiempo no se esquía bien por buena que esté la nieve: multiplica,
 *  no suma. */
export function puntosEsqui(tiempo, nieve) {
  const P = PUNTUACION;
  const p = tiempo * (P.NIEVE_SUELO + (1 - P.NIEVE_SUELO) * (nieve ?? P.NIEVE_SIN_DATO) / 100);
  return Math.max(0, Math.min(100, nieve == null ? Math.min(p, P.TOPE_SIN_DATO) : p));
}

/** Nota por tramos rectos sobre una tabla [[x, nota], …] ordenada por x. */
export function tramos(tabla, x) {
  if (x <= tabla[0][0]) return tabla[0][1];
  for (let k = 1; k < tabla.length; k++) {
    const [x0, y0] = tabla[k - 1], [x1, y1] = tabla[k];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return tabla.at(-1)[1];
}

/** Las cuatro notas del tiempo de una cota (null = sin dato) y la total. */
export function puntuaTiempo(c) {
  const P = PUNTUACION;
  const hayViento = c.viento != null || c.rachas != null;
  const viento = hayViento ? tramos(P.VIENTO, Math.max(c.viento ?? 0, (c.rachas ?? 0) * 0.72)) : null;
  let visibilidad = c.visibilidad != null ? tramos(P.VISIBILIDAD, c.visibilidad) : c.enNube ? P.EN_NUBE_MAX : null;
  if (visibilidad != null) {
    if (c.enNube) visibilidad = Math.min(visibilidad, P.EN_NUBE_MAX);
    else if ((c.nubosidad ?? 0) >= 90) visibilidad = Math.max(0, visibilidad - P.LUZ_PLANA);
  }
  const mm = c.precipitacion;
  const precipitacion = mm == null ? null
    : c.tipoPrecip === 'lluvia' ? tramos(P.LLUVIA, mm)
    : c.tipoPrecip === 'aguanieve' ? tramos(P.AGUANIEVE, mm)
    : c.tipoPrecip === 'nieve' ? tramos(P.NIEVE, mm) : 100;
  const temperatura = c.temperatura != null ? tramos(P.TEMPERATURA, c.temperatura) : null;
  const comp = { viento, visibilidad, precipitacion, temperatura };
  let media = 0, peor = 100, faltan = 0;
  for (const [k, w] of Object.entries(P.PESOS)) {
    const v = comp[k] ?? P.SIN_DATO;
    if (comp[k] == null) faltan++;
    media += w * v;
    peor = Math.min(peor, v);
  }
  let puntos = P.MANDA_PEOR * peor + (1 - P.MANDA_PEOR) * media;
  if (faltan) puntos = Math.min(puntos, P.TOPE_SIN_DATO);
  return { puntos, componentes: comp, faltan };
}

/** Cómo está una cota para esquiar, siempre con su motivo. Además del nivel
 *  de siempre (0 sin condicionantes, 1, 2), la nota del tiempo de 0 a 100 y
 *  sus cuatro componentes (puntuaTiempo). */
export function valoraCota(c) {
  let nivel = 0, motivo = null;
  const pon = (n, m) => { if (n > nivel || (n === nivel && !motivo)) { nivel = n; motivo = m; } };
  const p = c.precipitacion ?? 0;
  if (c.tipoPrecip === 'lluvia') pon(p >= 0.5 ? 2 : 1, p >= 0.5 ? 'lluvia' : 'llovizna');
  if (c.tipoPrecip === 'aguanieve') pon(p >= 0.5 ? 2 : 1, 'aguanieve');
  if (c.tipoPrecip === 'nieve') pon(1, p >= 1.5 ? 'nevando fuerte' : 'nevando');
  if (!c.viento_cat.esquiable) pon(2, 'viento muy fuerte');
  else if (c.viento_cat.id === 'fuerte') pon(1, 'viento fuerte');
  if ((c.visibilidad ?? Infinity) < 200) pon(2, 'niebla densa');
  else if (c.enNube) pon(1, 'niebla');
  return { nivel, motivo, ...puntuaTiempo(c) };
}

/** Un sector se esquía en sus cotas media y alta: manda la peor de las dos. */
export function valoraSector(sec) {
  const a = valoraCota(sec.cotas.alta), m = valoraCota(sec.cotas.media);
  return a.nivel >= m.nivel ? a : m;
}

/** La valoración interna (El día, Previsión y
 *  Semana): la del tiempo (valoraCota o valoraSector) y, encima, la nieve
 *  acumulada de sueloDelDia: sin nieve, ✕; con poca, como mucho ▲. «Sin
 *  datos» de nieve no la cambia: no es «sin nieve». */
export function seEsquia(v, suelo) {
  if (!v) return null;
  if (suelo?.estado === 'sin_nieve') return { nivel: 2, motivo: 'sin nieve acumulada' };
  if (suelo?.estado === 'poca' && v.nivel < 1) return { nivel: 1, motivo: 'poca nieve acumulada' };
  return v;
}

/** La pastilla del condicionante: icono y texto, sin color de estado. */
// Se presenta el CONDICIONANTE, no un veredicto: sin semáforo ni nota de
// calidad, el factor concreto (viento, niebla, nieve…) con su icono neutro.
export const chipEsquia = v => `<span class="pv-chip pv-chip--fac" title="${esc(factor(v).texto)}">${marcaFactor(v)}<span class="mu-oculto">${esc(factor(v).texto)}</span></span>`;

const FAMILIA_ICONO = { 'viento fuerte': 'viento', 'viento muy fuerte': 'viento', niebla: 'ojo', 'niebla densa': 'ojo',
  nevando: 'nieve', 'nevando fuerte': 'nieve', lluvia: 'gota', llovizna: 'gota', aguanieve: 'gota',
  'frío intenso': 'termo', 'sin nieve acumulada': 'nieve', 'poca nieve acumulada': 'nieve' };

const SIN_NADA = 'Sin viento fuerte, niebla, lluvia ni nieve';

/** El condicionante de una valoración, en palabras: «Viento fuerte»,
 *  «Sin viento fuerte, niebla, lluvia ni nieve» o «Sin datos». */
export function factor(v) {
  if (!v) return { id: 'nada', texto: 'Sin datos' };
  if (!v.motivo) return { id: 'nada', texto: SIN_NADA };
  return { id: FAMILIA_ICONO[v.motivo] || 'nada', texto: v.motivo[0].toUpperCase() + v.motivo.slice(1) };
}

/** Icono neutro del condicionante (los del libro, §05), o un guion. */
export const marcaFactor = v => {
  const f = factor(v);
  return `<i class="pv-fac pv-fac--${f.id}" aria-hidden="true">${IC[f.id] || '–'}</i>`;
};

/** La estación entera: el nivel que alcanzan al menos tres de los cuatro
 *  sectores. Un sector con niebla no estropea el día si los otros tres
 *  están bien, y así lo vería cualquiera que conozca la estación. */
export function valoraEstacion(estado) {
  const v = Object.values(estado.sectores).map(valoraSector).sort((x, y) => x.nivel - y.nivel);
  const k = Math.min(v.length - 1, Math.max(0, v.length - 2));
  return { nivel: v[k].nivel, motivo: v[k].motivo, sectores: v };
}

/* --------------------------------------------------------- resumen del día */

/** Días del documento que todavía tienen horas de esquí por delante. */
export function diasDisponibles(doc, iAhora) {
  const hoy = partes(doc.horas[iAhora]).fecha;
  const vistos = [];
  for (let i = iAhora; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    if (p.hora < DIA_ESQUI.desde || p.hora > DIA_ESQUI.hasta) continue;
    if (!vistos.some(d => d.fecha === p.fecha)) vistos.push({ fecha: p.fecha, ...nombreDia(p.fecha, hoy) });
  }
  return vistos;
}

/** Franja más larga de horas seguidas con nivel ≤ tope. */
function franja(horas, tope) {
  let mejor = null, ini = null;
  horas.forEach((h, k) => {
    const vale = h.estacion.nivel <= tope;
    if (vale && ini == null) ini = k;
    if ((!vale || k === horas.length - 1) && ini != null) {
      const fin = vale ? k : k - 1;
      if (!mejor || fin - ini > mejor.fin - mejor.ini) mejor = { ini, fin };
      ini = null;
    }
  });
  // «hasta» es la última hora con dato bueno, no la siguiente: «de 9 a 17 h»
  // no debe prometer la hora de las 18, que ya no se ha valorado.
  return mejor && { desde: horas[mejor.ini].hora, hasta: horas[mejor.fin].hora,
                    n: mejor.fin - mejor.ini + 1, ini: mejor.ini, fin: mejor.fin };
}

function masFrecuente(lista) {
  const n = new Map();
  for (const x of lista) if (x) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Los uno o dos motivos que más pesan: «niebla y llovizna». El segundo sólo
 *  entra si aparece al menos la mitad de veces que el primero. */
const FAMILIA = { llovizna: 'lluvia', aguanieve: 'lluvia', 'nevando fuerte': 'nieve', nevando: 'nieve',
                  'niebla densa': 'niebla', 'viento muy fuerte': 'viento fuerte' };
function motivosPrincipales(lista) {
  const n = new Map();
  for (let x of lista) if (x) { x = FAMILIA[x] || x; n.set(x, (n.get(x) || 0) + 1); }
  const orden = [...n.entries()].sort((a, b) => b[1] - a[1]);
  if (!orden.length) return null;
  const [p, s] = orden;
  return s && s[1] >= p[1] / 2 ? `${p[0]} y ${s[0]}` : p[0];
}

/** La niebla en las cotas que se esquían, dicha con cuándo y dónde. Antes
 *  salía el número de horas («9 h con niebla») y bajo «Visibilidad» no se
 *  entendía. null si no hay. */
export function nieblaDelDia(horas, conNiebla) {
  if (!conNiebla.length) return null;
  const desde = conNiebla[0].hora, hasta = conNiebla.at(-1).hora;
  const seguidas = hasta - desde + 1 === conNiebla.length;
  const todo = conNiebla.length === horas.length && horas[0].hora === DIA_ESQUI.desde;
  const casi = horas[0].hora === DIA_ESQUI.desde && conNiebla.length >= horas.length * 0.75;
  const cuando = todo ? 'todo el día' : desde === hasta ? `a las ${desde} h`
    : seguidas ? `de ${desde} a ${hasta} h` : casi ? 'casi todo el día' : 'a ratos';

  const secs = conNiebla.flatMap(h => Object.values(h.estado.sectores));
  const con = secs.filter(s => s.cotas.media.enNube || s.cotas.alta.enNube);
  const nombres = [...new Set(con.map(s => s.nombre))];
  const total = new Set(secs.map(s => s.nombre)).size;
  const media = con.some(s => s.cotas.media.enNube), alta = con.some(s => s.cotas.alta.enNube);
  const cota = media && alta ? 'cota media y alta' : media ? 'cota media' : 'cota alta';
  const donde = total === 1 ? '' : nombres.length === total ? ' de todos los sectores'
    : ` de ${nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres[0]}`;
  return { texto: `Niebla ${cuando}`,
           pie: `En ${cota}${donde}${seguidas || casi ? '' : `, entre las ${desde} y las ${hasta} h`}` };
}

/** El día de esquí, hora a hora y resumido. */
export function resumenDia(doc, fecha, iAhora, normaliza) {
  const horas = [];
  let precipTotal = 0, nieveTotal = 0, nPrecip = 0;
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    if (p.fecha !== fecha) continue;
    const estado = normaliza(doc, i);
    const secs = Object.values(estado.sectores);
    // La precipitación del día cuenta las 24 h, no sólo las de esquí:
    // lo que cae de noche es lo que se esquía por la mañana.
    precipTotal += secs.reduce((a, s) => a + (s.cotas.media.precipitacion ?? 0), 0) / secs.length;
    nieveTotal = nieveTotal + Math.max(...secs.map(s => s.cotas.alta.nieve ?? 0));
    if (p.hora < DIA_ESQUI.desde || p.hora > DIA_ESQUI.hasta || i < iAhora) continue;
    nPrecip += secs.some(s => s.cotas.media.tipoPrecip !== 'ninguna') ? 1 : 0;
    horas.push({ i, hora: p.hora, estado, estacion: valoraEstacion(estado) });
  }
  if (!horas.length) return null;

  const todas = horas.flatMap(h => Object.values(h.estado.sectores));
  const t = nivel => todas.map(s => s.cotas[nivel].temperatura).filter(v => v != null);
  const rango = v => v.length ? [Math.min(...v), Math.max(...v)] : null;

  let racha = null;
  for (const h of horas) {
    for (const s of Object.values(h.estado.sectores)) {
      const r = s.cotas.alta.rachas;
      if (r != null && (!racha || r > racha.kmh)) {
        racha = { kmh: r, hora: h.hora, sector: s.nombre, cat: s.cotas.alta.viento_cat };
      }
    }
  }

  const cotasNieve = todas.map(s => s.cotaNieve).filter(v => v != null);
  const horasNiebla = horas.filter(h => Object.values(h.estado.sectores)
    .some(s => s.cotas.media.enNube || s.cotas.alta.enNube));
  const nieblaBase = horas.filter(h => Object.values(h.estado.sectores)
    .some(s => s.cotas.baja.enNube && !s.cotas.alta.enNube));

  const buena = franja(horas, 0);
  const pasable = buena ? null : franja(horas, 1);
  const fuera = horas.filter((h, k) => !buena || k < buena.ini || k > buena.fin);
  const motivo = motivosPrincipales(fuera.flatMap(h => h.estacion.sectores.map(s => s.motivo)));

  return {
    fecha, horas, buena, pasable, motivo, racha,
    tAlta: rango(t('alta')), tBaja: rango(t('baja')),
    precipTotal, nieveTotal, horasConPrecip: nPrecip,
    cotaNieve: rango(cotasNieve), niebla: nieblaDelDia(horas, horasNiebla),
    nieblaBase: nieblaBase.length ? { desde: nieblaBase[0].hora, hasta: nieblaBase.at(-1).hora } : null,
  };
}

/** Primera hora con precipitación en cota media, a partir de iDesde. */
function proximaPrecip(doc, iDesde, normaliza) {
  for (let i = iDesde; i < doc.horas.length; i++) {
    const estado = normaliza(doc, i);
    const secs = Object.values(estado.sectores);
    const con = secs.filter(s => (s.cotas.media.precipitacion ?? 0) >= 0.2);
    if (con.length >= Math.min(2, secs.length)) {
      const nieve = con.some(s => s.cotas.media.tipoPrecip === 'nieve');
      const agua = !nieve && con.some(s => s.cotas.media.tipoPrecip === 'aguanieve');
      const cn = Math.min(...con.map(s => s.cotaNieve ?? Infinity));
      return { i, p: partes(doc.horas[i]), nieve, agua, cotaNieve: Number.isFinite(cn) ? cn : null };
    }
  }
  return null;
}

/* ---------------------------------------------------- nieve acumulada */

/** ¿Hay nieve para esquiar ese día? Lo medido ahora en la XEMA de Bonaigua
 *  (`nieve_suelo` de prevision.json, mediana de las últimas horas) más la
 *  nieve nueva prevista desde ahora hasta el final de ese día. No resta lo
 *  que se funda: para días futuros es una estimación que sólo puede sumar.
 *  Es nieve natural en un punto, no el parte de la estación.
 *  estado: sin_nieve | poca | hay | sin_datos («sin datos» no es «sin nieve»).
 *
 *  `parteHoy` ({ fecha, pistas, hora }, parte.js): si ese día la estación
 *  tiene pistas abiertas según su parte, hay nieve en pista aunque el sensor
 *  de nieve natural marque poca (nieve producida, pistas pisadas). */
export function sueloDelDia(doc, fecha, iAhora, normaliza, parteHoy = null) {
  const s = doc.nieve_suelo;
  // Sin sensor, la nieve puede salir del parte de la estación (Formigal,
  // `origen: "parte"`): si ese día la da por abierta, hay nieve en pista.
  const abiertaParte = s?.origen === 'parte' && s.parte?.abierta === true && s.hasta?.slice(0, 10) === fecha;
  const abierta = (parteHoy?.fecha === fecha && parteHoy.pistas > 0) || abiertaParte;
  if (!s || s.cm == null) {
    return abierta ? { estado: 'hay', cm: null, medido: null, nueva: 0, s, parte: parteHoy }
                   : { estado: 'sin_datos', cm: null, medido: null, nueva: 0, s };
  }
  let nueva = 0;
  for (let i = Math.max(0, iAhora); i < doc.horas.length; i++) {
    if (partes(doc.horas[i]).fecha > fecha) break;
    const secs = Object.values(normaliza(doc, i).sectores);
    nueva += Math.max(...secs.map(x => x.cotas.alta.nieve ?? 0));
  }
  const cm = s.cm + nueva, u = s.umbrales_cm;
  const estado = cm < u.sin_nieve ? 'sin_nieve' : cm < u.esquiable ? 'poca' : 'hay';
  return { estado: abierta ? 'hay' : estado, cm: Math.round(cm), medido: s.cm, nueva, s,
           parte: abierta && estado !== 'hay' && !abiertaParte ? parteHoy : null };
}

/** De dónde sale la nieve acumulada, dicho en una frase: el sensor (XEMA de
 *  Bonaigua) o el parte de la estación (Formigal, cota/parte_aramon.py). */
export function fuenteNieve(s) {
  return s?.origen === 'parte' ? 'el parte de la estación' : `el sensor de ${s?.estacion?.nombre || 'Bonaigua'}`;
}

/** Sin espesor que dar, lo que se sabe: la estación cerrada según su parte,
 *  un parte sin espesor o que la estación no tiene sensor abierto pero sí
 *  parte (que se enlaza aparte). */
function sinDatoNieve(s) {
  if (s?.origen === 'parte') {
    return s.parte?.abierta === false
      ? `Estación cerrada según su parte ${cuandoParte(s.parte)}`
      : `El parte de la estación ${cuandoParte(s.parte)} no da espesor de nieve`;
  }
  if (s && s.estacion === null) {
    return s.parte_url ? 'Sin sensor de nieve abierto: el espesor lo da el parte de la estación'
                       : 'La estación no tiene un sensor de nieve abierto que COTA pueda usar';
  }
  return 'El sensor de nieve no ha dado lecturas';
}

/** Cuánto ha cambiado el espesor medido en las últimas 48 h
 *  (pipeline/observado.py → cambio_espesor). Es la subida del sensor, no lo
 *  nevado: la nieve nueva se compacta. Sin dato, no se dice nada. De noche la
 *  tarjeta ya es la de mañana: ahí se nombra el sensor, para que lo medido no
 *  parezca parte de la previsión. */
function cambio48(cm, esHoy) {
  if (cm == null) return '';
  if (!esHoy) return cm === 0 ? '. El sensor no ha cambiado en las últimas 48 h'
    : `. El sensor ha ${cm > 0 ? 'subido' : 'bajado'} ${Math.abs(cm)} cm en las últimas 48 h`;
  if (cm === 0) return '. Sin cambios en las últimas 48 h';
  return `. ${cm > 0 ? 'Ha subido' : 'Ha bajado'} ${Math.abs(cm)} cm en las últimas 48 h`;
}

/** El enlace al parte oficial, si la estación lo tiene. */
function enlaceParte(s) {
  const url = s?.parte?.url || s?.parte_url;
  return url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Ver el parte</a>` : '';
}

/** La frase que leería un amigo que conoce la estación. Sin nieve en el
 *  suelo no hay día de esquí, haga el tiempo que haga. */
function titular(r, dia, suelo) {
  const cuando = dia.largo === 'hoy' ? 'Hoy' : dia.largo[0].toUpperCase() + dia.largo.slice(1);
  if (suelo.estado === 'sin_nieve') {
    return suelo.s?.origen === 'parte'
      ? `${cuando}, sin nieve acumulada: el parte de la estación da menos de 10 cm.`
      : `${cuando}, sin nieve acumulada: ${fuenteNieve(suelo.s)} marca menos de 10 cm.`;
  }
  if (suelo.estado === 'poca') {
    return suelo.s?.origen === 'parte'
      ? `${cuando}, poca nieve acumulada: menos de 30 cm según el parte de la estación.`
      : `${cuando}, poca nieve acumulada: menos de 30 cm en ${fuenteNieve(suelo.s)}. Sin el parte no se sabe si hay nieve fabricada.`;
  }
  const sinDato = suelo.estado !== 'sin_datos' ? '' : ` ${sinDatoNieve(suelo.s)}.`;
  return titularTiempo(r, cuando) + sinDato;
}

/** Lo que tiene una hora «buena» (valoraCota, nivel 0), dicho entero: hasta
 *  «viento notable» cuenta como buena, así que no se dice «sin viento». */
const SIN_PEGAS = `s${SIN_NADA.slice(1)}`;
/** valoraEstacion deja pasar un sector peor: si lo hay, se dice. */
const enCasiToda = r => (r.horas.slice(r.buena.ini, r.buena.fin + 1)
  .every(h => h.estacion.sectores.every(v => v.nivel === 0)) ? '' : ' en casi toda la estación');

function titularTiempo(r, cuando) {
  const todo = r.buena && r.buena.n === r.horas.length;
  const nieve = r.nieveTotal >= 1 ? ` Nieve nueva arriba: unos ${Math.round(r.nieveTotal)} cm.` : '';
  if (todo) {
    const cielo = masFrecuente(r.horas.map(h => (h.estado.sectores.baqueira ?? h.estado.sectores.borreguiles
      ?? Object.values(h.estado.sectores)[0]).cotas.alta.cielo.texto));
    return `${cuando}, ${(cielo || 'tiempo estable').toLowerCase()}, ${SIN_PEGAS}${enCasiToda(r)}.${nieve}`;
  }
  if (r.buena) {
    const antes = r.buena.ini > 0, despues = r.buena.fin < r.horas.length - 1;
    const resto = r.motivo ? `${antes && !despues ? 'Antes' : despues && !antes ? 'Después' : 'El resto del día'}, ${r.motivo}.` : '';
    const cuandoFranja = r.buena.n === 1 ? `a las ${r.buena.desde} h` : `de ${r.buena.desde} a ${r.buena.hasta} h`;
    return `${cuando}, buen tiempo para esquiar ${r.buena.n === 1 ? 'sólo ' : ''}${cuandoFranja}. ${resto}${nieve}`.trim();
  }
  if (r.pasable) {
    return `${cuando}, ${r.motivo || 'tiempo variable'} en buena parte de la estación. Si subes, mejor ${r.pasable.n === 1 ? `a las ${r.pasable.desde} h` : `de ${r.pasable.desde} a ${r.pasable.hasta} h`}.${nieve}`;
  }
  return `${cuando}, ${r.motivo || 'mal tiempo'} en casi toda la estación.${nieve}`;
}

/* ------------------------------------------------------------- pintado */

export const simbolo = n => `<i class="pv-sim pv-sim--${NIVELES[n].id}" aria-hidden="true">${NIVELES[n].simbolo}</i>`;

// Iconos de los datos, los del libro de marca (§05 Iconografía): thermometer,
// gust, droplet, snow y visibility, copiados tal cual.
export const IC = {
  termo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0Z"/><path d="M12 9v9"/></svg>',
  viento: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7h14a3 3 0 1 0-3-3M3 12h19M7 17h13a3 3 0 1 1-3 3"/><path d="m3 12 3-2m-3 2 3 2"/></svg>',
  gota: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2S5 10.5 5 15a7 7 0 0 0 14 0c0-4.5-7-13-7-13Z"/></svg>',
  nieve: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M4 7l16 10M4 17 20 7M9 4l3 3 3-3M9 20l3-3 3 3M3.7 10 8 9l-1-4M20.3 14 16 15l1 4M3.7 14 8 15l-1 4M20.3 10 16 9l1-4"/></svg>',
  ojo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
};

export function dato(icono_, etq, valor, pie) {
  return `<div class="pv-dato">
    <div class="pv-dato__etq">${icono_}${etq}</div>
    <div class="pv-dato__val">${valor}</div>
    <div class="pv-dato__pie">${pie}</div>
  </div>`;
}

/** «La estación hoy»: los totales del parte oficial, en la métrica compacta
 *  del libro de marca (cap. 9, «Información de referencia»): punto de estado,
 *  etiqueta y cifra, y la hora del parte. Sólo el día del parte. Con el
 *  parte completo de Baqueira (parte.js → resumenEstacion) van también los
 *  km pisados, accesos y aparcamientos; con uno sencillo (Aramón o ATUDEM,
 *  parte.js → resumenSimple), el estado de la estación, el espesor y el tipo
 *  de nieve, y no se pinta lo que el parte no trae. */
function estacionHoy(e) {
  const cifra = n => (Number.isInteger(n) ? miles(n) : n.toFixed(1).replace('.', ','));
  const par = c => (c && c.total ? `${cifra(c.abiertos)}<small>/${cifra(c.total)}</small>` : '—');
  const est = c => (!c || !c.total ? 'sin_datos' : c.abiertos === 0 ? 'cerrado' : 'abierto');
  const fila = (etq, c, extra = '') => `<div class="pv-parte__m">${pastilla(est(c))}<span>${etq}${extra}</span><strong>${par(c)}</strong></div>`;
  // Parte sencillo: la cifra sola si no trae el total (Aramón).
  const filaS = (etq, c) => (!c ? '' : `<div class="pv-parte__m">${pastilla(c.abiertos === 0 ? 'cerrado' : 'abierto')}<span>${etq}</span><strong>${cifra(c.abiertos)}${c.total ? `<small>/${cifra(c.total)}</small>` : ''}</strong></div>`);
  const filas = e.simple
    ? [`<div class="pv-parte__m">${pastilla(e.abierta === true ? 'abierto' : e.abierta === false ? 'cerrado' : 'sin_datos')}<span>Estación</span><strong>${e.abierta === true ? 'Abierta' : e.abierta === false ? 'Cerrada' : '—'}</strong></div>`,
       filaS('Kilómetros esquiables', e.km), filaS('Remontes', e.remontes), filaS('Pistas', e.pistas),
       e.espesor ? `<div class="pv-parte__m">${iconoEstado('abierto')}<span>Espesor de nieve</span><strong>${e.espesor.min != null && e.espesor.min !== e.espesor.max ? `${Math.round(e.espesor.min)}–` : ''}${Math.round(e.espesor.max)}<small> cm</small></strong></div>` : '',
       e.calidad ? `<div class="pv-parte__m">${iconoEstado('abierto')}<span>Tipo de nieve</span><strong>${esc(e.calidad[0].toUpperCase() + e.calidad.slice(1))}</strong></div>` : '']
    : [fila('Kilómetros esquiables', e.km), fila('Kilómetros pisados', e.kmPisados), fila('Remontes', e.remontes),
       fila('Pistas', e.pistas),
       fila('Accesos', e.accesos, e.cadenas.length ? ` <small>(cadenas: ${esc(e.cadenas.join(', '))})</small>` : ''),
       fila('Aparcamientos', e.aparcamientos)];
  const nota = e.simple
    ? `${esc(e.vig.texto)}${e.aviso ? ` ${esc(e.aviso)}` : ''}${e.vig.url ? ` <a href="${esc(e.vig.url)}" target="_blank" rel="noopener">Ver el parte</a>` : ''}`
    : `${esc(e.vig.texto)} El estado de cada remonte y pista, en el panel de su sector.`;
  return `<section class="pv-parte" aria-label="La estación hoy, según su parte">
    <div class="pv-parte__cab"><h3>La estación hoy</h3>
      <span class="mu-natur ${e.vig.demo ? 'mu-natur--sim">Demo' : 'mu-natur--obs">Parte oficial'}</span></div>
    <div class="pv-parte__rej">
      ${filas.join('')}
      <div class="pv-parte__m">${iconoEstado(e.vig.demo ? 'sin_datos' : 'abierto')}<span>${e.vig.horaPropia === false ? 'Consultado' : 'Última actualización'}</span><strong>${e.vig.demo ? 'Demo' : esc(e.vig.hora)}</strong></div>
    </div>
    <p class="pv-leyenda__nota">${nota}</p>
  </section>`;
}

/**
 * Bloque «El día en Baqueira»: frase, mejor franja, cuatro datos y dónde y
 * cuándo hay pegas, sector a sector.
 *
 * opciones: { fecha, iAhora, iSel, alElegirDia(fecha), alElegirHora(i, sector) }
 */
export function pintaDia(cont, doc, pano, normaliza, op) {
  if (!doc) { cont.innerHTML = ''; return; }
  const dias = diasDisponibles(doc, op.iAhora);
  if (!dias.length) { cont.innerHTML = ''; return; }
  const fecha = dias.some(d => d.fecha === op.fecha) ? op.fecha : dias[0].fecha;
  const dia = dias.find(d => d.fecha === fecha);
  const r = resumenDia(doc, fecha, op.iAhora, normaliza);
  if (!r) { cont.innerHTML = ''; return; }

  const est = op.parte?.resumen;                     // parte.js → resumenEstacion o resumenSimple
  const parteHoy = est && { fecha: est.vig.fecha, pistas: est.pistas?.abiertos ?? 0, hora: est.vig.hora, horaPropia: est.vig.horaPropia, demo: !!est.vig.demo };
  const suelo = sueloDelDia(doc, fecha, op.iAhora, normaliza, parteHoy);
  const sinNieve = suelo.estado === 'sin_nieve' || suelo.estado === 'poca';
  const f = r.buena || r.pasable;
  const nivelFranja = sinNieve ? (suelo.estado === 'poca' ? 1 : 2) : r.buena ? 0 : r.pasable ? 1 : 2;
  const franjaEtq = sinNieve ? 'Nieve acumulada' : 'Mejor momento para subir';
  const franjaTxt = sinNieve ? (suelo.estado === 'poca' ? `Poca, ${suelo.cm} cm` : `Sin nieve, ${suelo.cm} cm`)
    : !f ? 'Ninguno' : f.n === r.horas.length && f.desde === DIA_ESQUI.desde ? 'Todo el día' : f.n === 1 ? `A las ${f.desde} h` : `${f.desde}–${f.hasta} h`;
  // La nieve acumulada sale una sola vez en la portada: aquí. Sin nieve es
  // lo primero que hay que saber; con nieve, va al lado del mejor momento.
  const nieveDonde = suelo.parte
    ? `${suelo.parte.pistas} pistas abiertas según ${suelo.parte.demo ? 'el parte de demostración' : suelo.parte.horaPropia === false ? `el parte de ATUDEM consultado a las ${suelo.parte.hora}` : `el parte de las ${suelo.parte.hora}`}: hay nieve en pista${suelo.cm != null ? `, aunque el sensor de nieve natural de ${suelo.s?.estacion?.nombre || 'Bonaigua'} marque ${suelo.cm} cm` : ''}`
    : suelo.cm != null && suelo.s?.estacion
    ? `Medida en ${suelo.s.estacion.nombre} (${miles(suelo.s.estacion.m)} m)${suelo.nueva >= 1 ? ', más la prevista' : ''}${fecha === dias[0].fecha ? cambio48(suelo.s.cambio_48h_cm, dia.largo === 'hoy') : ''}`
    : suelo.cm != null && suelo.s?.origen === 'parte'
    ? `Según el parte de la estación ${cuandoParte(suelo.s.parte)}${suelo.nueva >= 1 ? ', más la prevista' : ''}`
    : suelo.s?.origen === 'parte' && suelo.estado === 'hay'
    ? 'Estación abierta según su parte de hoy'
    : sinDatoNieve(suelo.s);
  const nieveDondeHtml = esc(nieveDonde) + enlaceParte(suelo.s);
  const franjaPie = sinNieve
    ? nieveDondeHtml
    : r.buena
    ? `${SIN_PEGAS[0].toUpperCase()}${SIN_PEGAS.slice(1)}${enCasiToda(r)}${r.buena.n < r.horas.length && r.motivo ? `. El resto del día, ${r.motivo}` : ''}`
    : r.pasable ? `El resto del día, peor${r.motivo ? `: ${r.motivo}` : ' tiempo'}` : `${r.motivo ? `${r.motivo[0].toUpperCase()}${r.motivo.slice(1)}` : 'Mal tiempo'} todo el día`;

  const ultimo = r.horas.at(-1).i;
  const prox = r.precipTotal < 0.3 ? proximaPrecip(doc, ultimo + 1, normaliza) : null;
  const finPrev = partes(doc.horas.at(-1)).fecha;
  const hastaCuando = nombreDia(finPrev, partes(doc.horas[op.iAhora]).fecha).largo;
  const precipVal = r.precipTotal < 0.3 ? 'Seco'
    : r.nieveTotal >= 1 ? `${Math.round(r.nieveTotal)} cm de nieve`
    : r.precipTotal < 1 ? `Muy poca, ${r.precipTotal.toFixed(1).replace('.', ',')} mm`
    : `${r.precipTotal.toFixed(r.precipTotal < 10 ? 1 : 0).replace('.', ',')} mm`;
  const precipPie = r.precipTotal < 0.3
    ? (prox ? `Próxima: ${prox.p.corto} ${hh(prox.p.hora)}, ${prox.nieve ? 'nieve' : prox.agua ? 'aguanieve' : 'lluvia'}${prox.cotaNieve ? `${prox.nieve ? '' : '; nieve'} por encima de ${miles(prox.cotaNieve)} m` : ''}`
            : finPrev === fecha ? 'Sin lluvia ni nieve en todo el día' : `Sin lluvia ni nieve al menos hasta ${hastaCuando}`)
    : (r.cotaNieve ? `Nieve por encima de ${miles(r.cotaNieve[0])}${r.cotaNieve[1] - r.cotaNieve[0] > 150 ? `–${miles(r.cotaNieve[1])}` : ''} m; más abajo, lluvia` : 'Sin dato de a qué altura nieva');

  // Sin cifra de visibilidad (el GFS ve niebla y la cota no está en la nube:
  // meteo.js → derivaCota) no se dice «Buena»: sólo que no se prevé niebla.
  const sinVis = r.horas.some(h => Object.values(h.estado.sectores)
    .some(s => s.cotas.media.visibilidad == null || s.cotas.alta.visibilidad == null));
  const visVal = r.niebla ? r.niebla.texto : r.nieblaBase ? 'Niebla abajo' : sinVis ? 'Sin niebla prevista' : 'Buena';
  const visPie = !r.niebla
    ? (r.nieblaBase ? `En la base de ${r.nieblaBase.desde} a ${r.nieblaBase.hasta} h; arriba, sin niebla` : 'Sin niebla en las cotas que se esquían')
    : esc(r.niebla.pie);

  const sectores = pano.sectores.map(s => s.id);
  const nombre = Object.fromEntries(pano.sectores.map(s => [s.id, s.nombre]));
  const pegas = pegasDelDia(r, sectores, suelo);

  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick">${dia.largo === 'hoy' ? 'Condiciones de hoy' : dia.largo === 'mañana' ? 'Condiciones de mañana' : `Condiciones del ${esc(dia.largo.replace(/^el /, ''))}`}</p>
      <h2 class="mu-cap__tit">${esc(titular(r, dia, suelo))}</h2>
      ${pestanasDia('hoy', dias, fecha)}
    </header>
    <div role="tabpanel" id="hoy-panel" aria-labelledby="hoy-dia-${fecha}">
    <div class="pv-resumen${sinNieve ? '' : ' pv-resumen--6'}">
      <div class="pv-franja pv-franja--${NIVELES[nivelFranja].id}">
        <div class="pv-dato__etq">${franjaEtq}</div>
        <div class="pv-franja__val">${franjaTxt}</div>
        <div class="pv-dato__pie">${franjaPie}</div>
      </div>
      ${sinNieve ? '' : dato(IC.nieve, 'Nieve acumulada', suelo.cm == null ? 'Sin dato' : `${suelo.cm} cm`, nieveDondeHtml)}
      ${dato(IC.termo, 'Temperatura', r.tAlta ? `${grados(r.tAlta[0])} a ${grados(r.tAlta[1])}` : '—',
             `En cotas altas; en la base, ${r.tBaja ? `${grados(r.tBaja[0])} a ${grados(r.tBaja[1])}` : '—'}`)}
      ${dato(IC.viento, 'Rachas arriba', r.racha ? `${Math.round(r.racha.kmh)} km/h` : '—',
             r.racha ? `Máxima a las ${r.racha.hora} h en ${esc(r.racha.sector)} (${esc(r.racha.cat.texto.toLowerCase())})` : '')}
      ${dato(IC.gota, 'Precipitación', precipVal, esc(precipPie))}
      ${dato(IC.ojo, 'Visibilidad', visVal, visPie)}
    </div>
    ${est && est.vig.fecha === fecha ? estacionHoy(est) : ''}
    ${seccionPegas(pegas, r, sectores, nombre, op.iSel)}
    </div>`;

  cont.querySelector('.pv-dias').onclick = e => {
    const b = e.target.closest('button[data-fecha]');
    if (b) op.alElegirDia(b.dataset.fecha);
  };
  cont.querySelector('.pv-pegas').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (b) op.alElegirHora(Number(b.dataset.i), b.dataset.sector);
  };
  marcaHoraPegas(cont, op.iSel);
}

/* ------------------------------------------------ dónde y cuándo hay pegas */

// La rejilla de antes ponía un icono o un guion en cada hora y sector: un día
// sin pegas eran 36 guiones que repetían la primera tarjeta, y el guion valía
// igual para «sin condicionantes» que para «sin datos». Ahora cada pega es
// una barra con su nombre y su horario; lo que queda en blanco no tiene
// pegas. Con pegas hay siempre una fila por sector (Javier, 2026-12-27) y,
// debajo, lo que ese sector tiene de propio: la etiqueta de la barra es la
// peor pega, y dos sectores con la misma etiqueta pueden tener rachas, nieve
// nueva y lluvia en la base muy distintas.

// El nombre corto de cada motivo para la frase («viento en Beret…»).
const NOMBRE_PEGA = { 'viento fuerte': 'viento', 'viento muy fuerte': 'viento', niebla: 'niebla', 'niebla densa': 'niebla',
  nevando: 'nieve', 'nevando fuerte': 'nieve', lluvia: 'lluvia', llovizna: 'lluvia', aguanieve: 'aguanieve',
  'frío intenso': 'frío', 'sin datos': 'sin datos' };
const yLista = l => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);

/** Las pegas de cada sector en tramos de horas seguidas con el mismo motivo.
 *  `libres` cuenta las horas de sector sin pega (la prueba lo usa). */
export function pegasDelDia(r, ids, suelo) {
  const tramos = {};
  let libres = 0;
  for (const id of ids) {
    const lista = tramos[id] = [];
    r.horas.forEach((h, k) => {
      const sec = h.estado.sectores[id];
      const v = sec ? seEsquia(valoraSector(sec), suelo) : null;
      const motivo = v ? v.motivo : 'sin datos';
      if (!motivo) { libres++; return; }
      const ult = lista.at(-1);
      if (ult && ult.motivo === motivo && ult.fin === k - 1) {
        Object.assign(ult, { fin: k, hasta: h.hora, nivel: Math.max(ult.nivel, v.nivel) });
        return;
      }
      lista.push({ motivo, v, nivel: v?.nivel ?? 0, ini: k, fin: k, desde: h.hora, hasta: h.hora, i: h.i });
    });
  }
  const firma = id => tramos[id].map(t => `${t.motivo}:${t.ini}-${t.fin}`).join('|');
  return { tramos, libres, uniforme: ids.every(id => firma(id) === firma(ids[0])) };
}

/** «a las 9 h», «de 9 a 12 h» o, con huecos, «a ratos de 9 a 12 h». */
function tramoHoras(l) {
  const a = l[0], b = l.at(-1);
  return a === b ? `a las ${a} h` : `${b - a + 1 === l.length ? '' : 'a ratos '}de ${a} a ${b} h`;
}

/** Lo propio de un sector en las horas de esquí que quedan: nieve nueva y racha
 *  máxima en la cota alta, y si en la base llueve mientras arriba nieva. */
export function detalleSector(r, id) {
  const hs = r.horas.map(h => ({ hora: h.hora, c: h.estado.sectores[id]?.cotas })).filter(h => h.c);
  if (!hs.length) return '';
  const cm = Math.round(hs.reduce((a, h) => a + (h.c.alta.nieve ?? 0), 0));
  const racha = hs.reduce((m, h) => ((h.c.alta.rachas ?? -1) > (m?.c.alta.rachas ?? -1) ? h : m), null);
  const arriba = [];
  if (cm >= 1) arriba.push(`${cm} cm de nieve nueva`);
  if (racha) arriba.push(`rachas de hasta ${Math.round(racha.c.alta.rachas)} km/h a las ${racha.hora} h`);
  const frases = arriba.length ? [`Arriba, ${arriba.join(' y ')}.`] : [];
  // En qué cotas hay niebla y a qué horas: tapado abajo y despejado arriba no
  // lo dice la barra. Sólo con humedad en la cota, que es propia de cada una.
  if (hs.some(h => h.c.alta.humedadCota != null)) {
    const porHoras = new Map();
    for (const [n, etq] of [['alta', 'la cota alta'], ['media', 'la media'], ['baja', 'la base']]) {
      const con = hs.filter(h => h.c[n].enNube).map(h => h.hora);
      if (!con.length) continue;
      const k = tramoHoras(con);
      porHoras.set(k, [...(porHoras.get(k) || []), etq]);
    }
    if (porHoras.size) frases.push(`Niebla en ${yLista([...porHoras].map(([k, l]) => `${yLista(l)} ${k}`))}.`);
  }
  // Sólo si arriba nieva: si llueve en todo el sector ya lo dice la barra.
  const moja = hs.filter(h => ['lluvia', 'aguanieve'].includes(h.c.baja.tipoPrecip) && h.c.alta.tipoPrecip === 'nieve');
  if (moja.length) {
    const tipos = ['lluvia', 'aguanieve'].filter(t => moja.some(h => h.c.baja.tipoPrecip === t));
    frases.push(`En la base (${miles(moja[0].c.baja.m)} m), ${tipos.join(' o ')} ${tramoHoras(moja.map(h => h.hora))}.`);
  }
  return frases.join(' ');
}

/** ¿La niebla del día es el mismo dato en todos los sectores? La visibilidad
 *  sólo la publica el GFS (0,25°): una estación entera suele caber en una
 *  celda. Entonces se dice, para que cuatro filas iguales no parezcan cuatro
 *  previsiones distintas. */
export function nieblaSinSector(r, ids) {
  if (ids.length < 2) return false;
  const con = r.horas.filter(h => ids.some(id => {
    const c = h.estado.sectores[id]?.cotas;
    return c && (c.alta.enNube || c.media.enNube);
  }));
  return con.length > 0 && con.every(h => {
    const v = ids.map(id => h.estado.sectores[id]?.cotas.alta.visibilidad);
    // Con humedad en la cota, la niebla ya es de cada sector.
    const propia = ids.some(id => h.estado.sectores[id]?.cotas.alta.humedadCota != null);
    return !propia && v[0] != null && v.every(x => x === v[0]);
  });
}

/** Una frase con lo que hay que saber del día: «Niebla en Baciver hasta las
 *  11 h y viento en Beret de 13 a 16 h». Con más de tres pegas, sólo cuáles
 *  y dónde: el detalle está en las barras. */
export function frasePegas(p, ids, nombre, r) {
  const prim = r.horas[0].hora, ult = r.horas.at(-1).hora;
  const todo = prim === DIA_ESQUI.desde ? 'todo el día' : 'el resto del día';
  const cuando = (a, b) => a === prim && b === ult ? todo : a === b ? `a las ${a} h`
    : a === prim ? `hasta las ${b} h` : b === ult ? `desde las ${a} h` : `de ${a} a ${b} h`;
  const frases = [];
  for (const id of ids) {
    const cortos = [];
    for (const t of p.tramos[id]) {
      const n = NOMBRE_PEGA[t.motivo] || t.motivo;
      const u = cortos.at(-1);
      if (u && u.n === n && u.fin === t.ini - 1) Object.assign(u, { fin: t.fin, b: t.hasta });
      else cortos.push({ n, ini: t.ini, fin: t.fin, a: t.desde, b: t.hasta });
    }
    for (const c of cortos) {
      const igual = frases.find(f => f.n === c.n && f.a === c.a && f.b === c.b);
      if (igual) igual.sec.push(nombre[id]); else frases.push({ ...c, sec: [nombre[id]] });
    }
  }
  if (!frases.length) return `${SIN_NADA} en toda la estación ${prim === ult ? `a las ${prim} h` : `de ${prim} a ${ult} h`}.`;
  const donde = sec => (sec.length === ids.length ? 'toda la estación' : yLista(sec));
  let txt;
  // La nieve acumulada es del día entero: sin horario («sin nieve acumulada
  // en toda la estación», no «… en toda la estación todo el día»).
  const horario = f => (/nieve acumulada/.test(f.n) ? '' : ` ${cuando(f.a, f.b)}`);
  if (frases.length <= 3) txt = yLista(frases.map(f => `${f.n} en ${donde(f.sec)}${horario(f)}`));
  else {
    // Cada pega con todos los sectores donde sale: «lluvia en toda la
    // estación y niebla en Beret», nunca una pega en un sector que no la tiene.
    const porPega = new Map();
    for (const f of frases) porPega.set(f.n, [...new Set([...(porPega.get(f.n) || []), ...f.sec])]);
    // Las que salen en los mismos sectores van juntas: «nieve y niebla en
    // toda la estación».
    const porSitio = new Map();
    for (const [n, sec] of porPega) {
      const d = `${donde(sec)}${n === 'sin datos' ? ' a ratos' : ''}`;
      porSitio.set(d, [...(porSitio.get(d) || []), n]);
    }
    txt = yLista([...porSitio].map(([d, ns]) => `${yLista(ns)} en ${d}`));
  }
  return `${txt[0].toUpperCase()}${txt.slice(1)}.`;
}

/** La sección: frase, selector de hora (el «selector temporal» del libro,
 *  §12) y una pista por sector con sus barras y su detalle. La hora elegida mueve la montaña; la marca marcaHoraPegas. */
function seccionPegas(p, r, ids, nombre, iSel) {
  const barra = (id, t, rot) => {
    const k = t.fin - t.ini + 1, sd = t.motivo === 'sin datos';
    const txt = sd ? 'Sin datos' : factor(t.v).texto;
    const etq = `${rot[id]}: ${txt.toLowerCase()} ${k === 1 ? `a las ${t.desde} h` : `de ${t.desde} a ${t.hasta} h`}`;
    return `<button type="button" class="pv-pega${sd ? ' pv-pega--sd' : t.nivel === 2 ? ' pv-pega--fuerte' : ''}${k <= 2 ? ' pv-pega--corta' : ''}"
      style="grid-column:${t.ini + 1} / ${t.fin + 2}" data-i="${t.i}"${rot[id] === nombre[id] ? ` data-sector="${id}"` : ''} title="${esc(etq)}" aria-label="${esc(etq)}">${
      sd ? '' : marcaFactor(t.v)}${k > 1 || sd ? `<span>${esc(txt)}${k > 2 ? ` <small>${t.desde}–${t.hasta} h</small>` : ''}</span>` : ''}</button>`;
  };
  // Una fila por sector siempre que el tiempo dé alguna pega (Javier,
  // 2026-12-27). Una sola, «Toda la estación», sólo si no hay ninguna o si la
  // pega es la nieve acumulada, que es un único dato para la estación.
  // Con una sola hora por delante no hay hora que elegir: sin selector.
  const deTiempo = ids.some(id => p.tramos[id].some(t => t.v && !/nieve acumulada/.test(t.motivo)));
  const filas = p.uniforme && !deTiempo && ids.length > 1 ? [[ids[0], 'Toda la estación']] : ids.map(id => [id, nombre[id]]);
  const detalle = id => (deTiempo ? detalleSector(r, id) : '');
  const rot = Object.fromEntries(filas.map(([id, n]) => [id, n]));
  const selector = r.horas.length > 1;
  return `<section class="pv-pegas" aria-labelledby="pegas-tit" data-libres="${p.libres}" style="--n:${r.horas.length}">
      <h3 id="pegas-tit">Qué esperar en cada sector</h3>
      <p class="pv-pegas__frase">${esc(frasePegas(p, ids, nombre, r))}</p>
      <div class="pv-pegas__crono">
        ${selector ? `<span class="pv-pegas__etq" id="pegas-ver">Ver la montaña a las</span>
        <div class="pv-horas" role="group" aria-labelledby="pegas-ver">${r.horas.map(h =>
          `<button type="button" data-i="${h.i}" aria-pressed="${h.i === iSel}" aria-label="${h.hora} h">${h.hora}</button>`).join('')}</div>` : ''}
        ${filas.map(([id, n]) => `<span class="pv-pegas__sec">${esc(n)}</span>
        <div class="pv-pegas__pista"><i class="pv-pegas__sel" aria-hidden="true"></i>${p.tramos[id].length
          ? p.tramos[id].map(t => barra(id, t, rot)).join('')
          : `<span class="pv-pegas__bien">${iconoEstado('abierto', 13)}Todo bien</span>`}</div>${detalle(id) ? `
        <p class="pv-pegas__det">${esc(detalle(id))}</p>` : ''}`).join('')}
      </div>
      ${deTiempo && nieblaSinSector(r, ids) ? `<p class="pv-nota">La niebla sale igual en todos los sectores porque el único modelo que la
        da (GFS) ve toda la estación como un solo punto. En la montaña puede cambiar de un sector a otro.</p>` : ''}
    </section>`;
}

/** Marca la hora que se está mirando: el botón pulsado y la línea que cruza
 *  los sectores. main.js la llama sin repintar cuando sólo cambia la hora. */
export function marcaHoraPegas(cont, iSel) {
  const s = cont.querySelector('.pv-pegas');
  if (!s) return;
  const bs = [...s.querySelectorAll('.pv-horas button')];
  const k = bs.findIndex(b => Number(b.dataset.i) === iSel);
  bs.forEach((b, j) => b.setAttribute('aria-pressed', String(j === k)));
  if (k < 0) delete s.dataset.sel;
  else { s.dataset.sel = ''; s.style.setProperty('--sel', k + 1); }
}

/* ------------------------------------------------------ previsión horaria */

const COL = 58;                 // ancho de columna; la curva de temperatura lo usa

export function flecha(dir) {
  // La dirección meteorológica dice DE DÓNDE sopla; la flecha apunta hacia
  // donde va el aire, que es como se lee en cualquier mapa de viento.
  // El dibujo sin girar apunta al sur, que es adonde va el viento del norte
  // (dir = 0): basta girarlo `dir` grados. Antes sumaba 180 y la flecha
  // señalaba de dónde venía, al revés de lo que dice este comentario.
  if (dir == null) return '';
  return `<svg class="pv-flecha" viewBox="0 0 16 16" style="transform:rotate(${dir % 360}deg)" aria-hidden="true"><path d="M8 2.5v10M4.4 9 8 12.8 11.6 9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function km(m) {
  if (m == null) return '—';
  if (m >= 20000) return '20+';
  if (m >= 10000) return String(Math.round(m / 1000));
  return (m / 1000).toFixed(1).replace('.', ',');
}

const PUNTOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
export const rumbo = d => (d == null ? '' : PUNTOS[Math.round(d / 45) % 8]);

/** Agrupa horas en pasos de 1 o 3: suma la precipitación, toma la racha
 *  máxima y el resto en la hora central, que es lo que se ve en el cielo. */
function columnas(doc, desde, sector, nivel, paso, normaliza) {
  const out = [];
  for (let i = desde; i < doc.horas.length; i += paso) {
    const grupo = [];
    for (let k = i; k < Math.min(doc.horas.length, i + paso); k++) {
      const sec = normaliza(doc, k).sectores[sector];
      if (sec) grupo.push({ k, sec, c: sec.cotas[nivel] });
    }
    if (!grupo.length) continue;
    const centro = grupo[Math.floor((grupo.length - 1) / 2)];
    out.push({
      i, p: partes(doc.horas[i]), c: centro.c, sec: centro.sec,
      precip: grupo.reduce((a, g) => a + (g.c.precipitacion ?? 0), 0),
      nieve: grupo.reduce((a, g) => a + (g.c.nieve ?? 0), 0),
      racha: Math.max(...grupo.map(g => g.c.rachas ?? 0)),
      valor: grupo.reduce((peor, g) => {
        const v = valoraCota(g.c);
        return v.nivel > peor.nivel ? v : peor;
      }, { nivel: 0, motivo: null }),
    });
  }
  return out;
}

function curvaTemperatura(cols, clase = '') {
  const t = cols.map(c => c.c.temperatura);
  const val = t.filter(v => v != null);
  if (!val.length) return '';
  const lo = Math.min(...val), hi = Math.max(...val);
  const H = 70, arriba = 20, abajo = 10;
  const y = v => arriba + (hi === lo ? 0.5 : (hi - v) / (hi - lo)) * (H - arriba - abajo);
  const W = cols.length * COL;
  const pts = t.map((v, k) => (v == null ? null : [k * COL + COL / 2, y(v)]));
  // Una hora sin dato corta la línea: unir los dos lados sería inventarla.
  const tramos = [[]];
  for (const q of pts) {
    if (q) tramos.at(-1).push(q);
    else if (tramos.at(-1).length) tramos.push([]);
  }
  const trazo = tr => tr.map(([x, yy], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${yy.toFixed(1)}`).join('');
  const cero = lo < 0 && hi > 0
    ? `<line class="pv-curva__cero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>` : '';
  return `<svg class="pv-curva${clase}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    ${cero}${tramos.filter(tr => tr.length).map(tr => `<path class="pv-curva__area" d="${trazo(tr)}L${tr.at(-1)[0]} ${H}L${tr[0][0]} ${H}Z"/>
    <path class="pv-curva__linea" d="${trazo(tr)}"/>`).join('')}
    ${pts.map((q, k) => (q ? `<circle cx="${q[0]}" cy="${q[1].toFixed(1)}" r="2.6"/>
      <text x="${q[0]}" y="${(q[1] - 7).toFixed(1)}">${Math.round(t[k])}°</text>` : '')).join('')}
  </svg>`;
}

/* ------------------------------------------- lo observado, hacia atrás */

const HORAS_ATRAS = 72;
// Para rotular una hora que la XEMA no ha dado: la pared de Madrid de un
// instante UTC. Crear el formateador cuesta, así que se hace una vez.
let relojMadrid = null;
const paredDe = (t, zona) => (relojMadrid ??= new Intl.DateTimeFormat('sv-SE', {
  timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})).format(t).replace(' ', 'T');

/** Las 72 h anteriores a «ahora» con lo MEDIDO en la XEMA (doc.observado),
 *  agrupadas como la previsión: el último grupo acaba justo antes de «ahora».
 *  Lo que no está medido queda null y se pinta «sin datos», nunca cero. Las
 *  horas entre la última lectura publicada y «ahora» también: la tabla no
 *  rellena ese hueco con previsión. */
function columnasObservadas(doc, iAhora, paso) {
  const O = doc.observado;
  const tAhora = doc.horas_utc?.[iAhora];
  if (!O?.horas_utc?.length || !tAhora) return [];
  const t0 = Date.parse(tAhora);
  const enObs = new Map(O.horas_utc.map((h, j) => [Date.parse(h), j]));
  const horas = [];
  for (let h = HORAS_ATRAS; h >= 1; h--) {
    const t = t0 - h * 3600e3;
    const j = enObs.get(t);
    const iso = j != null ? O.horas[j] : paredDe(t, doc.zona_horaria || 'Europe/Madrid');
    const v = k => (j == null ? null : O.series[k]?.[j] ?? null);
    horas.push({ p: partes(iso), temperatura: v('temperatura'), viento: v('viento'),
                 rachas: v('rachas'), direccion: v('direccion'), precipitacion: v('precipitacion') });
  }
  const out = [];
  for (let fin = horas.length; fin > 0; fin -= paso) {
    const g = horas.slice(Math.max(0, fin - paso), fin);
    const centro = g[Math.floor((g.length - 1) / 2)];
    const rachas = g.map(x => x.rachas).filter(x => x != null);
    out.unshift({
      p: g[0].p, c: centro,
      precip: g.some(x => x.precipitacion == null) ? null : g.reduce((a, x) => a + x.precipitacion, 0),
      racha: rachas.length ? Math.max(...rachas) : null,
    });
  }
  return out;
}

/* ------------------------------------------------------- días 4 a 14 */

const dec = (v, nd = 1) => v.toFixed(nd).replace('.', ',');

/** Lluvia en mm; nieve en cm, que es lo que le importa a quien esquía. */
function precipHTML(mm, cm, tipo) {
  if (tipo === 'nieve' && cm >= 0.05) {
    return `<span class="pv-mm">${cm >= 10 ? Math.round(cm) : dec(cm)} cm</span><small class="pv-fase">nieve</small>`;
  }
  if (mm < 0.05) return '<span class="pv-nada">·</span>';
  return `<span class="pv-mm">${dec(mm)} mm</span>${tipo === 'aguanieve' ? '<small class="pv-fase">aguanieve</small>' : ''}`;
}

const LARGOS = new WeakMap();

/** El tramo largo con la forma de un documento de horas, para que
 *  normaliza() saque cielo, fase, viento y visibilidad con las mismas reglas.
 *  La precipitación del bloque se pasa a mm/h (lo que esperan esas reglas);
 *  los totales se leen aparte, de la serie original. */
export function docLargo(doc) {
  // Siempre el mismo objeto para el mismo documento: así normaliza() lo
  // reconoce y no recalcula los bloques de 6 h en cada pintado.
  if (LARGOS.has(doc)) return LARGOS.get(doc);
  const L = doc.largo;
  const porHora = v => (v == null ? null : v / L.paso_h);
  const sectores = {};
  for (const [id, sec] of Object.entries(doc.sectores)) {
    const cotas = {};
    for (const [n, c] of Object.entries(sec.cotas)) {
      const se = c.largo?.series || {};
      cotas[n] = { ...c, series: { ...se, precipitacion: (se.precipitacion || []).map(porHora),
                                   nieve: (se.nieve || []).map(porHora) } };
    }
    sectores[id] = { ...sec, cotas };
  }
  const d6 = { ...doc, horas: L.horas, horas_utc: L.horas_utc, sectores };
  LARGOS.set(doc, d6);
  return d6;
}


export const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, k) => (k === 1 ? v - 1 : +v)))
  - Date.UTC(...a.split('-').map((v, k) => (k === 1 ? v - 1 : +v)))) / 864e5);

/* ------------------------------------------- cabecera común de la previsión */

// Una sola previsión con dos vistas: por tramos (días 1 a 14, semana.js) y
// hora a hora (días 1 a 3, aquí). Mismo sector, misma cota, misma cabecera.
const VISTAS = [['tramos', 'Por tramos'], ['horas', 'Hora a hora']];
const ETQ_COTA = { alta: 'Alta', media: 'Media', baja: 'Base' };

export function cabeceraPrevision(pano, s, op) {
  return `
    <header class="mu-cap">
      <h2 class="mu-cap__tit">${op.vista === 'horas' ? 'Previsión hora a hora, 3 días' : 'Previsión a 14 días'}</h2>
      <p class="mu-cap__ent mu-cap__punto">${esc(s.nombre)}, a ${miles(s.cotas[op.nivel].m)} m</p>
      <div class="pv-controles">
        <div class="pv-seg" role="group" aria-label="Vista">
          ${VISTAS.map(([id, t]) => `<button type="button" data-vista="${id}" aria-pressed="${id === op.vista}">${t}</button>`).join('')}
        </div>
        <div class="pv-seg" role="group" aria-label="Sector">
          ${pano.sectores.map(x => `<button type="button" data-sector="${x.id}" aria-pressed="${x.id === s.id}" translate="no">${esc(x.nombre)}</button>`).join('')}
        </div>
        <div class="pv-seg" role="group" aria-label="Cota">
          ${['alta', 'media', 'baja'].map(n => `<button type="button" data-nivel="${n}" aria-pressed="${n === op.nivel}">${ETQ_COTA[n]}<small>${miles(s.cotas[n].m)} m</small></button>`).join('')}
        </div>
        ${op.vista === 'horas' ? `<div class="pv-seg" role="group" aria-label="Intervalo">
          ${[1, 3].map(p => `<button type="button" data-paso="${p}" aria-pressed="${p === op.paso}">${p === 1 ? 'Cada hora' : 'Cada 3 h'}</button>`).join('')}
        </div>` : ''}
      </div>
    </header>`;
}


/** Los botones de la cabecera (vista, sector, cota e intervalo) y el enlace
 *  de «Hora a hora» a «Por tramos». */
export function conectaControles(cont, s, op) {
  for (const el of cont.querySelectorAll('.pv-controles, .pv-ir')) {
    el.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      op.alCambiar({
        sector: b.dataset.sector || s.id,
        nivel: b.dataset.nivel || op.nivel,
        paso: b.dataset.paso ? Number(b.dataset.paso) : op.paso,
        vista: b.dataset.vista || op.vista,
      });
    };
  }
}

/**
 * Previsión hora a hora de una cota concreta (vista «Hora a hora»).
 *
 * opciones: { sector, nivel, paso, vista, iAhora, iSel,
 *             alCambiar({sector,nivel,paso,vista}), alElegirHora(i) }
 */
export function pintaPrevision(cont, doc, pano, normaliza, op) {
  if (!doc) { cont.innerHTML = ''; return; }
  // Si sólo cambia la hora mirada, la tabla es la misma: se mueve el
  // resaltado y no se rehace (rehacerla costaba cientos de milisegundos).
  const firma = JSON.stringify([op.sector, op.nivel, op.paso, op.iAhora]);
  if (cont._pintado?.doc === doc && cont._pintado.firma === firma && cont.dataset.vista === 'horas'
      && cont.querySelector('.pv-tabla')) {
    for (const c of cont.querySelectorAll('td[data-c]')) c.classList.toggle('is-sel', esSel(Number(c.dataset.c), op));
    return;
  }
  cont._pintado = { doc, firma };
  cont.dataset.vista = 'horas';
  const s = pano.sectores.find(x => x.id === op.sector) || pano.sectores[0];
  const cols = columnas(doc, op.iAhora, s.id, op.nivel, op.paso, normaliza);
  // «¿Se esquía?» con la nieve acumulada de cada día, como en «El día».
  const suelos = new Map();
  const sueloDe = f => {
    if (!suelos.has(f)) suelos.set(f, sueloDelDia(doc, f, op.iAhora, normaliza));
    return suelos.get(f);
  };
  if (!cols.length) { cont.innerHTML = ''; return; }
  const m = s.cotas[op.nivel].m;
  // Los tres días anteriores (lo medido en la XEMA) se quitan de momento:
  // la tabla empieza en «Ahora». columnasObservadas sigue aquí para
  // volver a ponerlos cuando haya mediciones de la estación.
  const obs = [];
  const O = doc.observado;
  const nO = obs.length;
  const todas = [...obs, ...cols];

  // Cabecera de días: un tramo por día, del ancho de sus columnas.
  const tramos = [];
  for (const c of todas) {
    const ult = tramos.at(-1);
    if (ult && ult.fecha === c.p.fecha) ult.n++;
    else tramos.push({ fecha: c.p.fecha, p: c.p, n: 1, obs: c.i == null });
  }
  const hoy = partes(doc.horas[op.iAhora]).fecha;
  const diaTxt = t => { const d = nombreDia(t.fecha, hoy); return ['Hoy', 'Mañana', 'Ayer'].includes(d.corto) ? `${d.corto}, ${t.p.corto} ${t.p.dia}` : `${t.p.largo} ${t.p.dia}`; };
  const corte = todas.map((c, k) => k > 0 && c.p.fecha !== todas[k - 1].p.fecha);
  const nuevoDia = corte.slice(nO);
  // «Ahora» separa lo medido de lo previsto: raya gruesa, además del rótulo.
  const td = (c, k, html, extra = '') => `<td data-c="${c.i}" class="${nuevoDia[k] ? 'pv-corte' : ''}${k === 0 && nO ? ' pv-ahora' : ''}${esSel(c.i, op) ? ' is-sel' : ''}${extra}">${html}</td>`;
  const tdO = (k, html, extra = '') => `<td class="pv-obs${corte[k] ? ' pv-corte' : ''}${extra}">${html}</td>`;
  const sd = '<span class="pv-nada" title="Sin datos">—<span class="mu-oculto">sin datos</span></span>';
  // Lo que la estación no mide: una celda para todo el tramo que lo dice.
  const sinMedir = motivo => (nO ? [`<td colspan="${nO}" class="pv-obs pv-obs-sd"><span><b>Sin datos</b>: ${motivo}</span></td>`] : []);
  const pmax = Math.max(2, ...cols.map(c => c.precip), ...obs.map(c => c.precip ?? 0));
  const est = O?.estacion;
  const vacio = nO && obs.every(c => c.c.temperatura == null && c.c.viento == null && c.precip == null);

  const obsHora = obs.map((c, k) => tdO(k, `<span class="pv-hora pv-hora--obs">${c.p.hora}${op.paso > 1 ? '' : ' h'}</span>`));
  const obsTemp = !nO ? [] : obs.some(c => c.c.temperatura != null)
    ? [`<td colspan="${nO}" class="pv-td-curva pv-obs">${curvaTemperatura(obs, ' pv-curva--obs')}</td>`]
    : sinMedir('la estación no ha publicado temperatura');
  const obsViento = obs.map((c, k) => tdO(k, c.c.viento == null ? sd
    : `<span class="pv-viento pv-viento--${vientoEnCristiano(c.c.viento, c.c.rachas).id}">${flecha(c.c.direccion)}${Math.round(c.c.viento)}</span><small>${rumbo(c.c.direccion)}</small>`));
  const obsRacha = obs.map((c, k) => tdO(k, c.racha == null ? sd
    : `<span class="pv-racha${c.racha >= 60 ? ' is-fuerte' : ''}">${Math.round(c.racha)}</span>`));
  // El pluviómetro mide agua, no si cayó como nieve: sólo mm.
  const obsPrecip = obs.map((c, k) => (c.precip == null ? tdO(k, sd)
    : c.precip < 0.05 ? tdO(k, '<span class="pv-nada">·</span>')
    : tdO(k, `<span class="pv-barra pv-barra--obs" style="height:${Math.max(3, Math.round((c.precip / pmax) * 26))}px"></span>
        <span class="pv-mm">${dec(c.precip)} mm</span>`, ' pv-td-precip')));

  const filas = [
    ['Hora', obsHora, cols.map((c, k) => td(c, k,
      `<button type="button" class="pv-hora" data-i="${c.i}" aria-label="Ver la montaña ${c.p.corto} a las ${c.p.hora} h">${k === 0 ? 'Ahora' : c.p.hora + (op.paso > 1 ? '' : ' h')}</button>`))],
    ['Cielo', sinMedir('la estación no observa el cielo'), cols.map((c, k) => {
      const noche = c.p.hora < 8 || c.p.hora > 19;
      return td(c, k, `<span title="${esc(c.c.cielo.texto)}">${iconoLineal(iconoCota(c.c, noche), 24)}</span>`);
    })],
    ['Temperatura', obsTemp, [`<td colspan="${cols.length}" class="pv-td-curva${nO ? ' pv-ahora' : ''}">${curvaTemperatura(cols)}</td>`]],
    // Lo observado también: la misma fórmula con la temperatura y el viento
    // medidos en la estación (derivada, no medida).
    [FILA_SENS, obs.map((c, k) => tdO(k, sensHTML(sensacionTermica(c.c.temperatura, c.c.viento), c.c.temperatura))),
      cols.map((c, k) => td(c, k, sensHTML(c.c.sensacion, c.c.temperatura)))],
    ['Viento <small>km/h</small>', obsViento, cols.map((c, k) => td(c, k,
      `<span class="pv-viento pv-viento--${c.c.viento_cat.id}">${flecha(c.c.direccion)}${Math.round(c.c.viento ?? 0)}</span><small>${rumbo(c.c.direccion)}</small>`))],
    ['Rachas <small>km/h</small>', obsRacha, cols.map((c, k) => td(c, k,
      `<span class="pv-racha${c.racha >= 60 ? ' is-fuerte' : ''}">${Math.round(c.racha)}</span>`))],
    [`Precipitación <small>lluvia en mm, nieve en cm${op.paso > 1 ? ' / 3 h' : ''}</small>`, obsPrecip, cols.map((c, k) => {
      if (c.precip < 0.05) return td(c, k, '<span class="pv-nada">·</span>');
      const tipo = c.c.tipoPrecip === 'nieve' || (c.c.tipoPrecip !== 'aguanieve' && c.nieve > 0.02) ? 'nieve'
        : c.c.tipoPrecip === 'aguanieve' ? 'aguanieve' : 'lluvia';
      const alto = Math.max(3, Math.round((c.precip / pmax) * 26));
      return td(c, k, `<span class="pv-barra pv-barra--${tipo}" style="height:${alto}px"></span>
        ${precipHTML(c.precip, c.nieve, tipo)}`, ' pv-td-precip');
    })],
    ['Cota de nieve <small>m</small>', sinMedir('no se mide'), cols.map((c, k) => td(c, k,
      c.sec.cotaNieve == null ? '—' : `<span class="pv-cn${c.sec.cotaNieve <= m ? ' is-debajo' : ''}">${miles(c.sec.cotaNieve)}</span>`))],
    // En kilómetros y no en palabras: «Excelente» no cabía en la columna y
    // la cifra dice más (0,3 km es niebla; 20+ es día limpio).
    ['Visibilidad <small>km</small>', sinMedir('la estación no la mide'), cols.map((c, k) => td(c, k,
      `<span class="pv-vis pv-vis--${c.c.visibilidadCat.id}" title="${esc(c.c.visibilidadCat.texto)}">${km(c.c.visibilidad)}</span>`))],
    ['A tener en cuenta', sinMedir('es de la previsión'), cols.map((c, k) => td(c, k,
      chipEsquia(seEsquia(c.valor, sueloDe(c.p.fecha)))))],
  ];

  // El desplazamiento se mide desde «Ahora», no desde el borde: al cambiar de
  // sector o de cota la tabla se repinta y sigue mirando el mismo momento.
  const antes = cont.querySelector('.pv-tabla-wrap');
  const desdeAhora = antes?.dataset.paso === String(op.paso) ? antes.scrollLeft - xAhora(antes) : 0;

  cont.innerHTML = `
    ${cabeceraPrevision(pano, s, op)}
    ${op.arriba || ''}
    <div class="pv-tabla-wrap" tabindex="0" data-paso="${op.paso}" aria-label="Tabla de previsión, desplazable en horizontal${nO ? '; hacia atrás, lo observado en los tres días anteriores' : ''}">
      <table class="pv-tabla" style="--col:${COL}px">
        <colgroup><col class="pv-col-etq">${todas.map(() => '<col>').join('')}</colgroup>
        <thead>
          ${nO ? `<tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Naturaleza del dato</span></th>
            <th scope="colgroup" colspan="${nO}" class="pv-obs"><span><i class="mu-natur mu-natur--obs">Observado</i>
              ${O.error || vacio ? 'Sin datos de la XEMA' : `XEMA ${esc(est.nombre)}, ${miles(est.m)} m, últimos 3 días`}</span></th>
            <th scope="colgroup" colspan="${cols.length}" class="pv-ahora"><span><i class="mu-natur mu-natur--prev">Previsión</i>
              ${esc(s.nombre)}, ${miles(m)} m</span></th></tr>` : ''}
          <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Dato</span></th>${tramos.map((t, k) =>
            `<th scope="colgroup" colspan="${t.n}"${t.obs ? ' class="pv-obs"' : k && tramos[k - 1].obs ? ' class="pv-ahora"' : ''}><span>${esc(diaTxt(t))}</span></th>`).join('')}</tr>
        </thead>
        <tbody>${filas.map(([etq, pasado, celdas]) => `<tr><th scope="row">${etq}</th>${pasado.join('')}${celdas.join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    ${nO && (O.error || vacio) ? '<p class="pv-nota">La XEMA no ha dado datos en esta actualización: hacia atrás no hay medidas.</p>' : ''}
    <details class="pv-comoleer">
      <summary>Cómo se lee</summary>
      <p class="pv-nota">Datos del punto de ${esc(s.cotas[op.nivel].ref || s.nombre)}. Elige una hora para ver la montaña
        en ese momento. La cota de nieve es una estimación y la sensación térmica, una fórmula (viento a 10 m, por debajo
        de 10 °C).${nO && !(O.error || vacio) ? ` Hacia atrás, lo medido en ${esc(est.nombre)} (XEMA, ${miles(est.m)} m): un
        punto concreto, no la cota elegida; «Sin datos» es que no lo mide o aún no lo ha publicado.` : ''}</p>
    </details>
    ${doc.largo ? `<p class="pv-nota pv-ir">Del día 4 en adelante, con menos detalle:
      <button type="button" class="pv-ir__btn" data-vista="tramos">ver «Por tramos»</button></p>` : ''}`;

  conectaControles(cont, s, op);
  cont.querySelector('.pv-tabla').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (b) op.alElegirHora(Number(b.dataset.i));
  };
  // Al abrir, «Ahora» pegado a los rótulos: lo pasado queda a la izquierda.
  // (Los rótulos de día y tramo se pegan a la columna de rótulos con --etq,
  // fijo en el CSS: medirlo aquí y escribirlo en el contenedor obligaba a
  // recalcular el estilo de las ~2.800 celdas y a maquetar otra vez.)
  const wrap = cont.querySelector('.pv-tabla-wrap');
  wrap.scrollLeft = xAhora(wrap) + desdeAhora;
}

/** ¿La columna que empieza en la hora `i` contiene la hora mirada? */
function esSel(i, op) {
  return i === op.iSel || (op.paso > 1 && op.iSel >= i && op.iSel < i + op.paso);
}

/** Cuánto hay que desplazar la tabla para que «Ahora» quede junto a la
 *  columna de rótulos (0 si no hay tramo observado). Se mide: fijar el
 *  desplazamiento ya obliga a maquetar, así que medir no añade otra vez. */
function xAhora(wrap) {
  const td = wrap.querySelector('td.pv-ahora');
  const etq = wrap.querySelector('th[scope="row"]');
  if (!td || !etq) return 0;
  return td.getBoundingClientRect().left - wrap.getBoundingClientRect().left + wrap.scrollLeft
    - etq.getBoundingClientRect().width;
}
