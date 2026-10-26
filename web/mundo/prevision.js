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

import { icono, iconoCota, iconoLineal, pestanasDia } from './ui.js';
import { cotaNieve, estadoCielo, sensacionTermica, vientoEnCristiano } from './meteo.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const miles = n => Math.round(n).toLocaleString('es-ES');
const grados = t => (t == null ? '—' : `${Math.round(t)}°`);
/** Sensación térmica en una celda. Destacada (cifra en negrita, no sólo
 *  color) cuando el viento la baja 3 °C o más, o cuando pasa de −15 °C. */
export const sensHTML = (s, t) => (s == null ? '<span class="pv-nada" title="Sin datos">—<span class="mu-oculto">sin datos</span></span>'
  : `<span class="pv-sens${s <= -15 ? ' is-muyfria' : t != null && t - s >= 3 ? ' is-fria' : ''}">${grados(s)}</span>`);
const FILA_SENS = 'Sensación <small>°C · por el viento</small>';

/** Horas de esquí que se valoran: de 9 a 17 h. Es el día útil de una
 *  estación del Pirineo; no es el horario oficial de Baqueira. */
export const DIA_ESQUI = { desde: 9, hasta: 17 };

/* ------------------------------------------------------------ calendario */

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «2026-10-15T14:00» en sus partes, sin pasar por Date: es hora de pared
 *  de Madrid y Date la reinterpretaría en la zona del navegador. */
export function partes(iso) {
  const [f, h] = iso.split('T');
  const [y, m, d] = f.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { fecha: f, hora: Number(h.slice(0, 2)), dia: d, mes: m,
           corto: DIAS[dow], largo: DIAS_LARGOS[dow] };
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

/** Cómo está una cota para esquiar, siempre con su motivo. */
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
  return { nivel, motivo };
}

/** Un sector se esquía en sus cotas media y alta: manda la peor de las dos. */
export function valoraSector(sec) {
  const a = valoraCota(sec.cotas.alta), m = valoraCota(sec.cotas.media);
  return a.nivel >= m.nivel ? a : m;
}

/** «¿Se esquía?», la única valoración de la web (El día, Previsión y
 *  Semana): la del tiempo (valoraCota o valoraSector) y, encima, la nieve
 *  acumulada de sueloDelDia: sin nieve, ✕; con poca, como mucho ▲. «Sin
 *  datos» de nieve no la cambia: no es «sin nieve». */
export function seEsquia(v, suelo) {
  if (!v) return null;
  if (suelo?.estado === 'sin_nieve') return { nivel: 2, motivo: 'sin nieve acumulada' };
  if (suelo?.estado === 'poca' && v.nivel < 1) return { nivel: 1, motivo: 'poca nieve acumulada' };
  return v;
}

/** La pastilla de «¿Se esquía?»: símbolo y texto, no sólo color. */
export const chipEsquia = v => `<span class="pv-chip pv-chip--${NIVELES[v.nivel].id}" title="${esc(NIVELES[v.nivel].texto + (v.motivo ? ': ' + v.motivo : ''))}">${simbolo(v.nivel)}<span class="mu-oculto">${NIVELES[v.nivel].texto}${v.motivo ? ', ' + v.motivo : ''}</span></span>`;

/** La estación entera: el nivel que alcanzan al menos tres de los cuatro
 *  sectores. Un sector con niebla no estropea el día si los otros tres
 *  están bien, y así lo vería cualquiera que conozca la estación. */
function valoraEstacion(estado) {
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
    cotaNieve: rango(cotasNieve), horasNiebla: horasNiebla.length,
    nieblaBase: nieblaBase.length ? { desde: nieblaBase[0].hora, hasta: nieblaBase.at(-1).hora } : null,
  };
}

/** Primera hora con precipitación en cota media, a partir de iDesde. */
function proximaPrecip(doc, iDesde, normaliza) {
  for (let i = iDesde; i < doc.horas.length; i++) {
    const estado = normaliza(doc, i);
    const secs = Object.values(estado.sectores);
    const con = secs.filter(s => (s.cotas.media.precipitacion ?? 0) >= 0.2);
    if (con.length >= 2) {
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
 *  estado: sin_nieve | poca | hay | sin_datos («sin datos» no es «sin nieve»). */
export function sueloDelDia(doc, fecha, iAhora, normaliza) {
  const s = doc.nieve_suelo;
  if (!s || s.cm == null) return { estado: 'sin_datos', cm: null, medido: null, nueva: 0, s };
  let nueva = 0;
  for (let i = Math.max(0, iAhora); i < doc.horas.length; i++) {
    if (partes(doc.horas[i]).fecha > fecha) break;
    const secs = Object.values(normaliza(doc, i).sectores);
    nueva += Math.max(...secs.map(x => x.cotas.alta.nieve ?? 0));
  }
  const cm = s.cm + nueva, u = s.umbrales_cm;
  return { estado: cm < u.sin_nieve ? 'sin_nieve' : cm < u.esquiable ? 'poca' : 'hay',
           cm: Math.round(cm), medido: s.cm, nueva, s };
}

/** El mismo suelo con más nieve prevista encima: días 4 a 7, que no están
 *  en las horas de sueloDelDia. */
export function sueloMas(suelo, cm) {
  if (!suelo || suelo.estado === 'sin_datos') return suelo;
  const u = suelo.s.umbrales_cm, t = suelo.cm + cm;
  return { ...suelo, cm: Math.round(t), estado: t < u.sin_nieve ? 'sin_nieve' : t < u.esquiable ? 'poca' : 'hay' };
}

/** La frase que leería un amigo que conoce la estación. Sin nieve en el
 *  suelo no hay día de esquí, haga el tiempo que haga. */
function titular(r, dia, suelo) {
  const cuando = dia.largo === 'hoy' ? 'Hoy' : dia.largo[0].toUpperCase() + dia.largo.slice(1);
  if (suelo.estado === 'sin_nieve') {
    return `${cuando} no se puede esquiar: no hay nieve acumulada.`;
  }
  if (suelo.estado === 'poca') {
    return `${cuando}, poca nieve para esquiar: sólo se esquiaría donde la estación tenga nieve fabricada, y COTA no tiene su parte.`;
  }
  const sinDato = suelo.estado === 'sin_datos' ? ' Sin dato de nieve acumulada.' : '';
  return titularTiempo(r, cuando) + sinDato;
}

function titularTiempo(r, cuando) {
  const todo = r.buena && r.buena.n === r.horas.length;
  const nieve = r.nieveTotal >= 1 ? ` Nieve nueva arriba: unos ${Math.round(r.nieveTotal)} cm.` : '';
  if (todo) {
    const cielo = masFrecuente(r.horas.map(h => h.estado.sectores.baqueira?.cotas.alta.cielo.texto
      ?? Object.values(h.estado.sectores)[0].cotas.alta.cielo.texto));
    return `${cuando}, buen día de esquí de principio a fin: ${(cielo || 'tiempo estable').toLowerCase()} y sin viento que moleste.${nieve}`;
  }
  if (r.buena) {
    const antes = r.buena.ini > 0, despues = r.buena.fin < r.horas.length - 1;
    const resto = r.motivo ? `${antes && !despues ? 'Antes' : despues && !antes ? 'Después' : 'El resto del día'}, ${r.motivo}.` : '';
    const cuandoFranja = r.buena.n === 1 ? `a las ${r.buena.desde} h` : `de ${r.buena.desde} a ${r.buena.hasta} h`;
    return `${cuando}, lo mejor es ${cuandoFranja}. ${resto}${nieve}`.trim();
  }
  if (r.pasable) {
    return `${cuando} no hay ninguna franja limpia: ${r.motivo || 'condiciones justas'} en buena parte de la estación. Lo más llevadero, ${r.pasable.n === 1 ? `a las ${r.pasable.desde} h` : `de ${r.pasable.desde} a ${r.pasable.hasta} h`}.${nieve}`;
  }
  return `${cuando}, día malo para esquiar: ${r.motivo || 'mal tiempo'} en casi toda la estación.${nieve}`;
}

/* ------------------------------------------------------------- pintado */

export const simbolo = n => `<i class="pv-sim pv-sim--${NIVELES[n].id}" aria-hidden="true">${NIVELES[n].simbolo}</i>`;

export const IC = {
  termo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4.5a2 2 0 0 1 4 0v9.2a4 4 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 10v6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  viento: '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"><path d="M3 9h11a2.6 2.6 0 1 0-2.6-2.6"/><path d="M3 14h7.5a2.4 2.4 0 1 1-2.4 2.4"/></g></svg>',
  gota: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3 4 5.5 7.1 5.5 10.2a5.5 5.5 0 0 1-11 0C6.5 10.6 9 7.5 12 3.5z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  nieve: '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></g></svg>',
  ojo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>',
};

export function dato(icono_, etq, valor, pie) {
  return `<div class="pv-dato">
    <div class="pv-dato__etq">${icono_}${etq}</div>
    <div class="pv-dato__val">${valor}</div>
    <div class="pv-dato__pie">${pie}</div>
  </div>`;
}

/**
 * Bloque «El día en Baqueira»: frase, mejor franja, cuatro datos y la
 * valoración hora a hora por sector.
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

  const suelo = sueloDelDia(doc, fecha, op.iAhora, normaliza);
  const sinNieve = suelo.estado === 'sin_nieve' || suelo.estado === 'poca';
  const f = r.buena || r.pasable;
  const nivelFranja = sinNieve ? (suelo.estado === 'poca' ? 1 : 2) : r.buena ? 0 : r.pasable ? 1 : 2;
  const franjaEtq = sinNieve ? 'Nieve acumulada' : 'Mejor momento para subir';
  const franjaTxt = sinNieve ? (suelo.estado === 'poca' ? `Poca · ${suelo.cm} cm` : `Sin nieve · ${suelo.cm} cm`)
    : !f ? 'Ninguna' : f.n === 1 ? `A las ${f.desde} h` : `${f.desde}–${f.hasta} h`;
  // La nieve acumulada sale una sola vez en la portada: aquí. Sin nieve es
  // lo primero que hay que saber; con nieve, va al lado del mejor momento.
  // es-ES no agrupa los números de cuatro cifras: el punto se pone a mano.
  const nieveDonde = suelo.cm != null && suelo.s?.estacion
    ? `Nieve natural medida en ${suelo.s.estacion.nombre} (${String(Math.round(suelo.s.estacion.m)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} m)${suelo.nueva >= 1 ? ', más la prevista' : ''}. No es el parte de la estación`
    : 'El sensor de nieve no ha dado lecturas';
  const franjaPie = sinNieve
    ? nieveDonde
    : r.buena
    ? (r.buena.n === r.horas.length ? 'Todo el día en buenas condiciones' : `${r.buena.n} h seguidas en buenas condiciones`)
    : r.pasable ? `Sin horas buenas; ésta es la menos mala` : 'Ninguna hora aceptable';

  const ultimo = r.horas.at(-1).i;
  const prox = r.precipTotal < 0.3 ? proximaPrecip(doc, ultimo + 1, normaliza) : null;
  const precipVal = r.precipTotal < 0.3 ? 'Seco'
    : r.nieveTotal >= 1 ? `${Math.round(r.nieveTotal)} cm de nieve`
    : `${r.precipTotal.toFixed(r.precipTotal < 10 ? 1 : 0).replace('.', ',')} mm`;
  const precipPie = r.precipTotal < 0.3
    ? (prox ? `Próxima: ${prox.p.corto} ${hh(prox.p.hora)}, ${prox.nieve ? 'nieve' : prox.agua ? 'aguanieve' : 'lluvia'}${prox.cotaNieve ? ` · cota de nieve ${miles(prox.cotaNieve)} m` : ''}`
            : `Sin precipitación en lo que cubre la previsión`)
    : (r.cotaNieve ? `Cota de nieve ${miles(r.cotaNieve[0])}${r.cotaNieve[1] - r.cotaNieve[0] > 150 ? `–${miles(r.cotaNieve[1])}` : ''} m` : 'Cota de nieve sin dato');

  const visVal = r.horasNiebla === 0 ? (r.nieblaBase ? 'Niebla abajo' : 'Buena') : `${r.horasNiebla} h con niebla`;
  const visPie = r.horasNiebla === 0
    ? (r.nieblaBase ? `En la base de ${r.nieblaBase.desde} a ${r.nieblaBase.hasta} h; arriba, despejado` : 'Sin niebla en las cotas que se esquían')
    : 'En cota media o alta de algún sector';

  const sectores = pano.sectores.map(s => s.id);
  const nombre = Object.fromEntries(pano.sectores.map(s => [s.id, s.nombre]));
  const cab = r.horas.map(h => `<th scope="col"><span>${h.hora}</span></th>`).join('');
  const fila = id => `<tr><th scope="row">${esc(nombre[id])}</th>${r.horas.map(h => {
    const sec = h.estado.sectores[id];
    const v = seEsquia(valoraSector(sec), suelo);
    const etq = `${nombre[id]}, ${h.hora} h: ${NIVELES[v.nivel].texto}${v.motivo ? `, ${v.motivo}` : ''}`;
    return `<td><button type="button" class="pv-celda pv-celda--${NIVELES[v.nivel].id}${h.i === op.iSel ? ' is-sel' : ''}"
      data-i="${h.i}" data-sector="${id}" title="${esc(etq)}" aria-label="${esc(etq)}">${simbolo(v.nivel)}</button></td>`;
  }).join('')}</tr>`;

  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--prev">Previsión</span> El día en la estación</p>
      <h2 class="mu-cap__tit">${esc(titular(r, dia, suelo))}</h2>
      ${pestanasDia('hoy', dias, fecha)}
    </header>
    <div role="tabpanel" id="hoy-panel" aria-labelledby="hoy-dia-${fecha}">
    <div class="pv-resumen${sinNieve ? '' : ' pv-resumen--6'}">
      <div class="pv-franja pv-franja--${NIVELES[nivelFranja].id}">
        <div class="pv-dato__etq">${franjaEtq}</div>
        <div class="pv-franja__val">${simbolo(nivelFranja)}${franjaTxt}</div>
        <div class="pv-dato__pie">${franjaPie}</div>
      </div>
      ${sinNieve ? '' : dato(IC.nieve, 'Nieve acumulada', suelo.cm == null ? 'Sin dato' : `${suelo.cm} cm`, nieveDonde)}
      ${dato(IC.termo, 'Temperatura', r.tAlta ? `${grados(r.tAlta[0])} a ${grados(r.tAlta[1])}` : '—',
             `En cotas altas · en la base ${r.tBaja ? `${grados(r.tBaja[0])} a ${grados(r.tBaja[1])}` : '—'}`)}
      ${dato(IC.viento, 'Rachas arriba', r.racha ? `${Math.round(r.racha.kmh)} km/h` : '—',
             r.racha ? `Máxima a las ${r.racha.hora} h en ${esc(r.racha.sector)} · ${esc(r.racha.cat.texto.toLowerCase())}` : '')}
      ${dato(IC.gota, 'Precipitación', precipVal, esc(precipPie))}
      ${dato(IC.ojo, 'Visibilidad', visVal, visPie)}
    </div>
    <div class="pv-mapa">
      <div class="pv-mapa__cab">
        <h3>¿Se esquía? Hora a hora, por sector</h3>
        <p class="pv-leyenda">${NIVELES.map((n, k) => `<span>${simbolo(k)}${n.texto}</span>`).join('')}
          <span class="pv-leyenda__nota">Valoración COTA del tiempo en cotas media y alta (viento, precipitación y niebla) y de la nieve acumulada. No es el parte de la estación.</span></p>
      </div>
      <div class="pv-mapa__scroll">
        <table class="pv-rejilla">
          <thead><tr><th scope="col"><span class="mu-oculto">Sector</span></th>${cab}</tr></thead>
          <tbody>${sectores.map(fila).join('')}</tbody>
        </table>
      </div>
      <p class="pv-mapa__pista">Elige una hora para ver la montaña en ese momento.</p>
    </div>
    </div>`;

  cont.querySelector('.pv-dias').onclick = e => {
    const b = e.target.closest('button[data-fecha]');
    if (b) op.alElegirDia(b.dataset.fecha);
  };
  cont.querySelector('.pv-rejilla').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (b) op.alElegirHora(Number(b.dataset.i), b.dataset.sector);
  };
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

/** El tramo largo con la forma de un documento de horas, para que
 *  normaliza() saque cielo, fase, viento y visibilidad con las mismas reglas.
 *  La precipitación del bloque se pasa a mm/h (lo que esperan esas reglas);
 *  los totales se leen aparte, de la serie original. */
export function docLargo(doc) {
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
  return { ...doc, horas: L.horas, horas_utc: L.horas_utc, sectores };
}

// En un bloque de 6 h manda la fase que decide el motor con la temperatura
// en la cota (la regla de intensidad por hora no vale para un total de 6 h).
export const FASE = { nieve: 'nieve', mixta: 'aguanieve', lluvia: 'lluvia' };

export const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, k) => (k === 1 ? v - 1 : +v)))
  - Date.UTC(...a.split('-').map((v, k) => (k === 1 ? v - 1 : +v)))) / 864e5);

/**
 * Días 4 a 14 en una sola tabla: bloques de 6 h hasta el día 7 y, desde el
 * día 8, una columna por día rotulada «Tendencia». Mismo sector y cota que la
 * tabla por horas. Sin semáforo ni visibilidad en la tendencia: a más de una
 * semana sería precisión que no hay.
 */
function tablaLargo(doc, s, nivel, normaliza, suelo0) {
  const L = doc.largo;
  const largo = doc.sectores[s.id]?.cotas[nivel]?.largo;
  if (!L || !largo) return '';
  const hoy = doc.horas[0].slice(0, 10);
  const numDia = f => diasEntre(hoy, f) + 1;
  const desdeT = L.dia_tendencia ?? 8;
  const d6 = docLargo(doc);

  const cols6 = [];
  L.horas.forEach((h, k) => {
    if (numDia(L.dia[k]) >= desdeT || largo.series.temperatura[k] == null) return;
    const c = normaliza(d6, k).sectores[s.id];
    const fin = partes(h).hora;
    const medio = (fin + 21) % 24;                 // el bloque acaba en `fin`
    cols6.push({ k, fin, dia: L.dia[k], sec: c, c: c.cotas[nivel], noche: medio < 8 || medio > 19,
                 mm: largo.series.precipitacion[k] ?? 0, cm: largo.series.nieve[k] ?? 0 });
  });
  // «¿Se esquía?» suma la nieve de los bloques a la acumulada al final de las
  // horas, como hace «Semana» tramo a tramo.
  let acum = 0;
  for (const c of cols6) { acum += c.cm; c.suelo = sueloMas(suelo0, acum); }
  const D = largo.dias;
  const colsT = L.dias.map((f, k) => ({ f, k }))
    .filter(({ f, k }) => numDia(f) >= desdeT && D.tMax[k] != null);
  if (!cols6.length && !colsT.length) return '';

  const grupos = [];
  for (const c of cols6) {
    const ult = grupos.at(-1);
    if (ult && ult.dia === c.dia) ult.n++;
    else grupos.push({ dia: c.dia, n: 1 });
  }
  const p = f => partes(`${f}T00:00`);
  const corte = (k, lista) => (k > 0 && lista[k].dia !== lista[k - 1].dia ? 'pv-corte' : '');
  const td6 = (k, html, extra = '') => `<td class="${corte(k, cols6)}${extra}">${html}</td>`;
  const tdT = (k, html) => `<td class="pv-tend${k === 0 ? ' pv-corte' : ''}">${html}</td>`;
  const sinValor = t => `<span class="pv-nada" title="${t}">—</span>`;

  const tipoDia = k => ((D.nieve[k] ?? 0) >= 0.5 ? 'nieve' : (D.precipitacion[k] ?? 0) >= 0.5 ? 'lluvia' : 'ninguna');
  const filas = [
    ['Hasta las', cols6.map((c, k) => td6(k, hh(c.fin))), colsT.map((c, k) => tdT(k, '<small>día</small>'))],
    ['Cielo', cols6.map((c, k) => td6(k, `<span title="${esc(c.c.cielo.texto)}">${iconoLineal(iconoCota(c.c, c.noche), 24)}</span>`)),
      colsT.map((c, k) => {
        const tipo = tipoDia(c.k);
        const id = tipo !== 'ninguna' ? tipo : estadoCielo(D.nubosidad[c.k]).id;
        return tdT(k, `<span title="${esc(estadoCielo(D.nubosidad[c.k]).texto)}">${iconoLineal(id, 24)}</span>`);
      })],
    ['Temperatura', cols6.map((c, k) => td6(k, `<span class="pv-t">${grados(c.c.temperatura)}</span>`)),
      colsT.map((c, k) => tdT(k, `<span class="pv-t">${grados(D.tMax[c.k])}</span><small> / ${grados(D.tMin[c.k])}</small>
        <small class="pv-margen" title="Entre qué valores se mueven los modelos ese día">${grados(D.tMinModelos[c.k])} a ${grados(D.tMaxModelos[c.k])}</small>`))],
    [FILA_SENS, cols6.map((c, k) => td6(k, sensHTML(c.c.sensacion, c.c.temperatura))),
      colsT.map((c, k) => tdT(k, sinValor('La sensación térmica no se resume por día')))],
    ['Viento <small>km/h</small>', cols6.map((c, k) => td6(k,
      `<span class="pv-viento pv-viento--${c.c.viento_cat.id}">${flecha(c.c.direccion)}${Math.round(c.c.viento ?? 0)}</span><small>${rumbo(c.c.direccion)}</small>`)),
      colsT.map((c, k) => tdT(k, `${Math.round(D.viento[c.k] ?? 0)}<small>máx.</small>`))],
    ['Rachas <small>km/h</small>', cols6.map((c, k) => td6(k,
      `<span class="pv-racha${(c.c.rachas ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(c.c.rachas ?? 0)}</span>`)),
      colsT.map((c, k) => tdT(k, `<span class="pv-racha${(D.rachas[c.k] ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(D.rachas[c.k] ?? 0)}</span>`))],
    ['Precipitación <small>lluvia mm · nieve cm</small>',
      // Sin fase, el motor la da por inapreciable (por debajo de su umbral).
      cols6.map((c, k) => td6(k, c.c.fase ? precipHTML(c.mm, c.cm, FASE[c.c.fase])
        : '<span class="pv-nada">·</span>', ' pv-td-precip')),
      colsT.map((c, k) => tdT(k, tipoDia(c.k) === 'ninguna' ? '<span class="pv-nada">·</span>'
        : precipHTML(D.precipitacion[c.k] ?? 0, D.nieve[c.k] ?? 0, tipoDia(c.k))))],
    ['Cota de nieve <small>m</small>', cols6.map((c, k) => td6(k,
      c.sec.cotaNieve == null ? '—' : `<span class="pv-cn${c.sec.cotaNieve <= s.cotas[nivel].m ? ' is-debajo' : ''}">${miles(c.sec.cotaNieve)}</span>`)),
      colsT.map((c, k) => { const cn = cotaNieve(D.congelacion[c.k]);
        return tdT(k, cn == null ? '—' : `<span class="pv-cn${cn <= s.cotas[nivel].m ? ' is-debajo' : ''}">${miles(cn)}</span>`); })],
    ['Visibilidad <small>km</small>', cols6.map((c, k) => td6(k,
      `<span class="pv-vis pv-vis--${c.c.visibilidadCat.id}" title="${esc(c.c.visibilidadCat.texto)}">${km(c.c.visibilidad)}</span>`)),
      colsT.map((c, k) => tdT(k, sinValor('La visibilidad no se resume por día')))],
    ['¿Se esquía?', cols6.map((c, k) => td6(k, chipEsquia(seEsquia(valoraCota(c.c), c.suelo)))),
      colsT.map((c, k) => tdT(k, sinValor('Sin valoración a más de una semana')))],
  ];

  return `
    <div class="pv-largo">
      <h3 class="pv-largo__tit">Días ${L.primer_dia ?? 4} a ${numDia(colsT.length ? colsT.at(-1).f : cols6.at(-1).dia)}</h3>
      <div class="pv-tabla-wrap" tabindex="0" aria-label="Previsión de los días siguientes, desplazable en horizontal">
        <table class="pv-tabla pv-tabla--largo" style="--col:${COL}px">
          <colgroup><col class="pv-col-etq">${cols6.map(() => '<col>').join('')}${colsT.map(() => '<col class="pv-col-tend">').join('')}</colgroup>
          <thead>
            <tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Tramo</span></th>
              ${cols6.length ? `<th scope="colgroup" colspan="${cols6.length}"><span>Cada 6 h</span></th>` : ''}
              ${colsT.length ? `<th scope="colgroup" colspan="${colsT.length}" class="pv-tend pv-corte"><span>Tendencia</span></th>` : ''}</tr>
            <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Día</span></th>
              ${grupos.map(g => `<th scope="colgroup" colspan="${g.n}"><span>${esc(`${p(g.dia).largo} ${p(g.dia).dia}`)}</span></th>`).join('')}
              ${colsT.map((c, k) => `<th scope="col" class="pv-tend${k === 0 ? ' pv-corte' : ''}"><span>${esc(`${p(c.f).corto} ${p(c.f).dia}`)}</span></th>`).join('')}</tr>
          </thead>
          <tbody>${filas.map(([etq, a, b]) => `<tr><th scope="row">${etq}</th>${a.join('')}${b.join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
      <p class="pv-nota">Hasta el día ${desdeT - 1}, bloques de 6 h: la hora es cuándo acaba el bloque, y la lluvia
        y la nieve son el total del bloque. Desde el día ${desdeT}, <strong>tendencia</strong>: un valor por día para ver si
        viene un cambio de tiempo, no para planificar. Máxima y mínima salen de cuatro valores cada 6 h; debajo, entre qué
        temperaturas se mueven los modelos ese día. COTA todavía no ha medido cuánto acierta a estos plazos: lo está midiendo.</p>
    </div>`;
}

/**
 * Previsión horaria de una cota concreta.
 *
 * opciones: { sector, nivel, paso, iAhora, iSel, alCambiar({sector,nivel,paso}), alElegirHora(i) }
 */
export function pintaPrevision(cont, doc, pano, normaliza, op) {
  if (!doc) { cont.innerHTML = ''; return; }
  // Si sólo cambia la hora mirada, la tabla es la misma: se mueve el
  // resaltado y no se rehace (rehacerla costaba cientos de milisegundos).
  const firma = JSON.stringify([op.sector, op.nivel, op.paso, op.iAhora]);
  if (cont._pintado?.doc === doc && cont._pintado.firma === firma && cont.querySelector('.pv-tabla')) {
    for (const c of cont.querySelectorAll('td[data-c]')) c.classList.toggle('is-sel', esSel(Number(c.dataset.c), op));
    return;
  }
  cont._pintado = { doc, firma };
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
  const ETQ = { alta: 'Alta', media: 'Media', baja: 'Base' };
  // Los tres días anteriores, a la izquierda de «Ahora»: lo medido en la
  // XEMA, en su estación y su altitud, que no son las de la cota elegida.
  const obs = columnasObservadas(doc, op.iAhora, op.paso);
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
  const diaTxt = t => { const d = nombreDia(t.fecha, hoy); return ['Hoy', 'Mañana', 'Ayer'].includes(d.corto) ? `${d.corto} · ${t.p.corto} ${t.p.dia}` : `${t.p.largo} ${t.p.dia}`; };
  const corte = todas.map((c, k) => k > 0 && c.p.fecha !== todas[k - 1].p.fecha);
  const nuevoDia = corte.slice(nO);
  // «Ahora» separa lo medido de lo previsto: raya gruesa, además del rótulo.
  const td = (c, k, html, extra = '') => `<td data-c="${c.i}" class="${nuevoDia[k] ? 'pv-corte' : ''}${k === 0 && nO ? ' pv-ahora' : ''}${esSel(c.i, op) ? ' is-sel' : ''}${extra}">${html}</td>`;
  const tdO = (k, html, extra = '') => `<td class="pv-obs${corte[k] ? ' pv-corte' : ''}${extra}">${html}</td>`;
  const sd = '<span class="pv-nada" title="Sin datos">—<span class="mu-oculto">sin datos</span></span>';
  // Lo que la estación no mide: una celda para todo el tramo que lo dice.
  const sinMedir = motivo => (nO ? [`<td colspan="${nO}" class="pv-obs pv-obs-sd"><span><b>Sin datos</b> · ${motivo}</span></td>`] : []);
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
      return td(c, k, `<span title="${esc(c.c.cielo.texto)}">${icono(iconoCota(c.c, noche), 26)}</span>`);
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
    [`Precipitación <small>lluvia mm · nieve cm${op.paso > 1 ? ' / 3 h' : ''}</small>`, obsPrecip, cols.map((c, k) => {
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
    ['¿Se esquía?', sinMedir('la valoración es de la previsión'), cols.map((c, k) => td(c, k,
      chipEsquia(seEsquia(c.valor, sueloDe(c.p.fecha)))))],
  ];

  // El desplazamiento se mide desde «Ahora», no desde el borde: al cambiar de
  // sector o de cota la tabla se repinta y sigue mirando el mismo momento.
  const antes = cont.querySelector('.pv-tabla-wrap');
  const desdeAhora = antes?.dataset.paso === String(op.paso) ? antes.scrollLeft - xAhora(antes) : 0;

  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--prev">Previsión</span> Próximas horas</p>
      <h2 class="mu-cap__tit">${esc(s.nombre)}, a ${miles(m)} m</h2>
      <div class="pv-controles">
        <div class="pv-seg" role="group" aria-label="Sector">
          ${pano.sectores.map(x => `<button type="button" data-sector="${x.id}" aria-pressed="${x.id === s.id}" translate="no">${esc(x.nombre)}</button>`).join('')}
        </div>
        <div class="pv-seg" role="group" aria-label="Cota">
          ${['alta', 'media', 'baja'].map(n => `<button type="button" data-nivel="${n}" aria-pressed="${n === op.nivel}">${ETQ[n]}<small>${miles(s.cotas[n].m)} m</small></button>`).join('')}
        </div>
        <div class="pv-seg" role="group" aria-label="Intervalo">
          ${[1, 3].map(p => `<button type="button" data-paso="${p}" aria-pressed="${p === op.paso}">${p === 1 ? 'Cada hora' : 'Cada 3 h'}</button>`).join('')}
        </div>
      </div>
    </header>
    <div class="pv-tabla-wrap" tabindex="0" data-paso="${op.paso}" aria-label="Tabla de previsión, desplazable en horizontal${nO ? '; hacia atrás, lo observado en los tres días anteriores' : ''}">
      <table class="pv-tabla" style="--col:${COL}px">
        <colgroup><col class="pv-col-etq">${todas.map(() => '<col>').join('')}</colgroup>
        <thead>
          ${nO ? `<tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Naturaleza del dato</span></th>
            <th scope="colgroup" colspan="${nO}" class="pv-obs"><span><i class="mu-natur mu-natur--obs">Observado</i>
              ${O.error || vacio ? 'Sin datos de la XEMA' : `XEMA ${esc(est.nombre)} · ${miles(est.m)} m · últimos 3 días`}</span></th>
            <th scope="colgroup" colspan="${cols.length}" class="pv-ahora"><span><i class="mu-natur mu-natur--prev">Previsión</i>
              ${esc(s.nombre)} · ${miles(m)} m</span></th></tr>` : ''}
          <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Dato</span></th>${tramos.map((t, k) =>
            `<th scope="colgroup" colspan="${t.n}"${t.obs ? ' class="pv-obs"' : k && tramos[k - 1].obs ? ' class="pv-ahora"' : ''}><span>${esc(diaTxt(t))}</span></th>`).join('')}</tr>
        </thead>
        <tbody>${filas.map(([etq, pasado, celdas]) => `<tr><th scope="row">${etq}</th>${pasado.join('')}${celdas.join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="pv-nota">Cielo, temperatura, viento y visibilidad en el punto de ${esc(s.cotas[op.nivel].ref || s.nombre)}.
      La cota de nieve es una estimación: el isocero de los modelos menos 200 m.
      La sensación térmica es una fórmula, no una medida: el índice de enfriamiento por viento
      de Environment Canada y el NWS, con el viento a 10 m; sólo cuenta por debajo de 10 °C y con viento.
      Bajando una pista el aire te da de frente y se nota aún más frío.
      Elige una hora para ver la montaña en ese momento.</p>
    ${nO ? `<p class="pv-nota"><b>Hacia atrás, lo observado:</b> ${O.error || vacio
      ? 'la XEMA no ha dado datos en esta actualización; no se rellena con previsión.'
      : `lo que midió la estación ${esc(est.nombre)} de la XEMA (Meteocat), a ${miles(est.m)} m, en los tres días anteriores.
      Es un punto y una altitud concretos, no la cota elegida, y no se baja de cota. Viento llevado a 10 m;
      precipitación en mm, sin distinguir si fue nieve. «Sin datos» es que la estación no lo mide o aún no lo ha publicado.`}</p>` : ''}
    ${doc.largo ? tablaLargo(doc, s, op.nivel, normaliza, sueloDe(partes(doc.horas.at(-1)).fecha)) : ''}`;

  cont.querySelector('.pv-controles').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    op.alCambiar({
      sector: b.dataset.sector || s.id,
      nivel: b.dataset.nivel || op.nivel,
      paso: b.dataset.paso ? Number(b.dataset.paso) : op.paso,
    });
  };
  cont.querySelector('.pv-tabla').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (b) op.alElegirHora(Number(b.dataset.i));
  };
  // Al abrir, «Ahora» pegado a los rótulos: lo pasado queda a la izquierda.
  const wrap = cont.querySelector('.pv-tabla-wrap');
  wrap.scrollLeft = xAhora(wrap) + desdeAhora;
  // Los rótulos de día y de tramo se quedan pegados justo a la derecha de la
  // columna de rótulos, que mide lo que su texto más largo.
  const etq = wrap.querySelector('th[scope="row"]')?.getBoundingClientRect().width;
  if (etq) wrap.style.setProperty('--etq', `${Math.round(etq) + 10}px`);
}

/** ¿La columna que empieza en la hora `i` contiene la hora mirada? */
function esSel(i, op) {
  return i === op.iSel || (op.paso > 1 && op.iSel >= i && op.iSel < i + op.paso);
}

/** Cuánto hay que desplazar la tabla para que «Ahora» quede junto a la
 *  columna de rótulos (0 si no hay tramo observado). */
function xAhora(wrap) {
  const td = wrap.querySelector('td.pv-ahora');
  const etq = wrap.querySelector('th[scope="row"]');
  if (!td || !etq) return 0;
  return td.getBoundingClientRect().left - wrap.getBoundingClientRect().left + wrap.scrollLeft
    - etq.getBoundingClientRect().width;
}
