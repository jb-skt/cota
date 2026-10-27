/* COTA · previsión por tramos (antes «La semana de un vistazo»).
 *
 * Toda la previsión en una tabla, como se lee un parte de montaña: una
 * columna por tramo del día (mañana, tarde y noche) y una fila por variable,
 * para un sector y una cota. Inspirada en la tabla de seis días de
 * snow-forecast; lo que añade COTA es el sector, «¿se esquía?» con la nieve
 * acumulada y el acuerdo entre modelos.
 *
 * Es la vista «Por tramos» de la sección «Previsión»; la otra, «Hora a
 * hora», está en prevision.js, con la misma cabecera (cabeceraPrevision) y
 * el mismo sector y cota. No tiene datos propios: agrupa en tramos las horas
 * de los días 1–3 y los bloques de 6 h de los días 4–7 y, desde el día 8,
 * enseña la «Tendencia» por día. Ni colores nuevos ni escalas inventadas: el libro
 * de marca no define escalas de temperatura ni de nieve, así que manda la
 * cifra, con las clases que ya usan las tablas de previsión.
 */

import { iconoCota, iconoLineal } from './ui.js';
import { cotaNieve, estadoCielo } from './meteo.js';
import { partes, nombreDia, valoraCota, NIVELES, simbolo, flecha, rumbo, docLargo,
         diasEntre, sensHTML, seEsquia, chipEsquia, cabeceraPrevision,
         conectaControles, guardaTira } from './prevision.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// es-ES no agrupa los números de cuatro cifras: el punto se pone a mano.
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const grados = t => (t == null ? '—' : `${Math.round(t)}°`);
const NADA = '<span class="pv-nada">·</span>';
const COL = 50;

/** Tramos del día. Mañana y tarde son las horas de esquí (las mismas 9–17 h
 *  de «El día en la estación»); la noche va de 17 a 9 h y es de la fecha en
 *  que empieza: lo que nieva esa noche se esquía a la mañana siguiente. */
export const TRAMOS = [
  { id: 'm', etq: 'Mañana', corto: 'Mañ.', dia: true },
  { id: 't', etq: 'Tarde', corto: 'Tarde', dia: true },
  { id: 'n', etq: 'Noche', corto: 'Noche', dia: false },
];

function diaAntes(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** A qué tramo pertenece una hora de pared de Madrid. */
export function tramoDe(fecha, hora) {
  if (hora >= 9 && hora < 13) return { fecha, id: 'm' };
  if (hora >= 13 && hora < 17) return { fecha, id: 't' };
  return { fecha: hora < 9 ? diaAntes(fecha) : fecha, id: 'n' };
}

/* -------------------------------------------------------------- muestras */

/** Lo que entra en cada tramo: las horas desde ahora (días 1–3) y los
 *  bloques de 6 h hasta el día anterior a la tendencia. Un bloque va al
 *  tramo de su hora central (el bloque que acaba a las 14 h, de 8 a 14, es
 *  de mañana). */
function muestras(doc, iAhora, sector, nivel, normaliza) {
  const fuera = [];
  const serie = doc.sectores[sector]?.cotas[nivel]?.series || {};
  for (let i = Math.max(0, iAhora); i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    const sec = normaliza(doc, i).sectores[sector];
    const c = sec?.cotas[nivel];
    if (!c) continue;
    const mm = c.precipitacion ?? 0;
    fuera.push({ ...tramoDe(p.fecha, p.hora), c, sec, horas: 1,
                 nieve: c.nieve ?? 0,
                 lluvia: c.tipoPrecip === 'lluvia' || c.tipoPrecip === 'aguanieve' ? mm : 0,
                 acuerdo: serie.acuerdo?.[i] ?? null });
  }
  const L = doc.largo, largo = doc.sectores[sector]?.cotas[nivel]?.largo;
  if (L && largo) {
    const d6 = docLargo(doc);
    const hoy = doc.horas[0].slice(0, 10);
    const desdeT = L.dia_tendencia ?? 8;
    L.horas.forEach((h, k) => {
      if (diasEntre(hoy, L.dia[k]) + 1 >= desdeT || largo.series.temperatura[k] == null) return;
      const p = partes(h);
      const medio = (p.hora - L.paso_h / 2 + 24) % 24;
      const fecha = p.hora < L.paso_h / 2 ? diaAntes(p.fecha) : p.fecha;
      const sec = normaliza(d6, k).sectores[sector];
      const c = sec.cotas[nivel];
      const fase = largo.series.fase?.[k];
      fuera.push({ ...tramoDe(fecha, medio), c, sec, horas: L.paso_h, bloque: true,
                   nieve: largo.series.nieve[k] ?? 0,
                   lluvia: fase === 'lluvia' || fase === 'mixta' ? largo.series.precipitacion[k] ?? 0 : 0,
                   acuerdo: largo.series.acuerdo?.[k] ?? null });
    });
  }
  return fuera;
}

const GRAVEDAD = { coinciden: 0, un_modelo: 1, discrepan_algo: 2, discrepan: 3 };

/** Un tramo resumido: lo que pesa para quien va a esquiar. */
function resume(t) {
  const ms = t.muestras;
  const dia = TRAMOS.find(x => x.id === t.id).dia;
  const valores = k => ms.map(m => m.c[k]).filter(v => v != null);
  const extremo = (k, f) => (valores(k).length ? f(...valores(k)) : null);
  // El cielo de la muestra que más precipita; si no precipita, la central.
  const conPrecip = ms.filter(m => m.nieve >= 0.1 || m.lluvia >= 0.1);
  const rep = conPrecip.length
    ? conPrecip.reduce((a, b) => (b.nieve + b.lluvia > a.nieve + a.lluvia ? b : a))
    : ms[Math.floor((ms.length - 1) / 2)];
  const viento = ms.reduce((a, b) => ((b.c.viento ?? -1) > (a.c.viento ?? -1) ? b : a));
  const cotas = ms.map(m => m.sec.cotaNieve).filter(v => v != null);
  const acuerdos = ms.map(m => m.acuerdo).filter(a => a in GRAVEDAD);
  return {
    ...t, dia, rep,
    bloque: ms.some(m => m.bloque),
    nieve: ms.reduce((a, m) => a + m.nieve, 0),
    lluvia: ms.reduce((a, m) => a + m.lluvia, 0),
    // De día, la máxima; de noche, la mínima: lo que decide la nieve.
    temperatura: extremo('temperatura', dia ? Math.max : Math.min),
    sensacion: extremo('sensacion', Math.min),
    viento: viento.c,
    rachas: extremo('rachas', Math.max),
    cotaNieve: cotas.length ? Math.min(...cotas) : null,
    acuerdo: acuerdos.length ? acuerdos.reduce((a, b) => (GRAVEDAD[b] > GRAVEDAD[a] ? b : a)) : null,
    valor: dia ? ms.reduce((peor, m) => {
      const v = valoraCota(m.c);
      return v.nivel > peor.nivel ? v : peor;
    }, { nivel: 0, motivo: null }) : null,
  };
}

/** Columnas por tramo, en orden, con la nieve acumulada de cada una:
 *  la medida ahora más la prevista hasta ese tramo (sin restar la que se
 *  funda, como en «El día en la estación»). */
const TRAMOS_HECHOS = new WeakMap();
export function tramosDeLaSemana(doc, iAhora, sector, nivel, normaliza) {
  // La tira y la tabla piden lo mismo: se calcula una vez por documento,
  // hora, sector y cota (abrir y plegar la tabla no lo rehace).
  let hechos = TRAMOS_HECHOS.get(doc);
  if (!hechos) TRAMOS_HECHOS.set(doc, hechos = new Map());
  const clave = `${iAhora}|${sector}|${nivel}`;
  if (!hechos.has(clave)) hechos.set(clave, calculaTramos(doc, iAhora, sector, nivel, normaliza));
  return hechos.get(clave);
}

function calculaTramos(doc, iAhora, sector, nivel, normaliza) {
  const porClave = new Map();
  for (const m of muestras(doc, iAhora, sector, nivel, normaliza)) {
    const clave = `${m.fecha}|${m.id}`;
    if (!porClave.has(clave)) porClave.set(clave, { fecha: m.fecha, id: m.id, muestras: [] });
    porClave.get(clave).muestras.push(m);
  }
  const orden = id => TRAMOS.findIndex(x => x.id === id);
  const cols = [...porClave.values()]
    .sort((a, b) => (a.fecha === b.fecha ? orden(a.id) - orden(b.id) : a.fecha < b.fecha ? -1 : 1))
    .map(resume);
  const s = doc.nieve_suelo;
  let acumulada = 0;
  for (const c of cols) {
    acumulada += c.nieve;
    c.suelo = s?.cm == null ? null : estadoSuelo(s.cm + acumulada, s.umbrales_cm);
  }
  return cols;
}

function estadoSuelo(cm, u) {
  return { cm: Math.round(cm), estado: cm < u.sin_nieve ? 'sin_nieve' : cm < u.esquiable ? 'poca' : 'hay' };
}

/** ¿Se esquía en el tramo? La misma valoración que el resto de la web
 *  (prevision.js → seEsquia): el tiempo y, encima, la nieve acumulada. */
const esquiaTramo = c => seEsquia(c.valor, c.suelo);

/* --------------------------------------------------------------- pintado */

const ACUERDO = {
  coinciden: { texto: 'Los modelos coinciden', svg: '<rect x="1" y="1" width="10" height="10" fill="#37465B"/>' },
  discrepan_algo: { texto: 'Los modelos discrepan algo', svg: '<rect x="1" y="1" width="10" height="10" fill="#fff" stroke="#37465B"/><path d="M1.5 6.5 6.5 1.5M1.5 10.5 10.5 1.5M5.5 10.5 10.5 5.5" stroke="#37465B" stroke-width="1.2"/>' },
  discrepan: { texto: 'Los modelos discrepan', svg: '<rect x="1.5" y="1.5" width="9" height="9" fill="#fff" stroke="#F59E0B" stroke-width="2"/>' },
  un_modelo: { texto: 'Un solo modelo: sin contraste', svg: '<rect x="1.5" y="1.5" width="9" height="9" fill="#fff" stroke="#9BAABB" stroke-dasharray="2 2"/>' },
};

function acuerdoHTML(a) {
  const x = ACUERDO[a];
  if (!x) return '<span class="pv-nada" title="Sin datos">—<span class="mu-oculto">sin datos</span></span>';
  return `<span class="se-acuerdo" title="${x.texto}"><svg viewBox="0 0 12 12" aria-hidden="true">${x.svg}</svg><span class="mu-oculto">${x.texto}</span></span>`;
}


const cifra = (v, unidad, dec = 0) => (v == null || v < (dec ? 0.05 : 0.5) ? NADA
  : `<span class="pv-mm">${dec && v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)}</span><span class="mu-oculto"> ${unidad}</span>`);

/** Días 8 a 14: una columna por día, como la «Tendencia» de «Previsión». */
function columnasTendencia(doc, sector, nivel) {
  const L = doc.largo, largo = doc.sectores[sector]?.cotas[nivel]?.largo;
  if (!L || !largo) return [];
  const hoy = doc.horas[0].slice(0, 10);
  const desdeT = L.dia_tendencia ?? 8, D = largo.dias;
  return L.dias.map((f, k) => ({ f, k }))
    .filter(({ f, k }) => diasEntre(hoy, f) + 1 >= desdeT && D.tMax[k] != null)
    .map(({ f, k }) => ({ fecha: f, k, D }));
}

/**
 * Los próximos días de un vistazo, como el calendario de OpenSnow: una
 * tarjeta por día con «¿Se esquía?» (el mejor tramo de día), la nieve nueva
 * que se esquía ese día (la de la noche anterior, la mañana y la tarde) y
 * máxima de día y mínima de esa noche. Va arriba de la previsión y es lo
 * único que se ve con la tabla plegada.
 */
export function tiraSemana(cols, hoy, sel = null) {
  const fechas = [...new Set(cols.filter(c => c.dia).map(c => c.fecha))].slice(0, 7);
  if (!fechas.length) return '';
  const dias = fechas.map(f => {
    const deDia = cols.filter(c => c.fecha === f && c.dia);
    const vs = deDia.map(esquiaTramo).filter(Boolean);
    return {
      f, deDia,
      v: vs.length ? vs.reduce((a, b) => (b.nivel < a.nivel ? b : a)) : null,
      noche: cols.find(c => c.fecha === f && !c.dia),
      antes: cols.find(c => c.fecha === diaAntes(f) && !c.dia),
    };
  });
  // Si todos los días tienen la misma pega (fuera de temporada: «sin nieve
  // acumulada»), se dice una vez debajo y no en cada tarjeta.
  const motivos = dias.map(d => (d.v && d.v.nivel > 0 ? d.v.motivo : null));
  const comun = motivos.every(m => m && m === motivos[0]) ? motivos[0] : null;
  const tarjetas = dias.map(({ f, deDia, v, noche, antes }) => {
    const nieve = [antes, ...deDia].reduce((a, c) => a + (c?.nieve ?? 0), 0);
    const tMax = deDia.map(c => c.temperatura).filter(Number.isFinite);
    const rep = (deDia.find(c => c.id === 't') || deDia[0]).rep.c;
    const d = nombreDia(f, hoy), pp = partes(`${f}T00:00`);
    const nom = ['Hoy', 'Mañana'].includes(d.corto) ? d.corto : `${pp.corto} ${pp.dia}`;
    // Cada día es un botón: abre la tabla por tramos en ese día.
    return `<li><button type="button" class="se-dia" data-tabla="1" data-vista="tramos" data-dia="${f}" aria-pressed="${f === sel}">
      <span class="se-dia__nom">${esc(nom)}</span>
      <span class="se-dia__cielo" title="${esc(rep.cielo.texto)}">${iconoLineal(iconoCota(rep, false), 26)}</span>
      ${v ? `<span class="se-dia__esq">${simbolo(v.nivel)}${NIVELES[v.nivel].corto}</span>
        ${v.motivo && !comun ? `<span class="se-dia__por">${esc(v.motivo)}</span>` : ''}` : ''}
      <span class="se-dia__nieve">${nieve >= 0.5 ? `<b>${Math.round(nieve)} cm</b> nieve nueva` : 'Sin nieve nueva'}</span>
      <span class="se-dia__t">${tMax.length ? grados(Math.max(...tMax)) : '—'}<small> / ${noche?.temperatura != null ? grados(noche.temperatura) : '—'}</small></span>
      <span class="se-dia__viento">${(() => { const r = deDia.map(c => c.rachas).filter(Number.isFinite);
        return r.length ? `Rachas ${Math.round(Math.max(...r))} km/h` : 'Viento sin datos'; })()}</span>
      <span class="mu-oculto">Ver este día en la tabla</span>
    </button></li>`;
  }).join('');
  return `<ol class="se-tira" aria-label="Los próximos días">${tarjetas}</ol>
    ${comun ? `<p class="pv-nota se-tira__nota">Todos estos días: ${esc(comun)}.</p>` : ''}`;
}

/**
 * Nivel 2 de Previsión: el día elegido. Lo que cambia de un tramo al
 * siguiente (empieza o para de nevar, sube el viento, cambia la valoración,
 * la temperatura cruza 0 °C) y la incertidumbre que se puede cuantificar:
 * el acuerdo entre modelos de cada tramo. Botón al nivel 3 (modelos).
 */
export function detalleDia(cols, fecha, hoy, lugar) {
  const del = cols.filter(c => c.fecha === fecha);
  if (!del.length) return '';
  const antes = cols.find(c => c.fecha === diaAntes(fecha) && !c.dia);
  const serie = antes ? [antes, ...del] : del;
  const etq = c => `${c === antes ? 'noche anterior' : TRAMOS.find(x => x.id === c.id).etq.toLowerCase()}`;
  const cambios = [];
  for (let k = 1; k < serie.length; k++) {
    const a = serie[k - 1], b = serie[k];
    const pa = a.nieve + a.lluvia >= 0.5, pb = b.nieve + b.lluvia >= 0.5;
    if (!pa && pb) cambios.push(`${may(etq(b))}: empieza a ${b.nieve >= b.lluvia ? 'nevar' : 'llover'}${b.cotaNieve != null ? ` (cota de nieve ~${miles(b.cotaNieve)} m)` : ''}.`);
    if (pa && !pb) cambios.push(`${may(etq(b))}: deja de ${a.nieve >= a.lluvia ? 'nevar' : 'llover'}.`);
    if ((b.rachas ?? 0) - (a.rachas ?? 0) >= 20) cambios.push(`${may(etq(b))}: sube el viento (rachas de ${Math.round(a.rachas)} a ${Math.round(b.rachas)} km/h).`);
    if ((a.rachas ?? 0) - (b.rachas ?? 0) >= 20) cambios.push(`${may(etq(b))}: baja el viento (rachas de ${Math.round(a.rachas)} a ${Math.round(b.rachas)} km/h).`);
    if (a.temperatura != null && b.temperatura != null && Math.sign(a.temperatura) !== Math.sign(b.temperatura) && Math.abs(a.temperatura - b.temperatura) >= 1)
      cambios.push(`${may(etq(b))}: la temperatura pasa de ${grados(a.temperatura)} a ${grados(b.temperatura)}.`);
    const va = esquiaTramo(a), vb = esquiaTramo(b);
    if (va && vb && va.nivel !== vb.nivel) cambios.push(`${may(etq(b))}: ${NIVELES[vb.nivel].texto.toLowerCase()}${vb.motivo ? ` (${vb.motivo})` : ''}.`);
  }
  const dud = del.filter(c => c.acuerdo === 'discrepan' || c.acuerdo === 'discrepan_algo');
  const incert = !del.some(c => c.acuerdo) ? 'Sin datos de acuerdo entre modelos para este día.'
    : dud.length ? `Los modelos ${dud.some(c => c.acuerdo === 'discrepan') ? 'discrepan' : 'discrepan algo'} en: ${dud.map(etq).join(', ')}. Ahí la previsión es menos fiable; compáralos en el nivel siguiente.`
    : `Los modelos coinciden en ${del.every(c => c.acuerdo === 'coinciden') ? 'todos los tramos' : 'casi todos los tramos'} de este día.`;
  const d = nombreDia(fecha, hoy), pp = partes(`${fecha}T00:00`);
  return `<section class="se-detalle" aria-label="Detalle del día">
    <h3 class="se-detalle__tit">${esc(['Hoy', 'Mañana'].includes(d.corto) ? `${d.corto}, ${pp.largo} ${pp.dia}` : `${may(pp.largo)} ${pp.dia}`)} · ${esc(lugar)}</h3>
    <h4>Cambios relevantes</h4>
    ${cambios.length ? `<ul>${cambios.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '<p>Sin cambios destacables de un tramo a otro.</p>'}
    <h4>Incertidumbre</h4>
    <p>${esc(incert)}</p>
    <p class="se-detalle__ir"><button type="button" class="pv-ir__btn" data-modelos="${fecha}">Comparar modelos este día</button></p>
  </section>`;
}

const may = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** El botón que pliega y despliega la tabla, siempre en el mismo sitio. */
export const botonTabla = abierta => `<p class="pv-plegar"><button type="button" class="pv-ir__btn" data-tabla="${abierta ? 0 : 1}"
  aria-expanded="${abierta}">${abierta ? 'Plegar la tabla' : 'Ver la tabla completa: por tramos u hora a hora'}</button></p>`;

/**
 * Vista «Por tramos» de la previsión.
 * Con la tabla plegada (op.tabla falso), sólo la cabecera y la tira de días.
 * opciones: { sector, nivel, paso, vista, tabla, irA (fecha), iAhora,
 *             alCambiar({sector, nivel, paso, vista, tabla, irA}) }
 */
export function pintaSemana(cont, doc, pano, normaliza, op) {
  if (!doc) { cont.innerHTML = ''; return; }
  cont.dataset.vista = 'tramos';
  const s = pano.sectores.find(x => x.id === op.sector) || pano.sectores[0];
  const m = s.cotas[op.nivel].m;
  const cols = tramosDeLaSemana(doc, op.iAhora, s.id, op.nivel, normaliza);
  const tend = columnasTendencia(doc, s.id, op.nivel);
  if (!cols.length) { cont.innerHTML = ''; return; }
  const hoy = partes(doc.horas[op.iAhora]).fecha;
  const numDia = f => diasEntre(hoy, f) + 1;

  // Cabecera de días: el ancho de sus tramos.
  const dias = [];
  for (const c of cols) {
    const ult = dias.at(-1);
    if (ult && ult.fecha === c.fecha) ult.n++;
    else dias.push({ fecha: c.fecha, n: 1 });
  }
  const diaTxt = f => {
    const d = nombreDia(f, hoy), p = partes(`${f}T00:00`);
    return ['Hoy', 'Mañana'].includes(d.corto) ? `${d.corto} · ${p.corto} ${p.dia}` : `${p.largo} ${p.dia}`;
  };
  const corte = cols.map((c, k) => k > 0 && c.fecha !== cols[k - 1].fecha);
  const td = (k, html, extra = '') => `<td class="${corte[k] ? 'pv-corte' : ''}${cols[k].bloque ? ' se-bloque' : ''}${extra}">${html}</td>`;
  const tdT = (k, html) => `<td class="pv-tend${k === 0 ? ' pv-corte' : ''}">${html}</td>`;
  const sinValor = t => `<span class="pv-nada" title="${t}">—<span class="mu-oculto">${t}</span></span>`;
  const tipoDia = (D, k) => ((D.nieve[k] ?? 0) >= 0.5 ? 'nieve' : (D.precipitacion[k] ?? 0) >= 0.5 ? 'lluvia' : 'ninguna');

  const filas = [
    ['Tramo', cols.map((c, k) => td(k, `<span class="se-tramo" title="${TRAMOS.find(x => x.id === c.id).etq}">${TRAMOS.find(x => x.id === c.id).corto}</span>`)),
      tend.map((t, k) => tdT(k, '<span class="se-tramo">Día</span>'))],
    ['Cielo', cols.map((c, k) => td(k, `<span title="${esc(c.rep.c.cielo.texto)}">${iconoLineal(iconoCota(c.rep.c, !c.dia), 24)}</span>`)),
      tend.map((t, k) => {
        const tipo = tipoDia(t.D, t.k);
        const cielo = estadoCielo(t.D.nubosidad[t.k]);
        return tdT(k, `<span title="${esc(cielo.texto)}">${iconoLineal(tipo !== 'ninguna' ? tipo : cielo.id, 24)}</span>`);
      })],
    ['Nieve nueva <small>cm</small>', cols.map((c, k) => td(k, cifra(c.nieve, 'cm'))),
      tend.map((t, k) => tdT(k, cifra(t.D.nieve[t.k], 'cm')))],
    ['Lluvia <small>mm</small>', cols.map((c, k) => td(k, cifra(c.lluvia, 'mm', 1))),
      tend.map((t, k) => tdT(k, tipoDia(t.D, t.k) === 'lluvia' ? cifra(t.D.precipitacion[t.k], 'mm', 1) : NADA))],
    ['Cota de nieve <small>m</small>', cols.map((c, k) => td(k, c.cotaNieve == null ? '—'
        : `<span class="pv-cn${c.cotaNieve <= m ? ' is-debajo' : ''}">${miles(c.cotaNieve)}</span>`)),
      tend.map((t, k) => { const cn = cotaNieve(t.D.congelacion[t.k]);
        return tdT(k, cn == null ? '—' : `<span class="pv-cn${cn <= m ? ' is-debajo' : ''}">${miles(cn)}</span>`); })],
    ['Temperatura <small>°C · máx. de día, mín. de noche</small>', cols.map((c, k) => td(k, `<span class="pv-t">${grados(c.temperatura)}</span>`)),
      tend.map((t, k) => tdT(k, `<span class="pv-t">${grados(t.D.tMax[t.k])}</span><small>${grados(t.D.tMin[t.k])}</small>`))],
    ['Sensación <small>°C · la más fría</small>', cols.map((c, k) => td(k, sensHTML(c.sensacion, c.temperatura))),
      tend.map((t, k) => tdT(k, sinValor('La sensación térmica no se resume por día')))],
    ['Viento <small>km/h · el más fuerte</small>', cols.map((c, k) => td(k,
        `<span class="pv-viento pv-viento--${c.viento.viento_cat.id}" title="${esc(c.viento.viento_cat.texto)}">${flecha(c.viento.direccion)}${Math.round(c.viento.viento ?? 0)}</span><small>${rumbo(c.viento.direccion)}</small>`)),
      tend.map((t, k) => tdT(k, `${Math.round(t.D.viento[t.k] ?? 0)}<small>máx.</small>`))],
    ['Rachas <small>km/h</small>', cols.map((c, k) => td(k,
        `<span class="pv-racha${(c.rachas ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(c.rachas ?? 0)}</span>`)),
      tend.map((t, k) => tdT(k, `<span class="pv-racha${(t.D.rachas[t.k] ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(t.D.rachas[t.k] ?? 0)}</span>`))],
    ['¿Se esquía?', cols.map((c, k) => { const v = esquiaTramo(c);
        return td(k, v ? chipEsquia(v) : sinValor('De noche no se valora')); }),
      tend.map((t, k) => tdT(k, sinValor('Sin valoración a más de una semana')))],
    ['Modelos', cols.map((c, k) => td(k, acuerdoHTML(c.acuerdo))),
      tend.map((t, k) => tdT(k, acuerdoHTML(t.D.acuerdo?.[t.k])))],
  ];

  const suelo = doc.nieve_suelo;

  const L = doc.largo;
  const devuelveTira = guardaTira(cont);
  cont.innerHTML = `
    ${cabeceraPrevision(pano, s, op)}
    ${tiraSemana(cols, hoy, op.dia || cols.find(c => c.dia)?.fecha)}
    ${detalleDia(cols, op.dia || cols.find(c => c.dia)?.fecha, hoy, `${s.nombre}, cota ${op.nivel} (${miles(m)} m)`)}
    ${botonTabla(op.tabla)}
    ${op.tabla ? `<div class="pv-tabla-wrap" tabindex="0" aria-label="La semana por tramos, desplazable en horizontal">
      <table class="pv-tabla se-tabla" style="--col:${COL}px">
        <colgroup><col class="pv-col-etq">${cols.map(() => '<col>').join('')}${tend.map(() => '<col class="pv-col-tend">').join('')}</colgroup>
        <thead>
          <tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Detalle</span></th>
            <th scope="colgroup" colspan="${cols.length}"><span>Por tramos · días 1 a ${numDia(cols.at(-1).fecha)}</span></th>
            ${tend.length ? `<th scope="colgroup" colspan="${tend.length}" class="pv-tend pv-corte"><span>Tendencia</span></th>` : ''}</tr>
          <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Día</span></th>
            ${dias.map(d => `<th scope="colgroup" colspan="${d.n}" data-fecha="${d.fecha}"><span>${esc(diaTxt(d.fecha))}</span></th>`).join('')}
            ${tend.map((t, k) => { const p = partes(`${t.fecha}T00:00`);
              return `<th scope="col" class="pv-tend${k === 0 ? ' pv-corte' : ''}"><span>${esc(`${p.corto} ${p.dia}`)}</span></th>`; }).join('')}</tr>
        </thead>
        <tbody>${filas.map(([etq, a, b]) => `<tr><th scope="row">${etq}</th>${a.join('')}${b.join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="pv-leyenda se-leyenda">
      ${NIVELES.map((n, k) => `<span>${simbolo(k)}${n.texto}</span>`).join('')}
      ${['coinciden', 'discrepan_algo', 'discrepan', 'un_modelo'].map(a => `<span>${acuerdoHTML(a)}${ACUERDO[a].texto}</span>`).join('')}
    </p>
    <p class="pv-nota">Mañana es de 9 a 13 h, tarde de 13 a 17 h y noche de 17 a 9 h del día siguiente: lo que nieva
      de noche se esquía por la mañana. La nieve y la lluvia son el total del tramo; el viento, el más fuerte. Hasta el
      día 3 los tramos salen de las horas; del día 4 al ${(L?.dia_tendencia ?? 8) - 1}, de bloques de 6 h asignados por
      su hora central, con menos detalle; desde el día ${L?.dia_tendencia ?? 8}, la tendencia, un valor por día.
      «¿Se esquía?» es la valoración COTA del tiempo y, además, de la nieve acumulada: la medida ahora en
      ${esc(suelo?.estacion?.nombre || 'Bonaigua')} más la prevista hasta ese tramo, sin restar la que se funda.
      No es el parte de la estación. La cota de nieve es una estimación: el isocero menos 200 m.</p>` : ''}`;

  conectaControles(cont, s, op);
  devuelveTira();
  // Se ha pulsado un día de la tira: la tabla empieza en ese día. Cada
  // tramo mide COL (table-layout: fixed): es una cuenta, sin medir nada.
  const wrap = cont.querySelector('.pv-tabla-wrap');
  const k = wrap && op.irA ? cols.findIndex(c => c.fecha === op.irA) : -1;
  if (k >= 0) wrap.scrollLeft = k * COL;
}
