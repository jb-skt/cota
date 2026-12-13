/* COTA · previsión por tramos (antes «La semana de un vistazo»).
 *
 * Toda la previsión en una tabla, como se lee un parte de montaña: una
 * columna por tramo del día (mañana, tarde y noche) y una fila por variable,
 * para un sector y una cota. Inspirada en la tabla de seis días de
 * snow-forecast; lo que añade COTA es el sector y «¿se esquía?» con la nieve
 * acumulada.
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
import { partes, nombreDia, valoraCota, flecha, rumbo, docLargo, diasEntre, sensHTML, seEsquia, chipEsquia,
         cabeceraPrevision, IC, conectaControles } from './prevision.js';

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
                 lluvia: c.tipoPrecip === 'lluvia' || c.tipoPrecip === 'aguanieve' ? mm : 0 });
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
                   lluvia: fase === 'lluvia' || fase === 'mixta' ? largo.series.precipitacion[k] ?? 0 : 0 });
    });
  }
  return fuera;
}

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
  // Se calcula una vez por documento, hora, sector y cota: repintar la
  // sección por otra causa no lo rehace.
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

/* ----------------------------------------------- los próximos fines de semana */

// Viernes, sábado y domingo. Las fechas son de pared de Madrid: se cuentan
// en UTC para que el navegador no les cambie el día.
const ymd = f => f.split('-').map(Number);
const diaSemana = f => { const [y, m, d] = ymd(f); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const sumaDias = (f, n) => { const [y, m, d] = ymd(f); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const esFinde = f => [5, 6, 0].includes(diaSemana(f));

const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
  'octubre', 'noviembre', 'diciembre'];
const mayus = t => t[0].toUpperCase() + t.slice(1);
const yLista = l => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
const conMenos = n => String(Math.round(n)).replace('-', '−');

// La pega del tiempo (valoraCota → motivo) con la palabra de la frase.
const PEGA = { nevando: 'nieve', 'nevando fuerte': 'nieve', niebla: 'niebla', 'niebla densa': 'niebla densa',
  'viento fuerte': 'viento fuerte', 'viento muy fuerte': 'viento muy fuerte', lluvia: 'lluvia',
  llovizna: 'llovizna', aguanieve: 'aguanieve' };
const pegaDe = v => (v ? (v.motivo ? PEGA[v.motivo] || v.motivo : 'sin pegas') : null);
const CIELO_TEND = { despejado: 'cielo despejado', poco: 'cielo poco nuboso', intervalos: 'intervalos nubosos',
  nuboso: 'cielo nuboso', cubierto: 'cielo cubierto' };

/** Un día del fin de semana, con los mismos datos que la tabla: sus tramos
 *  de mañana y tarde (días 1 a 7) más la noche anterior para la nieve
 *  nueva, o su columna de tendencia (desde el día 8), o fuera de la
 *  previsión. Null si ya no le quedan horas de esquí. */
function diaDelFinde(f, hoy, ultimo, cols, tend) {
  if (f < hoy) return null;
  const de = (fecha, id) => cols.find(c => c.fecha === fecha && c.id === id);
  const m = de(f, 'm'), t = de(f, 't');
  if (m || t) {
    const tramos = [m, t].filter(Boolean);
    const peor = tramos.reduce((a, b) => ((b.valor?.nivel ?? 0) > (a.valor?.nivel ?? 0) ? b : a));
    const temps = tramos.map(c => c.temperatura).filter(v => v != null);
    return {
      fecha: f, tipo: 'tramos',
      nieve: (de(sumaDias(f, -1), 'n')?.nieve ?? 0) + tramos.reduce((a, c) => a + c.nieve, 0),
      lluvia: tramos.reduce((a, c) => a + c.lluvia, 0),
      rachas: Math.max(...tramos.map(c => c.rachas ?? 0)),
      tMax: temps.length ? Math.max(...temps) : null,
      icono: iconoCota(peor.rep.c, false),
      manana: m ? pegaDe(m.valor) : null, tarde: t ? pegaDe(t.valor) : null,
      suelo: tramos[0].suelo,
      acuerdos: tramos.flatMap(c => c.muestras.map(x => x.c.acuerdo)),
    };
  }
  if (f === hoy) return null;
  const col = tend.find(x => x.fecha === f);
  if (col) {
    const { D, k } = col;
    const precip = (D.nieve[k] ?? 0) >= 0.5 ? 'nieve' : (D.precipitacion[k] ?? 0) >= 0.5 ? 'lluvia' : null;
    const cielo = estadoCielo(D.nubosidad[k]);
    return {
      fecha: f, tipo: 'tendencia', precip,
      nieve: D.nieve[k] ?? 0, lluvia: precip === 'lluvia' ? D.precipitacion[k] ?? 0 : 0,
      rachas: D.rachas[k], tMax: D.tMax[k],
      icono: precip || cielo.id, cielo: CIELO_TEND[cielo.id] || null,
      acuerdos: [D.acuerdo[k]],
    };
  }
  return { fecha: f, tipo: f > ultimo ? 'fuera' : 'sin_datos' };
}

/** Lo que se dice de un día: sus pegas por tramo, o la tendencia. */
function claveDia(d) {
  if (d.tipo === 'tramos') {
    const { manana: a, tarde: b } = d;
    if (a && b && a === b) return a === 'sin pegas' ? 'sin pegas' : a === 'nieve' ? 'nieva todo el día' : `${a} todo el día`;
    if (a && b) return `${a} por la mañana y ${b} por la tarde`;
    return `${a || b} por la ${a ? 'mañana' : 'tarde'}`;
  }
  if (d.tipo === 'tendencia') {
    if (d.precip) return `tendencia de ${d.precip}`;
    return d.cielo ? `tendencia de ${d.cielo}` : null;
  }
  return null;
}

/** La frase del fin de semana: los días seguidos que dicen lo mismo van
 *  juntos («Viernes y sábado, sin pegas. Domingo, nieva todo el día.») y,
 *  si la nieve acumulada no llega, se dice, como en la tabla. Las cifras
 *  no se repiten: están en cada día. */
export function fraseFinde(dias) {
  const grupos = [];
  for (const d of dias) {
    const clave = claveDia(d);
    if (!clave) continue;
    const ult = grupos.at(-1);
    const nombre = NOMBRE_DIA[diaSemana(d.fecha)];
    if (ult && ult.clave === clave && ult.hasta === sumaDias(d.fecha, -1)) { ult.nombres.push(nombre); ult.hasta = d.fecha; }
    else grupos.push({ clave, nombres: [nombre], hasta: d.fecha });
  }
  const frases = grupos.map(g => `${mayus(yLista(g.nombres))}, ${g.clave}.`);
  const primero = dias.find(d => d.tipo === 'tramos' && d.suelo);
  if (primero && primero.suelo.estado !== 'hay') {
    const el = `el ${NOMBRE_DIA[diaSemana(primero.fecha)]}`;
    frases.push(primero.suelo.estado === 'sin_nieve'
      ? `Sin nieve acumulada ${el}, contando la que se prevé.`
      : `Poca nieve acumulada ${el}: unos ${primero.suelo.cm} cm, contando la que se prevé.`);
  }
  return frases.join(' ');
}

/** Si los modelos coinciden esos días. El acuerdo de COTA es el de la
 *  temperatura (consenso.acuerdo_temperatura): se dice en el título. */
function acuerdoFinde(dias) {
  const ac = dias.flatMap(d => d.acuerdos || []).filter(a => a && a !== 'un_modelo' && a !== 'sin_datos');
  if (!ac.length) return null;
  const dis = ac.filter(a => a === 'discrepan').length, algo = ac.filter(a => a === 'discrepan_algo').length;
  return dis * 2 >= ac.length ? { id: 'discrepan', texto: 'Los modelos discrepan' }
    : dis + algo ? { id: 'algo', texto: 'Los modelos discrepan algo' }
      : { id: 'coinciden', texto: 'Los modelos coinciden' };
}

/** Los próximos fines de semana (viernes a domingo) dentro de la previsión,
 *  para el sector y la cota elegidos. Empieza por el de esta semana si aún
 *  le quedan horas de esquí; un día que pasa del último de la previsión sale
 *  «Aún sin previsión», nunca inventado. */
export function findesDeLaSemana(doc, iAhora, sector, nivel, normaliza, cuantos = 2) {
  const cols = tramosDeLaSemana(doc, iAhora, sector, nivel, normaliza);
  const tend = columnasTendencia(doc, sector, nivel);
  if (!cols.length) return [];
  const hoy = partes(doc.horas[iAhora]).fecha;
  const ultimo = [cols.at(-1).fecha, tend.at(-1)?.fecha].filter(Boolean).sort().at(-1);
  const fuera = [];
  let vie = sumaDias(hoy, -((diaSemana(hoy) + 2) % 7));
  for (let n = 0; fuera.length < cuantos && n < 4; n++, vie = sumaDias(vie, 7)) {
    const dias = [0, 1, 2].map(k => diaDelFinde(sumaDias(vie, k), hoy, ultimo, cols, tend)).filter(Boolean);
    if (!dias.length) continue;
    if (!dias.some(d => d.tipo === 'tramos' || d.tipo === 'tendencia')) break;
    fuera.push({ viernes: vie, dias, frase: fraseFinde(dias), acuerdo: acuerdoFinde(dias) });
  }
  return fuera;
}

function tituloFinde(dias) {
  const p = d => partes(`${d.fecha}T00:00`);
  const a = p(dias[0]), b = p(dias.at(-1));
  if (dias.length === 1) return mayus(`${a.largo} ${a.dia} de ${MESES[a.mes - 1]}`);
  return a.mes === b.mes ? `Del ${a.largo} ${a.dia} al ${b.largo} ${b.dia}`
    : `Del ${a.largo} ${a.dia} de ${MESES[a.mes - 1]} al ${b.largo} ${b.dia} de ${MESES[b.mes - 1]}`;
}

function diaHTML(d) {
  const p = partes(`${d.fecha}T00:00`);
  const nombre = `${mayus(p.corto)} ${p.dia}`;
  if (d.tipo === 'fuera' || d.tipo === 'sin_datos') {
    return `<div class="se-fd is-vacio"><span class="se-fd__ico" aria-hidden="true">–</span><b>${nombre}</b>
      <span>${d.tipo === 'fuera' ? 'Aún sin previsión' : 'Sin datos'}</span></div>`;
  }
  const lineas = [];
  if (d.nieve >= 0.5) lineas.push(`${Math.round(d.nieve)} cm de nieve nueva`);
  else if (d.lluvia >= 0.5) lineas.push(`${d.lluvia.toFixed(1).replace('.', ',')} mm de lluvia`);
  const resto = [d.rachas != null ? `rachas ${Math.round(d.rachas)} km/h` : null,
                 d.tMax != null ? `máx. ${conMenos(d.tMax)}°` : null].filter(Boolean).join(', ');
  if (resto) lineas.push(mayus(resto));
  return `<div class="se-fd"><span class="se-fd__ico">${iconoLineal(d.icono, 28)}</span>
    <b>${nombre}${d.tipo === 'tendencia' ? ' <i class="mu-natur mu-natur--est">Tendencia</i>' : ''}</b>
    <span>${lineas.map(esc).join('<br>')}</span></div>`;
}

function seccionFindes(findes, hoy) {
  if (!findes.length) return '';
  const rango = dias => {
    const n = dias.filter(d => d.tipo === 'tramos' || d.tipo === 'tendencia').map(d => diasEntre(hoy, d.fecha) + 1);
    return n.length > 1 ? `días ${n[0]} a ${n.at(-1)}` : `día ${n[0]}`;
  };
  return `
    <section class="se-findes" aria-labelledby="seFindesTit">
      <h3 class="se-findes__tit" id="seFindesTit">Los próximos fines de semana</h3>
      <div class="se-findes__rejilla">${findes.map(f => `
        <article class="se-finde-tarjeta">
          <header><h4>${esc(tituloFinde(f.dias))}</h4><small>${rango(f.dias)}</small></header>
          <p class="se-finde-tarjeta__frase">${esc(f.frase)}</p>
          <div class="se-finde-tarjeta__dias">${f.dias.map(diaHTML).join('')}</div>
          ${f.acuerdo ? `<p class="se-finde-tarjeta__acuerdo is-${f.acuerdo.id}"
            title="Según la diferencia de temperatura entre los modelos esos días">${f.acuerdo.texto}</p>` : ''}
        </article>`).join('')}
      </div>
    </section>`;
}


/**
 * Vista «Por tramos» de la previsión.
 * opciones: { sector, nivel, paso, vista, iAhora, alCambiar({sector, nivel, paso, vista}) }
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
    return ['Hoy', 'Mañana'].includes(d.corto) ? `${d.corto}, ${p.corto} ${p.dia}` : `${p.largo} ${p.dia}`;
  };
  const corte = cols.map((c, k) => k > 0 && c.fecha !== cols[k - 1].fecha);
  // Viernes, sábado y domingo, marcados en toda la columna (como las
  // tarjetas). La noche del domingo no: lo que cae entonces es del lunes.
  const fin = [...cols.map(c => esFinde(c.fecha) && !(c.id === 'n' && diaSemana(c.fecha) === 0)),
               ...tend.map(t => esFinde(t.fecha))];
  const finC = k => (fin[k] ? ' se-finde' : ''), finT = k => finC(cols.length + k);
  const td = (k, html, extra = '') => `<td class="${corte[k] ? 'pv-corte' : ''}${cols[k].bloque ? ' se-bloque' : ''}${finC(k)}${extra}">${html}</td>`;
  const tdT = (k, html) => `<td class="pv-tend${k === 0 ? ' pv-corte' : ''}${finT(k)}">${html}</td>`;
  const bandas = [];
  fin.forEach((f, k) => {
    const u = bandas.at(-1);
    if (u && u.f === f) u.n++;
    else bandas.push({ f, n: 1, k });
  });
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
    ['Temperatura <small>°C, máx. de día y mín. de noche</small>', cols.map((c, k) => td(k, `<span class="pv-t">${grados(c.temperatura)}</span>`)),
      tend.map((t, k) => tdT(k, `<span class="pv-t">${grados(t.D.tMax[t.k])}</span><small>${grados(t.D.tMin[t.k])}</small>`))],
    ['Sensación <small>°C, la más fría</small>', cols.map((c, k) => td(k, sensHTML(c.sensacion, c.temperatura))),
      tend.map((t, k) => tdT(k, sinValor('La sensación térmica no se resume por día')))],
    ['Viento <small>km/h, el más fuerte</small>', cols.map((c, k) => td(k,
        `<span class="pv-viento pv-viento--${c.viento.viento_cat.id}" title="${esc(c.viento.viento_cat.texto)}">${flecha(c.viento.direccion)}${Math.round(c.viento.viento ?? 0)}</span><small>${rumbo(c.viento.direccion)}</small>`)),
      tend.map((t, k) => tdT(k, `${Math.round(t.D.viento[t.k] ?? 0)}<small>máx.</small>`))],
    ['Rachas <small>km/h</small>', cols.map((c, k) => td(k,
        `<span class="pv-racha${(c.rachas ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(c.rachas ?? 0)}</span>`)),
      tend.map((t, k) => tdT(k, `<span class="pv-racha${(t.D.rachas[t.k] ?? 0) >= 60 ? ' is-fuerte' : ''}">${Math.round(t.D.rachas[t.k] ?? 0)}</span>`))],
    ['Condicionante', cols.map((c, k) => { const v = esquiaTramo(c);
        return td(k, v ? chipEsquia(v) : sinValor('De noche no se valora')); }),
      tend.map((t, k) => tdT(k, sinValor('Sin valoración a más de una semana')))],
  ];

  const suelo = doc.nieve_suelo;

  const L = doc.largo;
  cont.innerHTML = `
    ${cabeceraPrevision(pano, s, op)}
    ${seccionFindes(findesDeLaSemana(doc, op.iAhora, s.id, op.nivel, normaliza), hoy)}
    <div class="pv-tabla-wrap" tabindex="0" aria-label="La semana por tramos, desplazable en horizontal">
      <table class="pv-tabla se-tabla" style="--col:${COL}px">
        <colgroup><col class="pv-col-etq">${cols.map(() => '<col>').join('')}${tend.map(() => '<col class="pv-col-tend">').join('')}</colgroup>
        <thead>
          <tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Detalle</span></th>
            <th scope="colgroup" colspan="${cols.length}"><span>Por tramos, días 1 a ${numDia(cols.at(-1).fecha)}</span></th>
            ${tend.length ? `<th scope="colgroup" colspan="${tend.length}" class="pv-tend pv-corte"><span>Tendencia, días ${numDia(tend[0].fecha)} a ${numDia(tend.at(-1).fecha)}</span></th>` : ''}</tr>
          <tr class="se-findes-fila" aria-hidden="true"><th></th>
            ${bandas.map(b => `<th colspan="${b.n}" class="${b.f ? 'se-finde' : ''}">${b.f ? '<span>Fin de semana</span>' : ''}</th>`).join('')}</tr>
          <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Día</span></th>
            ${dias.map(d => `<th scope="colgroup" colspan="${d.n}" data-fecha="${d.fecha}" class="${cols.some((c, k) => c.fecha === d.fecha && fin[k]) ? 'se-finde' : ''}"><span>${esc(diaTxt(d.fecha))}</span></th>`).join('')}
            ${tend.map((t, k) => { const p = partes(`${t.fecha}T00:00`);
              return `<th scope="col" class="pv-tend${k === 0 ? ' pv-corte' : ''}${finT(k)}"><span>${esc(`${p.corto} ${p.dia}`)}</span></th>`; }).join('')}</tr>
        </thead>
        <tbody>${filas.map(([etq, a, b]) => `<tr><th scope="row">${etq}</th>${a.join('')}${b.join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="pv-leyenda se-leyenda">
      ${[['viento', 'Viento'], ['ojo', 'Niebla'], ['nieve', 'Nieve'], ['gota', 'Lluvia']].map(([k, t]) => `<span><i class="pv-fac" aria-hidden="true">${IC[k]}</i>${t}</span>`).join('')}
      <span><i class="pv-fac" aria-hidden="true">–</i>Sin condicionantes</span>
    </p>
    <details class="pv-comoleer">
      <summary>Cómo se lee</summary>
      <p class="pv-nota">Mañana, de 9 a 13 h; tarde, de 13 a 17 h; noche, de 17 a 9 h. Nieve y lluvia son el total del
        tramo; el viento, el más fuerte. Desde el día 4 hay menos detalle y desde el día ${L?.dia_tendencia ?? 8}, un
        valor por día. «Condicionante» es lo que más pesa en el tramo. La cota de nieve es una estimación.</p>
      <p class="pv-nota">Los fines de semana van de viernes a domingo, con las mismas cifras que la tabla: la nieve
        nueva es la de la noche anterior y el día; las rachas, las más fuertes, y la temperatura, la máxima. Si los
        modelos coinciden se mide por la diferencia de temperatura entre ellos. Desde el día ${L?.dia_tendencia ?? 8}
        es tendencia y no se valoran las pegas.</p>
    </details>`;

  conectaControles(cont, s, op);
}
