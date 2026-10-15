/* COTA · travesía (piloto).
 *
 * Mapa en planta de las cimas del piloto; al elegir cima y cara:
 *   · su relieve (cotas, orientación, pendiente) — del MDT05, medido;
 *   · cuándo da el sol en cinco puntos de la cara, de arriba abajo, con el
 *     horizonte real de cada punto — calculado aquí para el día elegido;
 *   · el tiempo arriba y abajo — ESTIMADO: la columna del punto COTA más
 *     cercano, llevada a la altitud de la cima y de la base;
 *   · indicios (viento fuerte con nieve → cara a sotavento), rotulados como
 *     indicio: COTA no evalúa el riesgo de aludes;
 *   · si OpenStreetMap tiene un itinerario de travesía por esa cara.
 *
 * Datos: datos/travesia.json (construccion/travesia.py) y datos/prevision.json.
 */

import { posicionSolar, cotaNieve } from './meteo.js';
import { instanteDe } from './datos.js';

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CARAS = { norte: 'N', este: 'E', sur: 'S', oeste: 'O' };
const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const rumbo = g => RUMBOS[Math.round(((g % 360) + 360) % 360 / 45) % 8];
const miles = n => Math.round(n).toLocaleString('es-ES');
const hhmm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const SOL_DESDE = 6 * 60, SOL_HASTA = 21 * 60, SOL_PASO = 15;

const st = { tr: null, prev: null, cima: null, cara: null, dia: null,
             vista: { s: 1, x: 0, y: 0 }, etiquetas: null, hover: 0 };

/* -------------------------------------------------------------- arranque */

async function inicia() {
  const [tr, prev] = await Promise.all([
    fetch('datos/travesia.json').then(r => r.json()),
    fetch('datos/prevision.json').then(r => r.json()).catch(() => null),
  ]);
  st.tr = tr;
  st.prev = prev;
  // Índice global de cara = el número de la imagen de etiquetas.
  let n = 0;
  for (const c of tr.cimas) for (const f of c.caras) { f.n = ++n; f.cima = c; }
  st.caras = tr.cimas.flatMap(c => c.caras);
  st.dias = prev ? [...new Set(prev.horas.map(h => h.slice(0, 10)))].slice(0, 3) : [];
  st.dia = st.dias[0] || null;

  await montaMapa();
  pintaCimas();
  pintaPie();
  eligeCima(tr.cimas[0].nombre);
}

/* ------------------------------------------------------------------ mapa */

const W = () => st.tr.mapa.ancho, H = () => st.tr.mapa.alto;
function aMapa(lat, lon) {
  const c = st.tr.caja;
  return [(lon - c.lon_min) / (c.lon_max - c.lon_min) * W(),
          (c.lat_max - lat) / (c.lat_max - c.lat_min) * H()];
}

async function montaMapa() {
  const m = st.tr.mapa;
  const lienzo = $('lienzo');
  lienzo.style.width = `${m.ancho}px`;
  lienzo.style.height = `${m.alto}px`;
  $('imgRelieve').src = `datos/${m.relieve}`;
  $('imgPendientes').src = `datos/${m.pendientes}`;

  // Etiquetas de cara: qué cara hay en cada píxel.
  const img = new Image();
  img.src = `datos/${m.caras}`;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = m.ancho; cv.height = m.alto;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const rgba = cx.getImageData(0, 0, m.ancho, m.alto).data;
  st.etiquetas = new Uint8Array(m.ancho * m.alto);
  for (let i = 0; i < st.etiquetas.length; i++) st.etiquetas[i] = rgba[i * 4];

  const capa = $('capaCaras');
  capa.width = m.ancho; capa.height = m.alto;

  // Itinerarios de OSM y cimas, en SVG.
  const svg = $('capaSVG');
  svg.setAttribute('viewBox', `0 0 ${m.ancho} ${m.alto}`);
  let html = '';
  for (const it of st.tr.itinerarios) {
    for (const l of it.lineas) {
      html += `<polyline class="itin" points="${l.map(([la, lo]) => aMapa(la, lo).map(v => v.toFixed(1)).join(',')).join(' ')}"/>`;
    }
  }
  for (const c of st.tr.cimas) {
    const [x, y] = aMapa(c.lat, c.lon);
    html += `<g class="cima" data-cima="${esc(c.nombre)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g class="esc"><path d="M-6 4 0-6 6 4Z"/><text x="9" y="4">${esc(c.nombre)} <tspan class="cota">${miles(c.z)} m</tspan></text></g></g>`;
  }
  svg.innerHTML = html;
  itinerariosPorCara();

  // Ratón, dedo y teclado.
  const mapa = $('mapa');
  let arrastre = null, punteros = new Map(), pinza = null;
  mapa.addEventListener('pointerdown', e => {
    mapa.setPointerCapture(e.pointerId);
    punteros.set(e.pointerId, [e.clientX, e.clientY]);
    if (punteros.size === 2) {
      const [a, b] = [...punteros.values()];
      pinza = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: st.vista.s };
    }
    arrastre = { x: e.clientX, y: e.clientY, vx: st.vista.x, vy: st.vista.y, movido: false };
  });
  mapa.addEventListener('pointermove', e => {
    if (punteros.has(e.pointerId)) punteros.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinza && punteros.size === 2) {
      const [a, b] = [...punteros.values()];
      const r = mapa.getBoundingClientRect();
      zoom(pinza.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinza.d,
           (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      arrastre = null;
      return;
    }
    if (arrastre) {
      const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
      if (Math.hypot(dx, dy) > 4) { arrastre.movido = true; mapa.classList.add('is-arrastrando'); }
      if (arrastre.movido) { st.vista.x = arrastre.vx + dx; st.vista.y = arrastre.vy + dy; aplicaVista(); }
      return;
    }
    const n = caraEn(e);
    if (n !== st.hover) { st.hover = n; pintaCaras(); mapa.style.cursor = n ? 'pointer' : ''; }
  });
  const suelta = e => {
    punteros.delete(e.pointerId);
    if (punteros.size < 2) pinza = null;
    mapa.classList.remove('is-arrastrando');
    if (arrastre && !arrastre.movido && e.type === 'pointerup') {
      const n = caraEn(e);
      if (n) { const f = st.caras[n - 1]; eligeCima(f.cima.nombre, f.cara); }
    }
    arrastre = null;
  };
  mapa.addEventListener('pointerup', suelta);
  mapa.addEventListener('pointercancel', suelta);
  mapa.addEventListener('pointerleave', () => { if (st.hover) { st.hover = 0; pintaCaras(); } });
  mapa.addEventListener('wheel', e => {
    e.preventDefault();
    const r = mapa.getBoundingClientRect();
    zoom(st.vista.s * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const centro = () => { const r = mapa.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $('zMas').onclick = () => zoom(st.vista.s * 1.4, ...centro());
  $('zMenos').onclick = () => zoom(st.vista.s / 1.4, ...centro());
  $('zTodo').onclick = () => encuadra(st.tr.cimas.flatMap(c => [[c.lat, c.lon]]), 160);
  $('optPendientes').onchange = e => { mapa.dataset.pendientes = e.target.checked ? 'si' : 'no'; };
  new ResizeObserver(() => aplicaVista()).observe(mapa);
  encuadra(st.tr.cimas.map(c => [c.lat, c.lon]), 160);
}

function caraEn(e) {
  const r = $('mapa').getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left - st.vista.x) / st.vista.s);
  const y = Math.floor((e.clientY - r.top - st.vista.y) / st.vista.s);
  if (x < 0 || y < 0 || x >= W() || y >= H()) return 0;
  return st.etiquetas[y * W() + x];
}

function zoom(s, cx, cy) {
  const r = $('mapa').getBoundingClientRect();
  const min = Math.min(r.width / W(), r.height / H());
  s = Math.max(min, Math.min(6, s));
  const k = s / st.vista.s;
  st.vista.x = cx - (cx - st.vista.x) * k;
  st.vista.y = cy - (cy - st.vista.y) * k;
  st.vista.s = s;
  aplicaVista();
}

/** Encuadra unos puntos (lat, lon) con un margen en píxeles del mapa. */
function encuadra(puntos, margen) {
  const r = $('mapa').getBoundingClientRect();
  const xy = puntos.map(([la, lo]) => aMapa(la, lo));
  const x0 = Math.min(...xy.map(p => p[0])) - margen, x1 = Math.max(...xy.map(p => p[0])) + margen;
  const y0 = Math.min(...xy.map(p => p[1])) - margen, y1 = Math.max(...xy.map(p => p[1])) + margen;
  st.vista.s = Math.min(6, r.width / (x1 - x0), r.height / (y1 - y0));
  st.vista.x = r.width / 2 - (x0 + x1) / 2 * st.vista.s;
  st.vista.y = r.height / 2 - (y0 + y1) / 2 * st.vista.s;
  aplicaVista();
}

function aplicaVista() {
  const r = $('mapa').getBoundingClientRect();
  const { s } = st.vista;
  // No dejar que el mapa se salga del todo de la ventana.
  st.vista.x = Math.min(r.width * 0.5, Math.max(r.width * 0.5 - W() * s, st.vista.x));
  st.vista.y = Math.min(r.height * 0.5, Math.max(r.height * 0.5 - H() * s, st.vista.y));
  $('lienzo').style.transform = `translate(${st.vista.x}px, ${st.vista.y}px) scale(${s})`;
  // Rótulos y trazos a tamaño constante en pantalla.
  for (const g of document.querySelectorAll('#capaSVG .esc')) g.setAttribute('transform', `scale(${(1 / s).toFixed(4)})`);
  for (const t of document.querySelectorAll('#capaSVG .cima text')) { t.style.fontSize = '13px'; t.style.strokeWidth = '3px'; }
  for (const p of document.querySelectorAll('#capaSVG .cima path')) p.style.strokeWidth = '1.8px';
  for (const p of document.querySelectorAll('#capaSVG .itin')) p.style.strokeWidth = `${(2 / s).toFixed(2)}px`;
  $('capaSVG').querySelectorAll('.itin').forEach(p => p.setAttribute('stroke-dasharray', `${6 / s} ${4 / s}`));
}

/** Pinta las caras: todas apenas marcadas, la de debajo del ratón algo más y
 *  la elegida en azul señal. */
function pintaCaras() {
  const capa = $('capaCaras');
  const cx = capa.getContext('2d');
  const img = cx.createImageData(W(), H());
  const d = img.data;
  const sel = st.cara?.n || 0;
  const cimaSel = new Set(st.cima ? st.cima.caras.map(f => f.n) : []);
  for (let i = 0; i < st.etiquetas.length; i++) {
    const n = st.etiquetas[i];
    if (!n) continue;
    const o = i * 4;
    if (n === sel) { d[o] = 27; d[o + 1] = 110; d[o + 2] = 243; d[o + 3] = 120; }
    else if (n === st.hover) { d[o] = 27; d[o + 1] = 110; d[o + 2] = 243; d[o + 3] = 60; }
    else { d[o] = 16; d[o + 1] = 36; d[o + 2] = 58; d[o + 3] = cimaSel.has(n) ? 34 : 20; }
  }
  cx.putImageData(img, 0, 0);
}

/** Qué itinerario de OSM pasa por cada cara: sus puntos, sobre la imagen de
 *  etiquetas. Hace falta que lo crucen al menos 3 puntos. */
function itinerariosPorCara() {
  for (const it of st.tr.itinerarios) {
    const cuenta = {};
    for (const l of it.lineas) for (const [la, lo] of l) {
      const [x, y] = aMapa(la, lo).map(Math.floor);
      const n = x >= 0 && y >= 0 && x < W() && y < H() ? st.etiquetas[y * W() + x] : 0;
      if (n) cuenta[n] = (cuenta[n] || 0) + 1;
    }
    for (const [n, k] of Object.entries(cuenta)) if (k >= 3) (st.caras[n - 1].itin ??= []).push(it);
  }
}

/* --------------------------------------------------------------- elegir */

function pintaCimas() {
  $('cimas').innerHTML = st.tr.cimas.map(c =>
    `<button type="button" data-cima="${esc(c.nombre)}" aria-pressed="false">${esc(c.nombre)}<small>${miles(c.z)} m</small></button>`).join('');
  $('cimas').onclick = e => { const b = e.target.closest('button'); if (b) eligeCima(b.dataset.cima); };
}

function eligeCima(nombre, cara) {
  const c = st.tr.cimas.find(x => x.nombre === nombre);
  const cambia = st.cima !== c;
  st.cima = c;
  st.cara = c.caras.find(f => f.cara === cara) || (cambia ? c.caras[0] : st.cara) || c.caras[0];
  for (const b of $('cimas').children) b.setAttribute('aria-pressed', b.dataset.cima === nombre);
  for (const g of document.querySelectorAll('#capaSVG .cima')) g.classList.toggle('is-sel', g.dataset.cima === nombre);
  if (cambia && !cara) encuadra([[c.lat, c.lon]], 230);
  pintaCaras();
  pintaPanel();
}

/* ------------------------------------------------------------------- sol */

function horizonteEn(h, az) {
  const n = h.length, p = az / 360 * n;
  const i0 = Math.floor(p) % n, i1 = (i0 + 1) % n, f = p - Math.floor(p);
  return h[i0] * (1 - f) + h[i1] * f;
}

/** Sol, sombra o noche en un punto de la cara, cada 15 min. */
function solDelDia(m, dia) {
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
function tramoSol(serie) {
  const i0 = serie.indexOf('sol'), i1 = serie.lastIndexOf('sol');
  return i0 < 0 ? null : [SOL_DESDE + i0 * SOL_PASO, SOL_DESDE + (i1 + 1) * SOL_PASO];
}

/* ---------------------------------------------------------------- tiempo */

/** Valor de una variable a una altitud, con las tres cotas del sector del
 *  punto más cercano: interpola entre ellas y, fuera, prolonga el gradiente
 *  de las dos más próximas (acotado a ±1,2 °C/100 m). ESTIMADO. */
function aAltitud(sector, variable, i, z, { prolonga = true } = {}) {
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

function filasTiempo(dia, z, sector) {
  const p = st.prev;
  const filas = [];
  p.horas.forEach((h, i) => {
    if (!h.startsWith(dia)) return;
    const hora = Number(h.slice(11, 13));
    if (![7, 9, 11, 13, 15, 17].includes(hora)) return;   // la jornada, cada 2 h
    const t = aAltitud(sector, 'temperatura', i, z);
    const viento = aAltitud(sector, 'viento', i, z, { prolonga: false });
    const rachas = aAltitud(sector, 'rachas', i, z, { prolonga: false });
    const dir = sector.cotas.alta.series.direccion?.[i];
    const pr = sector.cotas.alta.series.precipitacion?.[i] ?? 0;
    const iso = sector.cotas.alta.series.congelacion?.[i];
    const nub = sector.cotas.alta.series.nubosidad?.[i];
    const cn = cotaNieve(iso);
    const fase = pr > 0.05 ? (cn != null && z >= cn ? 'nieve' : 'lluvia') : '';
    filas.push({ hora, i, t, viento, rachas, dir, pr, fase, iso, nub });
  });
  return filas;
}

/** Indicio de placas: nieve con viento fuerte en las horas previstas hasta el
 *  final del día elegido, y la cara a sotavento de ese viento. */
function indicioViento(cara, sector, dia) {
  const p = st.prev;
  const fin = p.horas.findLastIndex(h => h.startsWith(dia));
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
  const dif = Math.abs(((cara.orientacion - sotavento + 540) % 360) - 180);
  return dif <= 67 ? peor : null;
}

/* ----------------------------------------------------------------- panel */

function pintaPanel() {
  const c = st.cima, f = st.cara;
  const ref = c.tiempo_de;
  const sector = st.prev?.sectores?.[ref.sector];
  const des = f.z_alta - f.z_baja;
  const pend = [
    [f.pct_30_35, '#F59E0B', '30–35°'], [f.pct_35_40, '#EF4444', '35–40°'], [f.pct_40, '#7C3AED', '≥ 40°']];
  const resto = Math.max(0, 100 - f.pct_30_35 - f.pct_35_40 - f.pct_40);

  let html = `<p class="mu-eyebrow">${esc(c.nombre)} · ${miles(c.z)} m</p>
    <h2>Cara ${esc(f.cara)}</h2>
    <div class="tr-caras" role="group" aria-label="Caras">${c.caras.map(x =>
      `<button type="button" data-cara="${x.cara}" aria-pressed="${x === f}">${x.cara[0].toUpperCase() + x.cara.slice(1)}</button>`).join('')}</div>
    <div class="tr-cifras">
      <div class="tr-cifra"><small>Cotas</small><b>${miles(f.z_alta)}–${miles(f.z_baja)}</b></div>
      <div class="tr-cifra"><small>Desnivel</small><b>${des >= 800 ? '≥ ' : ''}${miles(des)} m</b></div>
      <div class="tr-cifra"><small>Mira al</small><b>${rumbo(f.orientacion)}</b></div>
    </div>
    <h3>Pendiente <span class="tr-etq tr-etq--osm" style="background:#E7EEF4;color:#35536E">MDT05 · medido</span></h3>
    <div class="tr-barra">${pend.map(([v, col]) => `<span style="width:${v}%;background:${col}"></span>`).join('')}<span style="width:${resto}%"></span></div>
    <p class="tr-barra-txt">Media ${String(f.pendiente_media).replace('.', ',')}° · ${pend.map(([v, , t]) => `${t}: ${v} %`).join(' · ')} de la superficie (${miles(f.area_ha)} ha).${des >= 800 ? ' La cara se calcula hasta 800 m bajo la cima: puede seguir más abajo.' : ''}</p>`;

  // Itinerario conocido
  html += `<h3>Itinerario</h3>`;
  html += f.itin?.length
    ? `<p><span class="tr-etq tr-etq--osm">OSM</span> ${f.itin.map(it => esc(it.nombre || 'itinerario sin nombre')).join(', ')}:
         trazado de OpenStreetMap, sin revisar por COTA. Línea ámbar discontinua en el mapa.</p>`
    : `<p class="tr-vacio">OpenStreetMap no tiene ningún itinerario de travesía por esta cara. COTA no traza rutas propias.</p>`;

  // Día
  if (st.dias.length) {
    const fmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
    html += `<h3>Día</h3><div class="tr-dias" role="group" aria-label="Día">${st.dias.map((d, k) =>
      `<button type="button" data-dia="${d}" aria-pressed="${d === st.dia}">${k === 0 ? 'Hoy' : k === 1 ? 'Mañana' : fmt.format(new Date(`${d}T12:00Z`))}</button>`).join('')}</div>`;
  }

  // Sol
  const dia = st.dia || new Date().toISOString().slice(0, 10);
  const series = f.muestras.map(m => ({ m, s: solDelDia(m, dia) }));
  const fmtTramo = s => { const t = tramoSol(s); return t ? `${hhmm(t[0])} a ${hhmm(t[1])}` : 'sin sol directo'; };
  const mitadAlta = series.slice(-2), mitadBaja = series.slice(0, 2);
  html += `<h3>Sol en la cara <span class="tr-etq tr-etq--est">CALCULADO · cielo despejado</span></h3>
    <p>Parte alta: <b>${fmtTramo(mitadAlta.at(-1).s)}</b> · parte baja: <b>${fmtTramo(mitadBaja[0].s)}</b>.</p>
    <div class="tr-sol">${[...series].reverse().map(({ m, s }) =>
      `<span>${miles(m.z)} m</span><div class="fila" title="${miles(m.z)} m · ${m.pend}° · mira al ${rumbo(m.ori)}">${s.map(x => `<i class="${x}"></i>`).join('')}</div>`).join('')}
      <span></span><div class="eje"><span>6 h</span><span>9</span><span>12</span><span>15</span><span>18</span><span>21 h</span></div>
    </div>
    <div class="tr-sol-ley"><span><i style="background:#F8C24A"></i>Sol</span><span><i style="background:#C4D2DD"></i>Sombra (relieve o ladera de espaldas)</span><span><i style="background:#37465B"></i>Noche</span></div>
    <p class="tr-nota">Cinco puntos de la cara, de la cima a la base, con el horizonte real de cada uno (72 rumbos sobre el MDT05). Las nubes no cuentan aquí: mira la tabla de abajo.</p>`;

  // Tiempo
  if (sector && st.dia) {
    const arriba = filasTiempo(st.dia, f.z_alta, sector);
    const abajo = filasTiempo(st.dia, f.z_baja, sector);
    const t = v => (v == null ? '—' : `${Math.round(v)}°`.replace('-', '−'));
    const kmh = v => (v == null ? '—' : Math.round(v));
    html += `<h3>Tiempo <span class="tr-etq tr-etq--est">ESTIMADO</span></h3>
      <table class="tr-tabla"><thead><tr><th>Hora</th><th>Cima ${miles(f.z_alta)} m</th><th>Base ${miles(f.z_baja)} m</th>
        <th>Viento cima</th><th>Precip.</th><th>Isocero</th><th>Nubes</th></tr></thead><tbody>
      ${arriba.map((r, k) => `<tr><td>${r.hora} h</td><td>${t(r.t)}</td><td>${t(abajo[k]?.t)}</td>
        <td>${kmh(r.viento)}${r.rachas != null ? ` (${kmh(r.rachas)})` : ''} ${r.dir != null ? rumbo(r.dir) : ''}</td>
        <td>${r.pr > 0.05 ? `${String(Math.round(r.pr * 10) / 10).replace('.', ',')} mm ${r.fase}` : '—'}</td>
        <td>${r.iso != null ? miles(Math.round(r.iso / 50) * 50) : '—'}</td>
        <td>${r.nub != null ? `${Math.round(r.nub)} %` : '—'}</td></tr>`).join('')}
      </tbody></table>
      <p class="tr-nota">Columna del punto COTA más cercano (${esc(ref.ref)}, a ${String(ref.km).replace('.', ',')} km), llevada a la altitud de la cima y de la base con el gradiente de sus tres cotas. Viento en km/h, rachas entre paréntesis. Fase: nieve por encima de isocero − 200 m (convención). No es una previsión hecha para esa cima.</p>`;
    const ind = indicioViento(f, sector, st.dia);
    if (ind) {
      html += `<p class="tr-indicio"><b>Indicio:</b> nieve con viento de ${rumbo(ind.dir)} de hasta ${Math.round(ind.v)} km/h antes del día elegido, y esta cara queda a sotavento: posible acumulación de placas de viento. Es un indicio de los datos, no una evaluación de aludes: manda el boletín oficial.</p>`;
    }
  } else {
    html += `<h3>Tiempo</h3><p class="tr-vacio">Sin previsión cargada.</p>`;
  }

  $('panel').innerHTML = html;
  $('panel').querySelector('.tr-caras').onclick = e => {
    const b = e.target.closest('button'); if (b) eligeCima(c.nombre, b.dataset.cara);
  };
  $('panel').querySelector('.tr-dias')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (b) { st.dia = b.dataset.dia; pintaPanel(); }
  });
}

function pintaPie() {
  const m = st.tr.metodo;
  $('pie').innerHTML = `<p><b>Piloto</b> · cimas elegidas por COTA entre las de OpenStreetMap; caras calculadas sobre el relieve.</p>
    <p>Montaña: ${esc(m.montana)}. Caras: ${esc(m.caras)}. Sol: ${esc(m.sol)}. Pendientes: ${esc(m.pendientes)} (colores habituales de los mapas de aludes; no están en el libro de marca).</p>
    <p>${st.tr.fuentes.map(esc).join(' · ')}. Tiempo: motor COTA (GFS · IFS · ICON-EU)${st.prev ? `, generado ${esc(st.prev.generado_en)}` : ''}.</p>`;
}

inicia();
