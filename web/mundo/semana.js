/* COTA · la semana de un vistazo.
 *
 * Toda la previsión en una tabla, como se lee un parte de montaña: una
 * columna por tramo del día (mañana, tarde y noche) y una fila por variable,
 * para un sector y una cota. Inspirada en la tabla de seis días de
 * snow-forecast; lo que añade COTA es el sector, «¿se esquía?» con la nieve
 * en el suelo y el acuerdo entre modelos.
 *
 * No tiene datos propios: agrupa en tramos lo mismo que enseña «Previsión»
 * (días 1–3 hora a hora, días 4–7 en bloques de 6 h) y, desde el día 8, la
 * misma «Tendencia» por día. Ni colores nuevos ni escalas inventadas: el libro
 * de marca no define escalas de temperatura ni de nieve, así que manda la
 * cifra, con las clases que ya usan las tablas de previsión.
 */

import { iconoCota, iconoLineal } from './ui.js';
import { cotaNieve, estadoCielo } from './meteo.js';
import { partes, nombreDia, valoraCota, NIVELES, simbolo, flecha, rumbo, docLargo,
         diasEntre, sensHTML, dato } from './prevision.js';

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

/** Columnas por tramo, en orden, con la nieve en el suelo de cada una:
 *  la medida ahora más la prevista hasta ese tramo (sin restar la que se
 *  funda, como en «El día en la estación»). */
export function tramosDeLaSemana(doc, iAhora, sector, nivel, normaliza) {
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

/** ¿Se esquía en el tramo? El tiempo (la valoración de siempre) y, encima,
 *  la nieve en el suelo: sin nieve, ✕; con poca, como mucho ▲. */
function seEsquia(c) {
  if (!c.valor) return null;
  let { nivel, motivo } = c.valor;
  if (c.suelo?.estado === 'sin_nieve') { nivel = 2; motivo = 'sin nieve en el suelo'; }
  else if (c.suelo?.estado === 'poca' && nivel < 1) { nivel = 1; motivo = 'poca nieve en el suelo'; }
  return { nivel, motivo };
}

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

const chip = v => `<span class="pv-chip pv-chip--${NIVELES[v.nivel].id}" title="${esc(NIVELES[v.nivel].texto + (v.motivo ? ': ' + v.motivo : ''))}">${simbolo(v.nivel)}<span class="mu-oculto">${NIVELES[v.nivel].texto}${v.motivo ? ', ' + v.motivo : ''}</span></span>`;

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
 * La semana de un vistazo.
 * opciones: { sector, nivel, iAhora, alCambiar({sector, nivel}) }
 */
export function pintaSemana(cont, doc, pano, normaliza, op) {
  if (!doc) { cont.innerHTML = ''; return; }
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
    ['¿Se esquía?', cols.map((c, k) => { const v = seEsquia(c);
        return td(k, v ? chip(v) : sinValor('De noche no se valora')); }),
      tend.map((t, k) => tdT(k, sinValor('Sin valoración a más de una semana')))],
    ['Modelos', cols.map((c, k) => td(k, acuerdoHTML(c.acuerdo))),
      tend.map((t, k) => tdT(k, acuerdoHTML(t.D.acuerdo?.[t.k])))],
  ];

  // Resumen de arriba: lo que se busca antes de leer la tabla.
  const suma = (a, b) => cols.filter(c => numDia(c.fecha) >= a && numDia(c.fecha) <= b)
    .reduce((x, c) => x + c.nieve, 0);
  const n13 = suma(1, 3), n47 = suma(4, 7);
  const suelo = doc.nieve_suelo;
  const mejor = cols.find(c => seEsquia(c)?.nivel === 0);
  const sinNieve = cols.filter(c => c.dia).every(c => c.suelo && c.suelo.estado !== 'hay');
  const cm = v => (v >= 0.5 ? `${Math.round(v)} cm` : 'Nada');
  const tramoTxt = c => `${nombreDia(c.fecha, hoy).corto === 'Hoy' ? 'Hoy' : nombreDia(c.fecha, hoy).corto === 'Mañana' ? 'Mañana' : `${partes(`${c.fecha}T00:00`).corto} ${partes(`${c.fecha}T00:00`).dia}`}, ${TRAMOS.find(x => x.id === c.id).etq.toLowerCase()}`;

  const resumen = `
    <div class="pv-resumen se-resumen">
      ${dato(iconoLineal('nieve', 16), 'Nieve en el suelo', suelo?.cm == null ? 'Sin dato' : `${suelo.cm} cm`,
        suelo?.cm == null ? 'El sensor no ha dado lecturas' : `<span class="mu-natur mu-natur--obs">Observado</span> Sensor XEMA de ${esc(suelo.estacion.nombre)}, ${miles(suelo.estacion.m)} m`)}
      ${dato(iconoLineal('nieve', 16), 'Nieve prevista · días 1 a 3', cm(n13), `${esc(s.nombre)}, ${miles(m)} m · hora a hora`)}
      ${dato(iconoLineal('nieve', 16), 'Días 4 a 7', cm(n47), 'Bloques de 6 h: menos detalle')}
      ${dato(iconoLineal('despejado', 16), 'Mejor tramo para esquiar', mejor ? esc(tramoTxt(mejor)) : 'Ninguno',
        mejor ? esc(`${mejor.rep.c.cielo.texto}, ${mejor.viento.viento_cat.texto.toLowerCase()}, ${grados(mejor.temperatura)}`)
          : sinNieve ? 'Sin nieve en el suelo en toda la semana' : 'Ningún tramo con ● en 7 días')}
    </div>`;

  const ETQ = { alta: 'Alta', media: 'Media', baja: 'Base' };
  const L = doc.largo;
  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--prev">Previsión</span> La semana de un vistazo</p>
      <h2 class="mu-cap__tit">${esc(s.nombre)}, a ${miles(m)} m</h2>
      <div class="pv-controles">
        <div class="pv-seg" role="group" aria-label="Sector">
          ${pano.sectores.map(x => `<button type="button" data-sector="${x.id}" aria-pressed="${x.id === s.id}" translate="no">${esc(x.nombre)}</button>`).join('')}
        </div>
        <div class="pv-seg" role="group" aria-label="Cota">
          ${['alta', 'media', 'baja'].map(n => `<button type="button" data-nivel="${n}" aria-pressed="${n === op.nivel}">${ETQ[n]}<small>${miles(s.cotas[n].m)} m</small></button>`).join('')}
        </div>
      </div>
    </header>
    ${resumen}
    <div class="pv-tabla-wrap" tabindex="0" aria-label="La semana por tramos, desplazable en horizontal">
      <table class="pv-tabla se-tabla" style="--col:${COL}px">
        <colgroup><col class="pv-col-etq">${cols.map(() => '<col>').join('')}${tend.map(() => '<col class="pv-col-tend">').join('')}</colgroup>
        <thead>
          <tr class="pv-tramos-fila"><th scope="col"><span class="mu-oculto">Detalle</span></th>
            <th scope="colgroup" colspan="${cols.length}"><span>Por tramos · días 1 a ${numDia(cols.at(-1).fecha)}</span></th>
            ${tend.length ? `<th scope="colgroup" colspan="${tend.length}" class="pv-tend pv-corte"><span>Tendencia</span></th>` : ''}</tr>
          <tr class="pv-dias-fila"><th scope="col"><span class="mu-oculto">Día</span></th>
            ${dias.map(d => `<th scope="colgroup" colspan="${d.n}"><span>${esc(diaTxt(d.fecha))}</span></th>`).join('')}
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
      «¿Se esquía?» es la valoración COTA del tiempo y, además, de la nieve en el suelo: la medida ahora en
      ${esc(suelo?.estacion?.nombre || 'Bonaigua')} más la prevista hasta ese tramo, sin restar la que se funda.
      No es el parte de la estación. La cota de nieve es una estimación: el isocero menos 200 m.</p>`;

  cont.querySelector('.pv-controles').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    op.alCambiar({ sector: b.dataset.sector || s.id, nivel: b.dataset.nivel || op.nivel });
  };
  const wrap = cont.querySelector('.pv-tabla-wrap');
  const etq = wrap.querySelector('th[scope="row"]')?.getBoundingClientRect().width;
  if (etq) wrap.style.setProperty('--etq', `${Math.round(etq) + 10}px`);
}
