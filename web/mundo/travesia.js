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
 * Datos: travesia.json (construccion/travesia.py) y prevision.json de la zona
 * de travesía de la estación (travesia_zona.js): Val d'Aran o Valle de Tena.
 */

import { cotaNieve } from './meteo.js';
import { sinPunto, refPunto } from './datos.js';
import { Vista3D, hayWebGL } from './travesia3d.js';
import { solDelDia, tramoSol, aAltitud, indicioViento, puntoCercano,
         pideBoletin as pideBoletinICGC } from './travesia_tiempo.js';
import { indiceBusqueda, busca, zonaDe, salidasDeCima } from './travesia_busca.js';
import { MapaMovil } from './mapa_movil.js';
import { zonaTravesia, aplicaZona, conEstacion } from './travesia_zona.js';
import { GRADOS, pideBoletinAragon, boletinAragonHtml, alCaducar } from './aludes.js';

const Z = zonaTravesia();

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const rumbo = g => RUMBOS[Math.round(((g % 360) + 360) % 360 / 45) % 8];
const miles = n => Math.round(n).toLocaleString('es-ES');
const hhmm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

const st = { tr: null, prev: null, cima: null, cara: null, dia: null, ruta: null, bpa: null, v3d: null,
             refugios: [], refugiosDatos: null, refugio: null,
             salidas: [], zona: null, desdeZona: null, indice: [],
             vista: { s: 1, x: 0, y: 0 }, etiquetas: null, hover: 0 };

/* -------------------------------------------------------------- arranque */

async function inicia() {
  aplicaZona(Z);
  const [tr, prev, ref, zonas] = await Promise.all([
    fetch(`${Z.datos}travesia.json`).then(r => r.json()),
    fetch(Z.prevision).then(r => r.json()).catch(() => null),
    // Refugios de OSM (construccion/travesia_refugios.py). Sin ellos, el
    // resto funciona igual.
    fetch(`${Z.datos}travesia_refugios.json`).then(r => r.json()).catch(() => null),
    // Salidas de itinerarios y sus cimas (construccion/travesia_zonas.py),
    // para buscar por lugar. Sin ellas, se busca por cima y refugio.
    fetch(`${Z.datos}travesia_zonas.json`).then(r => r.json()).catch(() => null),
  ]);
  tr.dir = Z.datos;               // de donde la vista 3D pide relieve y teselas
  st.tr = tr;
  st.refugiosDatos = ref;
  st.refugios = ref?.refugios || [];
  st.salidas = zonas?.salidas || [];
  st.prev = prev;
  // Índice global de cara = el número de la imagen de etiquetas.
  let n = 0;
  for (const c of tr.cimas) for (const f of c.caras) { f.n = ++n; f.cima = c; }
  st.caras = tr.cimas.flatMap(c => c.caras);
  st.dias = prev ? [...new Set(prev.horas.map(h => h.slice(0, 10)))].slice(0, 3) : [];
  st.dia = st.dias[0] || null;

  montaMovil();
  pideBoletin();
  await montaMapa();
  montaBuscador();
  pintaPie();
  $('vista').onclick = e => { const b = e.target.closest('button'); if (b) ponVista(b.dataset.vista); };
  ponVista(hayWebGL() ? '3d' : '2d');
  // ?cima=… abre esa cima (lo usa «Ver sus caras en Travesía» de planifica.html);
  // ?zona=salida:<id> o ?zona=pueblo:<nombre>, esa zona.
  const q = new URLSearchParams(location.search);
  const pedida = q.get('cima');
  const inicial = st.tr.cimas.some(c => c.nombre === Z.cima) ? Z.cima : st.tr.cimas[0].nombre;
  eligeCima(st.tr.cimas.some(c => c.nombre === pedida) ? pedida : inicial);
  if (q.get('zona')) eligeZona(q.get('zona'));
}

/** En el teléfono: el mapa no atrapa el dedo, se puede ampliar, las capas se
 *  despliegan y una barra dice qué hay elegido (mapa_movil.js). */
function montaMovil() {
  const caja = document.querySelector('.tr-mapa-caja');
  st.movil = new MapaMovil({ caja, boton: $('ampliar'), ancho: 900 });
  $('verCapas').onclick = () => {
    const abre = caja.dataset.capas !== 'si';
    caja.dataset.capas = abre ? 'si' : 'no';
    $('verCapas').setAttribute('aria-expanded', String(abre));
  };
  $('irFicha').onclick = () => {
    st.movil.amplia(false);
    $('panel').scrollIntoView({ block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
}

/** Lo elegido, en la barra de debajo del mapa. */
function ponFicha(texto) {
  $('irFicha').hidden = false;
  $('irFicha').innerHTML = `<b>${esc(texto)}</b><span>Ver sus datos</span>`;
}

/** 3D (MapLibre, si hay WebGL) o el mapa 2D de siempre. */
function ponVista(modo) {
  const tres = modo === '3d';
  $('mapa3d').hidden = !tres;
  $('mapa').hidden = tres;
  document.body.dataset.vista = modo;
  for (const b of $('vista').children) b.setAttribute('aria-pressed', b.dataset.vista === modo);
  if (tres && !st.v3d) {
    st.v3d = new Vista3D($('mapa3d'), st.tr, {
      alElegirCara: n => { const f = st.caras[n - 1]; st.ruta = null; eligeCima(f.cima.nombre, f.cara); },
      alElegirRuta: k => eligeRuta(st.tr.itinerarios[k]),
      alElegirCima: nombre => eligeCima(nombre),
    });
    st.v3d.creado.then(ml => st.movil.ponMapa(ml)).catch(() => {});
    st.v3d.ponRefugios(st.refugios, eligeRefugio);
    st.v3d.listo.then(() => {
      st.v3d.capa('refugios', $('optRefugios').checked);
      st.v3d.capa('pendientes', $('optPendientes').checked);
      st.v3d.capa('zonas', $('optZonas').checked);
      st.v3d.capa('orto', $('optOrto').checked);
      if (st.zona || st.desdeZona) marcaZona(st.zona || st.desdeZona);
      if (st.ruta) st.v3d.muestraRuta(st.tr.itinerarios.indexOf(st.ruta), st.ruta);
      else if (st.zona) st.v3d.encuadra(puntosZona(st.zona));
      else if (st.cara) st.v3d.muestraCara(st.cara);
    }).catch(() => ponVista('2d'));
  }
  if (tres) st.v3d?.redimensiona();
  else if (st.zona) encuadra(puntosZona(st.zona), 90);
  else if (st.cima) encuadra([[st.cima.lat, st.cima.lon]], 230);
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
  $('imgRelieve').src = `${Z.datos}${m.relieve}`;
  $('imgPendientes').src = `${Z.datos}${m.pendientes}`;

  // Etiquetas de cara: qué cara hay en cada píxel.
  const img = new Image();
  img.src = `${Z.datos}${m.caras}`;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = m.ancho; cv.height = m.alto;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const rgba = cx.getImageData(0, 0, m.ancho, m.alto).data;
  // Rojo + 256 × verde: con las cimas de Vielha hay más de 255 caras.
  st.etiquetas = new Uint16Array(m.ancho * m.alto);
  for (let i = 0; i < st.etiquetas.length; i++) st.etiquetas[i] = rgba[i * 4] + 256 * rgba[i * 4 + 1];

  const capa = $('capaCaras');
  capa.width = m.ancho; capa.height = m.alto;

  // Itinerarios de OSM y cimas, en SVG.
  const svg = $('capaSVG');
  svg.setAttribute('viewBox', `0 0 ${m.ancho} ${m.alto}`);
  let html = '';
  for (const [k, it] of st.tr.itinerarios.entries()) {
    for (const l of it.lineas) {
      html += `<polyline class="itin" data-ruta="${k}" points="${l.map(([la, lo]) => aMapa(la, lo).map(v => v.toFixed(1)).join(',')).join(' ')}"/>`;
    }
  }
  for (const p of st.tr.pueblos || []) {
    const [x, y] = aMapa(p.lat, p.lon);
    html += `<g class="pueblo" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g class="esc"><circle r="3"/><text x="6" y="4">${esc(p.nombre)}</text></g></g>`;
  }
  // Refugios: casita blanca con su nombre, todos iguales (el tipo, en su
  // ficha).
  for (const r of st.refugios) {
    const [x, y] = aMapa(r.lat, r.lon);
    html += `<g class="refugio refugio--${r.tipo}" data-refugio="${esc(r.id)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g class="esc"><path d="M-5.5 5V-1L0-6.5 5.5-1V5Z"/><text x="9" y="4">${esc(r.nombre || 'Refugio sin nombre')}</text></g></g>`;
  }
  html += '<g class="salidas"></g>';
  for (const c of st.tr.cimas) {
    const [x, y] = aMapa(c.lat, c.lon);
    html += `<g class="cima" data-cima="${esc(c.nombre)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g class="esc"><path d="M-6 4 0-6 6 4Z"/><text x="9" y="4">${esc(nombreCompleto(c))} <tspan class="cota">${miles(c.z)} m</tspan></text></g></g>`;
  }
  svg.innerHTML = html;
  itinerariosPorCara();

  // Ratón, dedo y teclado.
  const mapa = $('mapa');
  let arrastre = null, punteros = new Map(), pinza = null;
  mapa.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;      // los botones de zoom no eligen nada
    mapa.setPointerCapture(e.pointerId);
    punteros.set(e.pointerId, [e.clientX, e.clientY]);
    if (punteros.size === 2) {
      const [a, b] = [...punteros.values()];
      pinza = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: st.vista.s, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    }
    arrastre = { x: e.clientX, y: e.clientY, vx: st.vista.x, vy: st.vista.y, movido: false };
  });
  mapa.addEventListener('pointermove', e => {
    if (punteros.has(e.pointerId)) punteros.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinza && punteros.size === 2) {
      const [a, b] = [...punteros.values()];
      const r = mapa.getBoundingClientRect();
      // Los dos dedos también arrastran: lo que se mueve su punto medio.
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      st.vista.x += m[0] - pinza.m[0]; st.vista.y += m[1] - pinza.m[1]; pinza.m = m;
      zoom(pinza.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinza.d,
           (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      arrastre = null;
      return;
    }
    if (arrastre) {
      const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
      // En el teléfono un dedo es para la página: el mapa pide dos.
      const ajeno = st.movil.compartido && e.pointerType === 'touch';
      if (Math.hypot(dx, dy) > 4) { arrastre.movido = true; if (ajeno) avisaDosDedos(); else mapa.classList.add('is-arrastrando'); }
      if (arrastre.movido && !ajeno) { st.vista.x = arrastre.vx + dx; st.vista.y = arrastre.vy + dy; aplicaVista(); }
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
      const ref = $('optRefugios').checked ? refugioEn(e) : null;
      const ruta = ref ? null : rutaEn(e);
      if (ref) eligeRefugio(ref.id);
      else if (ruta) eligeRuta(ruta);
      else {
        const n = caraEn(e);
        if (n) { const f = st.caras[n - 1]; st.ruta = null; eligeCima(f.cima.nombre, f.cara); }
      }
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
  // Con dos dedos el gesto es del mapa, no de la página.
  mapa.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  let tAviso = 0;
  const avisaDosDedos = () => {
    mapa.classList.add('is-dosdedos');
    clearTimeout(tAviso);
    tAviso = setTimeout(() => mapa.classList.remove('is-dosdedos'), 900);
  };
  const centro = () => { const r = mapa.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $('zMas').onclick = () => zoom(st.vista.s * 1.4, ...centro());
  $('zMenos').onclick = () => zoom(st.vista.s / 1.4, ...centro());
  $('zTodo').onclick = () => encuadra(st.tr.cimas.flatMap(c => [[c.lat, c.lon]]), 160);
  $('optPendientes').onchange = e => {
    mapa.dataset.pendientes = e.target.checked ? 'si' : 'no';
    st.v3d?.capa('pendientes', e.target.checked);
  };
  $('optOrto').onchange = e => st.v3d?.capa('orto', e.target.checked);
  $('optRefugios').onchange = e => {
    mapa.dataset.refugios = e.target.checked ? 'si' : 'no';
    st.v3d?.capa('refugios', e.target.checked);
  };
  // Itinerarios: se pueden ocultar en el mapa en planta (el 3D los dibuja
  // sólo cuando se elige uno).
  $('optItin').onchange = e => { $('mapa').dataset.itin = e.target.checked ? 'si' : 'no'; };
  // Zonas de aludes cartografiadas por el ICGC: se piden a su WMS en directo
  // (EPSG:4326 es la misma proyección que el mapa), sólo al encender la capa.
  // Sólo en Cataluña: en el Valle de Tena la capa no se ofrece (aplicaZona).
  $('optZonas').onchange = e => {
    const img = $('imgZonas');
    if (e.target.checked && !img.src) {
      const c = st.tr.caja;
      img.src = 'https://geoserveis.icgc.cat/geoserver/nivoallaus/wms?service=WMS&version=1.3.0&request=GetMap' +
        `&layers=zonesallaus_color&styles=&crs=EPSG:4326&bbox=${c.lat_min},${c.lon_min},${c.lat_max},${c.lon_max}` +
        `&width=${W()}&height=${H()}&format=image/png&transparent=true`;
    }
    mapa.dataset.zonas = e.target.checked ? 'si' : 'no';
    st.v3d?.capa('zonas', e.target.checked);
  };
  new ResizeObserver(() => aplicaVista()).observe(mapa);
  encuadra(st.tr.cimas.map(c => [c.lat, c.lon]), 160);
}

/** Refugio bajo el puntero: el más cercano a menos de 12 px de pantalla. */
function refugioEn(e) {
  const r = $('mapa').getBoundingClientRect();
  const mx = (e.clientX - r.left - st.vista.x) / st.vista.s, my = (e.clientY - r.top - st.vista.y) / st.vista.s;
  let mejor = null, dmin = 12 / st.vista.s;
  for (const ref of st.refugios) {
    const [x, y] = aMapa(ref.lat, ref.lon);
    const d = Math.hypot(mx - x, my - y);
    if (d < dmin) { dmin = d; mejor = ref; }
  }
  return mejor;
}

/** Itinerario bajo el puntero: el más cercano a menos de 8 px de pantalla. */
function rutaEn(e) {
  const r = $('mapa').getBoundingClientRect();
  const mx = (e.clientX - r.left - st.vista.x) / st.vista.s, my = (e.clientY - r.top - st.vista.y) / st.vista.s;
  const tol = 8 / st.vista.s;
  let mejor = null, dmin = tol;
  for (const it of st.tr.itinerarios) {
    for (const l of it.lineas) {
      for (let i = 1; i < l.length; i++) {
        const [ax, ay] = aMapa(...l[i - 1]), [bx, by] = aMapa(...l[i]);
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / ((dx * dx + dy * dy) || 1)));
        const d = Math.hypot(mx - ax - t * dx, my - ay - t * dy);
        if (d < dmin) { dmin = d; mejor = it; }
      }
    }
  }
  return mejor;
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
  if (!r.width) return;                    // oculto (vista 3D): nada que encuadrar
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
  if (!r.width) return;
  const { s } = st.vista;
  // No dejar que el mapa se salga del todo de la ventana.
  st.vista.x = Math.min(r.width * 0.5, Math.max(r.width * 0.5 - W() * s, st.vista.x));
  st.vista.y = Math.min(r.height * 0.5, Math.max(r.height * 0.5 - H() * s, st.vista.y));
  $('lienzo').style.transform = `translate(${st.vista.x}px, ${st.vista.y}px) scale(${s})`;
  // Rótulos y trazos a tamaño constante en pantalla.
  for (const g of document.querySelectorAll('#capaSVG .esc')) g.setAttribute('transform', `scale(${(1 / s).toFixed(4)})`);
  for (const t of document.querySelectorAll('#capaSVG .cima text')) { t.style.fontSize = '13px'; t.style.strokeWidth = '3px'; }
  for (const t of document.querySelectorAll('#capaSVG .pueblo text')) { t.style.fontSize = '11px'; t.style.strokeWidth = '3px'; }
  for (const t of document.querySelectorAll('#capaSVG .refugio text')) { t.style.fontSize = '12px'; t.style.strokeWidth = '3px'; }
  for (const p of document.querySelectorAll('#capaSVG .refugio path')) p.style.strokeWidth = '1.6px';
  for (const t of document.querySelectorAll('#capaSVG .salida text')) { t.style.fontSize = t.classList.contains('p') ? '11px' : '12px'; t.style.strokeWidth = t.classList.contains('p') ? '0' : '3px'; }
  for (const p of document.querySelectorAll('#capaSVG .cima path')) p.style.strokeWidth = '1.8px';
  for (const p of document.querySelectorAll('#capaSVG .itin')) p.style.strokeWidth = `${((p.classList.contains('is-sel') ? 3.5 : 1.6) / s).toFixed(2)}px`;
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

/** El nombre de OSM y, si las reseñas la llaman de otra forma, ese nombre
 *  también: «Tuc des Molassi (Tuca de Betren)». */
const nombreCompleto = c => (c.alias ? `${c.nombre} (${c.alias})` : c.nombre);

/* ------------------------------------------------------------- buscador */

/** Campo con lista desplegable (patrón combobox de la ARIA): se escribe una
 *  cima, un refugio o un lugar y se elige con el ratón, el dedo o las
 *  flechas y Entrar. Escape cierra y deja lo que estaba. */
function montaBuscador() {
  st.indice = indiceBusqueda({ cimas: st.tr.cimas, refugios: st.refugios, salidas: st.salidas, pueblos: st.tr.pueblos });
  const campo = $('campoCima'), lista = $('listaCima');
  let opciones = [], activa = -1, previo = '';

  const pinta = () => {
    const grupos = busca(st.indice, campo.value);
    opciones = grupos.flatMap(g => g.items);
    activa = opciones.length ? 0 : -1;
    if (!campo.value.trim()) {
      lista.innerHTML = `<li class="tr-busca__nada" role="presentation">Escribe una cima, un refugio o un lugar de salida: ${esc(Z.ejemplos)}.</li>`;
    } else if (!opciones.length) {
      lista.innerHTML = '<li class="tr-busca__nada" role="presentation">Nada con ese nombre en el mapa de Travesía.</li>';
    } else {
      let k = 0;
      lista.innerHTML = grupos.map(g => `<li class="tr-busca__grupo" role="presentation">${esc(g.titulo)}</li>` +
        g.items.map(it => `<li role="option" id="trOp${k}" data-k="${k++}" aria-selected="false">
          <i class="tr-busca__ico tr-busca__ico--${it.tipo}" aria-hidden="true"></i>
          <span><b>${esc(it.nombre)}</b><small>${esc(it.detalle)}</small></span></li>`).join('') +
        (g.mas ? `<li class="tr-busca__mas" role="presentation">y ${g.mas} más: escribe algo más del nombre</li>` : '')).join('');
    }
    lista.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    marca();
  };
  const marca = () => {
    for (const li of lista.querySelectorAll('[role="option"]')) li.setAttribute('aria-selected', Number(li.dataset.k) === activa);
    if (activa >= 0) {
      campo.setAttribute('aria-activedescendant', `trOp${activa}`);
      $(`trOp${activa}`)?.scrollIntoView({ block: 'nearest' });
    } else campo.removeAttribute('aria-activedescendant');
  };
  const cierra = () => {
    lista.hidden = true;
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  };
  const elige = it => {
    cierra();
    campo.blur();
    st.desdeZona = null;
    if (it.tipo === 'zona') eligeZona(it.clave);
    else if (it.tipo === 'refugio') eligeRefugio(it.clave);
    else { marcaZona(null); eligeCima(it.clave); }
  };

  campo.addEventListener('focus', () => { previo = campo.value; campo.select(); pinta(); });
  campo.addEventListener('input', pinta);
  campo.addEventListener('blur', () => { cierra(); if (!campo.value.trim()) campo.value = previo; });
  campo.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (lista.hidden) return pinta();
      if (!opciones.length) return;
      activa = (activa + (e.key === 'ArrowDown' ? 1 : opciones.length - 1)) % opciones.length;
      marca();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (opciones[activa]) elige(opciones[activa]);
    } else if (e.key === 'Escape') {
      e.preventDefault();               // si no, el navegador vacía el campo de búsqueda
      campo.value = previo;
      cierra();
    }
  });
  // pointerdown y no click: el blur del campo cerraría la lista antes.
  lista.addEventListener('pointerdown', e => {
    const li = e.target.closest('[role="option"]');
    e.preventDefault();
    if (li) elige(opciones[li.dataset.k]);
  });
  $('nCimas').textContent = `${st.tr.cimas.length} cimas con itinerario conocido, ${st.tr.itinerarios.length} itinerarios`
    + (st.salidas.length ? ` y ${st.salidas.length} ${st.salidas.length === 1 ? 'salida' : 'salidas'}` : '');
}

/** El nombre de lo elegido, en el campo (salvo si se está escribiendo). */
function ponCampo(texto) {
  const campo = $('campoCima');
  if (campo && document.activeElement !== campo) campo.value = texto || '';
}

function eligeCima(nombre, cara) {
  if (st.ruta) eligeRuta(null);
  if (st.refugio) marcaRefugio(null);
  if (st.zona) { st.desdeZona = st.zona; st.zona = null; }
  const c = st.tr.cimas.find(x => x.nombre === nombre);
  const cambia = st.cima !== c;
  st.cima = c;
  st.cara = c.caras.find(f => f.cara === cara) || (cambia ? c.caras[0] : st.cara) || c.caras[0];
  ponCampo(nombreCompleto(c));
  for (const g of document.querySelectorAll('#capaSVG .cima')) g.classList.toggle('is-sel', g.dataset.cima === nombre);
  if (cambia && !cara) encuadra([[c.lat, c.lon]], 230);
  pintaCaras();
  st.v3d?.muestraCara(st.cara);
  st.v3d?.marcaCima(nombre);
  pintaPanel();
}

/* ------------------------------------------------------------------- sol */

/* ---------------------------------------------------------------- tiempo */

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

/* --------------------------------- boletín oficial (ICGC; Aragón, aludes.js) */

async function pideBoletin() {
  if (Z.bol.aragon) {
    st.bpa = await pideBoletinAragon();
    alCaducar(st.bpa, () => { if (st.cima) pintaPanel(); });
    if (st.cima) pintaPanel();
    return;
  }
  if (!Z.bol.directo) return;        // Andorra: no se lee, se enlaza
  st.bpa = await pideBoletinICGC();
  if (st.cima) pintaPanel();
}

/** `de`: la cima o el itinerario, con su zona (ICGC) o sus zonas (Aragón). */
function boletinHtml(de) {
  const enlace = Z.bol.enlace;
  if (Z.bol.aragon) return boletinAragonHtml(st.bpa, de.aludes, enlace);
  const zona = de.zona_aludes;
  if (Z.bol.frase) return `<div class="tr-bpa"><b>Boletín de aludes:</b> ${Z.bol.frase}</div>`;
  if (!Z.bol.directo) {
    return `<div class="tr-bpa"><b>Boletín de aludes:</b> COTA no lee todavía ${Z.bol.quien}.
      Consúltalo antes de salir en ${enlace}. Sin leerlo no hay grado: no significa peligro bajo.</div>`;
  }
  if (!zona) return `<div class="tr-bpa"><b>Boletín de aludes:</b> fuera de las zonas del ICGC. Consulta ${enlace}.</div>`;
  if (!st.bpa) return `<div class="tr-bpa">Boletín de aludes (${esc(zona.nombre)}): cargando…</div>`;
  const z = st.bpa.zonas?.find(x => Number(x.id_zona) === zona.id_bpa);
  if (st.bpa.error || !z) return `<div class="tr-bpa"><b>Boletín de aludes:</b> sin datos (no se ha podido leer). Consulta ${enlace}.</div>`;
  const g = Number(z.grau_perill_primari);
  const vigente = g >= 1 && z.datavalidesabutlleti >= st.bpa.pedido;
  if (!vigente) {
    return `<div class="tr-bpa"><b>Boletín de aludes (${esc(z.nom_zona)}):</b> sin boletín en vigor
      (último: ${esc(z.databutlleti)}; el ICGC sólo lo emite en temporada). Sin boletín no hay grado: no significa peligro bajo. ${enlace}</div>`;
  }
  const [nombre, color] = GRADOS[g] || ['—', '#9BAABB'];
  return `<div class="tr-bpa tr-bpa--vigente">
    <span class="tr-grado" style="--c:${color}">${g}</span>
    <div><b>Peligro de aludes ${g} (${nombre})</b> <small>Boletín oficial del ICGC para ${esc(z.nom_zona)}, válido hasta el ${esc(new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${z.datavalidesabutlleti}T12:00:00Z`)))}</small>
    ${z.text_estat_mantell && z.text_estat_mantell !== 'None' ? `<p>${esc(z.text_estat_mantell.slice(0, 260))}${z.text_estat_mantell.length > 260 ? '…' : ''}</p>` : ''}
    <small>Texto completo: ${enlace}</small></div></div>`;
}

/* ----------------------------------------------------------------- panel */

const PEND = ['#F59E0B', '#EF4444', '#7C3AED'];

function diasHtml() {
  if (!st.dias.length) return '';
  const fmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  return `<h3>Día</h3><div class="tr-dias" role="group" aria-label="Día">${st.dias.map((d, k) =>
    `<button type="button" data-dia="${d}" aria-pressed="${d === st.dia}">${k === 0 ? 'Hoy' : k === 1 ? 'Mañana' : fmt.format(new Date(`${d}T12:00Z`))}</button>`).join('')}</div>`;
}

/** Barras de sol de unos puntos (de abajo arriba), dibujadas de arriba abajo. */
function solHtml(muestras, titulo, nota) {
  const dia = st.dia || new Date().toISOString().slice(0, 10);
  const series = muestras.map(m => ({ m, s: solDelDia(m, dia) }));
  const tramo = s => { const t = tramoSol(s); return t ? `${hhmm(t[0])} a ${hhmm(t[1])}` : 'sin sol directo'; };
  return `<h3>${titulo} <span class="tr-etq tr-etq--est">CALCULADO</span> <span class="tr-etq tr-etq--est">CON CIELO DESPEJADO</span></h3>
    <p>Parte alta: <b>${tramo(series.at(-1).s)}</b>. Parte baja: <b>${tramo(series[0].s)}</b>.</p>
    <div class="tr-sol">${[...series].reverse().map(({ m, s }) =>
      `<span>${miles(m.z)} m</span><div class="fila" title="${miles(m.z)} m, ${m.pend}°, mira al ${rumbo(m.ori)}">${s.map(x => `<i class="${x}"></i>`).join('')}</div>`).join('')}
      <span></span><div class="eje"><span>6 h</span><span>9</span><span>12</span><span>15</span><span>18</span><span>21 h</span></div>
    </div>
    <div class="tr-sol-ley"><span><i style="background:#F8C24A"></i>Sol</span><span><i style="background:#C4D2DD"></i>Sombra (relieve o ladera de espaldas)</span><span><i style="background:#37465B"></i>Noche</span></div>
    <p class="tr-nota">${nota} Cada punto con su horizonte real (72 rumbos sobre el MDT05). Las nubes no cuentan aquí: mira la tabla del tiempo.</p>`;
}

function tiempoHtml(zArriba, zAbajo, ref, orientacion) {
  const sector = st.prev?.sectores?.[ref?.sector];
  if (!sector || !st.dia) return `<h3>Tiempo</h3><p class="tr-vacio">Sin previsión cargada.</p>`;
  const arriba = filasTiempo(st.dia, zArriba, sector);
  const abajo = filasTiempo(st.dia, zAbajo, sector);
  const t = v => (v == null ? '—' : `${Math.round(v)}°`.replace('-', '−'));
  const kmh = v => (v == null ? '—' : Math.round(v));
  let html = `<h3>Tiempo <span class="tr-etq tr-etq--est">ESTIMADO</span></h3>
    <table class="tr-tabla"><thead><tr><th>Hora</th><th>Arriba ${miles(zArriba)} m</th><th>Abajo ${miles(zAbajo)} m</th>
      <th>Viento arriba</th><th>Precip.</th><th>0 °C a</th><th>Nubes</th></tr></thead><tbody>
    ${arriba.map((r, k) => `<tr><td>${r.hora} h</td><td>${t(r.t)}</td><td>${t(abajo[k]?.t)}</td>
      <td>${kmh(r.viento)}${r.rachas != null ? ` (${kmh(r.rachas)})` : ''} ${r.dir != null ? rumbo(r.dir) : ''}</td>
      <td>${r.pr > 0.05 ? `${String(Math.round(r.pr * 10) / 10).replace('.', ',')} mm ${r.fase}` : '—'}</td>
      <td>${r.iso != null ? `${miles(Math.round(r.iso / 50) * 50)} m` : '—'}</td>
      <td>${r.nub != null ? `${Math.round(r.nub)} %` : '—'}</td></tr>`).join('')}
    </tbody></table>
    <p class="tr-nota">Calculado a partir del punto con previsión de COTA más cercano (${esc(refPunto(ref.ref))}, a ${String(ref.km).replace('.', ',')} km), ajustando la temperatura a cada altura. Viento en km/h, con las rachas entre paréntesis. «0 °C a» es la altura a la que la temperatura baja de cero (isocero); se estima que nieva desde unos 200 m más abajo. No es una previsión hecha para este lugar.</p>`;
  const ind = orientacion != null ? indicioViento(st.prev, orientacion, sector, st.dia) : null;
  if (ind) {
    html += `<p class="tr-indicio"><b>Indicio:</b> nieve con viento de ${rumbo(ind.dir)} de hasta ${Math.round(ind.v)} km/h antes del día elegido, y esta ladera queda a sotavento: posible acumulación de placas de viento. Es un indicio de los datos, no una evaluación de aludes: manda el boletín oficial.</p>`;
  }
  return html;
}

const etqFuente = it => (it.fuente === 'camptocamp'
  ? '<span class="tr-etq tr-etq--osm">camptocamp (CC BY-SA)</span>'
  : '<span class="tr-etq tr-etq--osm">OSM</span>');

function pintaPanel() {
  if (st.refugio) return pintaRefugio();
  if (st.ruta) return pintaRuta();
  if (st.zona) return pintaZona();
  const c = st.cima, f = st.cara;
  const des = f.z_alta - f.z_baja;
  const pend = [[f.pct_30_35, PEND[0], '30–35°'], [f.pct_35_40, PEND[1], '35–40°'], [f.pct_40, PEND[2], '≥ 40°']];
  const resto = Math.max(0, 100 - f.pct_30_35 - f.pct_35_40 - f.pct_40);

  const zv = st.desdeZona;
  ponFicha(`${c.nombre}, cara ${f.cara}`);
  let html = `${zv ? `<button type="button" class="tr-volver" data-zona="${esc(zv.clave)}">← ${esc(zv.nombre)}</button>` : ''}
    <p class="mu-eyebrow">${esc(nombreCompleto(c))}, ${miles(c.z)} m</p>
    <h2>Cara ${esc(f.cara)}</h2>
    <a class="tr-planifica" href="${conEstacion(`planifica.html?destino=${encodeURIComponent(c.nombre)}`, Z)}">Planificar una travesía hasta aquí</a>
    ${boletinHtml(c)}
    <div class="tr-caras" role="group" aria-label="Caras">${c.caras.map(x =>
      `<button type="button" data-cara="${x.cara}" aria-pressed="${x === f}">${x.cara[0].toUpperCase() + x.cara.slice(1)}</button>`).join('')}</div>
    <div class="tr-cifras">
      <div class="tr-cifra"><small>Cotas</small><b>${miles(f.z_alta)}–${miles(f.z_baja)}</b></div>
      <div class="tr-cifra"><small>Desnivel</small><b>${des >= 800 ? '≥ ' : ''}${miles(des)} m</b></div>
      <div class="tr-cifra"><small>Mira al</small><b>${rumbo(f.orientacion)}</b></div>
    </div>
    <h3>Pendiente <span class="tr-etq tr-etq--med">MDT05, medido</span></h3>
    <div class="tr-barra">${pend.map(([v, col]) => `<span style="width:${v}%;background:${col}"></span>`).join('')}<span style="width:${resto}%"></span></div>
    <p class="tr-barra-txt">Media ${String(f.pendiente_media).replace('.', ',')}°. ${pend.map(([v, , t]) => `${t}: ${v} %`).join(', ')} de la superficie (${miles(f.area_ha)} ha).${des >= 800 ? ' La cara se calcula hasta 800 m bajo la cima: puede seguir más abajo.' : ''}</p>`;

  // Itinerarios conocidos que pasan por la cara
  html += `<h3>Itinerarios por esta cara</h3>`;
  html += f.itin?.length
    ? `<ul class="tr-rutas">${f.itin.map(it => `<li><button type="button" data-ruta="${st.tr.itinerarios.indexOf(it)}">
        <b>${esc(sinPunto(it.nombre) || 'itinerario sin nombre')}</b>
        <small>${etqFuente(it)} ${[it.dificultad && `esquí ${esc(it.dificultad)}`, it.desnivel && `${miles(it.desnivel)} m`].filter(Boolean).join(', ')}</small></button></li>`).join('')}</ul>
       <p class="tr-nota">Trazados de terceros, sin revisar por COTA. Toca uno para ver su perfil y su sol.</p>`
    : `<p class="tr-vacio">Ni OpenStreetMap ni camptocamp tienen un itinerario trazado por esta cara. COTA no traza rutas propias.</p>`;

  // Reseñas de camptocamp que acaban en esta cima, con o sin trazado GPS.
  if (c.resenas?.length) {
    html += `<h3>Reseñas de la cima <span class="tr-etq tr-etq--osm">camptocamp (CC BY-SA)</span></h3>
      <ul class="tr-resenas">${c.resenas.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.titulo || 'Sin título')} ↗</a>
        <small>${[r.dificultad && `esquí ${esc(r.dificultad)}`, r.desnivel && `${miles(r.desnivel)} m`, !r.trazado && 'sin trazado GPS'].filter(Boolean).join(', ')}</small></li>`).join('')}</ul>
      <p class="tr-nota">Reseñas de terceros, sin revisar por COTA.</p>`;
  }

  html += salidasCimaHtml(c);
  html += refugiosCercaHtml(c);
  html += diasHtml();
  html += solHtml(f.muestras, 'Sol en la cara', 'Cinco puntos de la cara, de la cima a la base.');
  html += tiempoHtml(f.z_alta, f.z_baja, c.tiempo_de, f.orientacion);
  ponPanel(html);
  $('panel').querySelector('.tr-caras').onclick = e => {
    const b = e.target.closest('button'); if (b) eligeCima(c.nombre, b.dataset.cara);
  };
}

/** Perfil de la ruta: altitud frente a distancia, coloreado por pendiente. */
function perfilSvg(it) {
  const p = it.perfil, W = 320, H = 100;
  const dmax = p.at(-1)[0] || 1, z0 = it.z_baja, z1 = it.z_alta || z0 + 1;
  const x = d => (d / dmax * W).toFixed(1), y = z => (H - 18 - (z - z0) / (z1 - z0) * (H - 32)).toFixed(1);
  const color = g => (g >= 40 ? PEND[2] : g >= 35 ? PEND[1] : g >= 30 ? PEND[0] : '#587083');
  let segs = '';
  for (let i = 1; i < p.length; i++) {
    segs += `<line x1="${x(p[i - 1][0])}" y1="${y(p[i - 1][1])}" x2="${x(p[i][0])}" y2="${y(p[i][1])}" stroke="${color(p[i][2])}"/>`;
  }
  return `<svg class="tr-perfil" viewBox="0 0 ${W} ${H}" role="img" aria-label="Perfil de la ruta">
    <g stroke-width="2.4" stroke-linecap="round">${segs}</g>
    <text x="0" y="10">${miles(z1)} m</text><text x="0" y="${H}">${miles(z0)} m</text>
    <text x="${W}" y="${H}" text-anchor="end">${String(Math.round(dmax / 100) / 10).replace('.', ',')} km</text></svg>`;
}

function pintaRuta() {
  const it = st.ruta;
  ponFicha(it.titulo || sinPunto(it.nombre) || 'Itinerario sin nombre');
  const conPerfil = Array.isArray(it.perfil);
  const ref = conPerfil ? puntoCercano(st.prev, it.sol.at(-1).lat, it.sol.at(-1).lon) : null;
  let html = `<button type="button" class="tr-volver" data-volver>← ${st.cara ? `${esc(st.cima.nombre)}, cara ${esc(st.cara.cara)}` : 'Volver'}</button>
    <p class="mu-eyebrow">Itinerario ${it.fuente === 'camptocamp' ? 'de camptocamp' : 'de OpenStreetMap'}</p>
    <h2>${esc(it.titulo || sinPunto(it.nombre) || 'Sin nombre')}</h2>
    ${it.cima ? `<p class="tr-sub2">${esc(it.cima)}</p>` : ''}
    ${boletinHtml(it)}
    <p>${etqFuente(it)} Trazado de terceros, sin revisar por COTA. ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">Ver la reseña completa ↗</a>` : ''}</p>`;
  if (conPerfil) {
    html += `<div class="tr-cifras">
        <div class="tr-cifra"><small>Cotas</small><b>${miles(it.z_baja)}–${miles(it.z_alta)}</b></div>
        <div class="tr-cifra"><small>Longitud</small><b>${String(Math.round(it.largo_m / 100) / 10).replace('.', ',')} km</b></div>
        <div class="tr-cifra"><small>Esquí</small><b>${esc(it.dificultad || '—')}</b></div>
      </div>
      <p class="tr-barra-txt">${it.orientaciones?.length ? `Orientaciones (según la reseña): ${it.orientaciones.map(o => o.replace('W', 'O')).join(', ')}. ` : ''}${it.desnivel ? `Desnivel de subida (reseña): ${miles(it.desnivel)} m.` : ''}</p>
      <h3>Perfil y pendiente <span class="tr-etq tr-etq--med">MDT05, medido</span></h3>
      ${perfilSvg(it)}
      <p class="tr-barra-txt">El ${it.pct_30} % del trazado pasa por ladera de 30° o más, y el ${it.pct_35} % por 35° o más (pendiente del terreno en el trazado, no de la huella).</p>`;
    html += diasHtml();
    html += solHtml(it.sol, 'Sol a lo largo de la ruta', 'Ocho puntos del trazado, de abajo arriba.');
    html += tiempoHtml(it.z_alta, it.z_baja, ref, null);
  } else {
    html += `<p class="tr-vacio">Este trazado se sale del relieve descargado para el piloto: sin perfil ni sol.</p>`;
  }
  ponPanel(html);
  $('panel').querySelector('[data-volver]').onclick = () => eligeRuta(null);
}

function ponPanel(html) {
  $('panel').innerHTML = html;
  $('panel').querySelector('.tr-dias')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (b) { st.dia = b.dataset.dia; pintaPanel(); }
  });
  $('panel').querySelector('.tr-rutas')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-ruta]'); if (b) eligeRuta(st.tr.itinerarios[b.dataset.ruta]);
  });
  // Listas de refugios, cimas y salidas (pueden ser varias en un panel).
  $('panel').addEventListener('click', alPulsarPanel);
}

/** Al cambiar de ficha se empieza a leer por arriba. En el teléfono, sólo si
 *  ya se estaba leyendo más abajo: elegir en el mapa no mueve la página. */
function alPrincipioDelPanel() {
  const panel = $('panel');
  if (!st.movil.estrecha.matches) panel.parentElement.scrollTop = 0;
  else if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' });
}

function alPulsarPanel(e) {
  const b = e.target.closest('button[data-refugio], button[data-cima], button[data-zona]');
  if (!b || !$('panel').contains(b)) return;
  if (b.dataset.refugio) eligeRefugio(b.dataset.refugio);
  else if (b.dataset.cima) eligeCima(b.dataset.cima);
  else if (b.dataset.zona) eligeZona(b.dataset.zona);
  alPrincipioDelPanel();
}

/* -------------------------------------------------------------- refugios */

const TIPO_REF = { guardado: 'Refugio guardado', libre: 'Refugio libre (sin guarda)', cabana: 'Cabaña o abrigo' };
const distM = (a, b) => {
  const R = 6371000, f = Math.PI / 180;
  const dLa = (b.lat - a.lat) * f, dLo = (b.lon - a.lon) * f;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * f) * Math.cos(b.lat * f) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const km = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${String((m / 1000).toFixed(1)).replace('.', ',')} km`);

/** Los refugios a menos de 3 km de la cima, del más cercano al más lejano. */
function refugiosCercaHtml(c) {
  const cerca = st.refugios.map(r => ({ r, d: distM(c, r) })).filter(x => x.d <= 3000).sort((a, b) => a.d - b.d);
  if (!cerca.length) return '';
  return `<h3>Refugios cerca <span class="tr-etq tr-etq--osm">OSM (ODbL)</span></h3>
    <ul class="tr-refs">${cerca.map(({ r, d }) => `<li><button type="button" data-refugio="${esc(r.id)}">
      <i class="tr-ref tr-ref--${r.tipo}" aria-hidden="true"></i><span>${esc(r.nombre || 'Refugio sin nombre')}</span>
      <small>${esc(TIPO_REF[r.tipo])}${r.ele ? `, ${miles(r.ele)} m` : ''}, a ${km(d)} en línea recta</small></button></li>`).join('')}</ul>`;
}

function marcaRefugio(id) {
  st.refugio = id ? st.refugios.find(r => r.id === id) || null : null;
  for (const g of document.querySelectorAll('#capaSVG .refugio')) g.classList.toggle('is-sel', g.dataset.refugio === id);
  st.v3d?.marcaRefugio(id);
}

function eligeRefugio(id) {
  marcaRefugio(id);
  const r = st.refugio;
  if (!r) return pintaPanel();
  ponCampo(r.nombre);
  if (st.v3d && document.body.dataset.vista === '3d') st.v3d.vuelaA(r.lat, r.lon);
  else encuadra([[r.lat, r.lon]], 200);
  pintaPanel();
  alPrincipioDelPanel();
}

/** Ficha del refugio: lo que dice OSM, tal cual, y lo que COTA no sabe. */
function pintaRefugio() {
  const r = st.refugio;
  ponFicha(r.nombre || 'Refugio sin nombre');
  const cerrado = /^closed$|^off$/i.test(r.horario || '');
  const cimas = st.tr.cimas.map(c => ({ c, d: distM(c, r) })).filter(x => x.d <= 4000).sort((a, b) => a.d - b.d).slice(0, 6);
  const web = r.web && /^https?:\/\//.test(r.web) ? r.web : r.web ? `https://${r.web}` : null;
  const fecha = st.refugiosDatos?.consultado_en?.slice(0, 10).split('-').reverse().join('/') || '';
  let html = `<button type="button" class="tr-volver" data-volver>← ${st.zona ? esc(st.zona.nombre) : st.cima ? `${esc(st.cima.nombre)}, cara ${esc(st.cara?.cara || '')}` : 'Volver'}</button>
    <p class="mu-eyebrow">${esc(TIPO_REF[r.tipo])} (OpenStreetMap)</p>
    <h2>${esc(r.nombre || 'Refugio sin nombre')}</h2>
    <div class="tr-cifras">
      <div class="tr-cifra"><small>Altitud</small><b>${r.ele ? `${miles(r.ele)} m` : '—'}</b></div>
      <div class="tr-cifra"><small>Plazas (OSM)</small><b>${r.plazas ?? '—'}</b></div>
      <div class="tr-cifra"><small>Tipo</small><b>${r.tipo === 'guardado' ? 'Guardado' : r.tipo === 'libre' ? 'Libre' : 'Cabaña'}</b></div>
    </div>
    ${cerrado ? '<p class="tr-indicio"><b>Cerrado según OpenStreetMap.</b> Puede estar desactualizado: confírmalo antes.</p>' : ''}
    <dl class="tr-ref-datos">
      ${r.gestor ? `<div><dt>Gestiona</dt><dd>${esc(r.gestor)}</dd></div>` : ''}
      ${web ? `<div><dt>Web</dt><dd><a href="${esc(web)}" target="_blank" rel="noopener">${esc(web.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))} ↗</a></dd></div>` : ''}
      ${r.telefono ? `<div><dt>Teléfono</dt><dd><a href="tel:${esc(r.telefono.replace(/\s+/g, ''))}">${esc(r.telefono)}</a></dd></div>` : ''}
      ${r.reserva ? `<div><dt>Reserva</dt><dd>${esc({ yes: 'Sí', no: 'No', recommended: 'Recomendada', required: 'Obligatoria', only: 'Sólo con reserva' }[r.reserva] || r.reserva)}</dd></div>` : ''}
      ${r.horario && !cerrado ? `<div><dt>Horario (OSM)</dt><dd>${esc(r.horario === '24/7' ? 'Siempre abierto' : r.horario)}</dd></div>` : ''}
    </dl>
    <p class="tr-nota">Datos de OpenStreetMap consultados el ${esc(fecha)}. COTA no sabe si hoy está abierto, si hay guarda ni si quedan plazas: confírmalo con el refugio${r.tipo === 'guardado' ? ' o con quien lo gestiona' : ''} antes de salir. <a href="${esc(r.osm)}" target="_blank" rel="noopener">Ver en OpenStreetMap ↗</a></p>
    ${cimas.length ? `<h3>Cimas del piloto cerca</h3>
      <ul class="tr-refs">${cimas.map(({ c, d }) => `<li><button type="button" data-cima="${esc(c.nombre)}">
        <i class="tr-ref tr-ref--cima" aria-hidden="true"></i><span>${esc(nombreCompleto(c))}</span>
        <small>${miles(c.z)} m, a ${km(d)} en línea recta</small></button></li>`).join('')}</ul>` : ''}`;
  ponPanel(html);
  $('panel').querySelector('[data-volver]').onclick = () => { marcaRefugio(null); pintaPanel(); };
}

/* ---------------------------------------------------------------- zonas */

const nIt = n => `${n} ${n === 1 ? 'itinerario reseñado' : 'itinerarios reseñados'}`;
const enlacePlanifica = s => conEstacion(`planifica.html?ruta=${encodeURIComponent(`${s.id}|`)}`, Z);

/** Una zona: un lugar de salida o un pueblo, con las salidas cercanas y las
 *  cimas a las que llevan sus itinerarios (mundo/travesia_busca.js). */
function eligeZona(clave) {
  const z = zonaDe(clave, { salidas: st.salidas, pueblos: st.tr.pueblos, cimas: st.tr.cimas });
  if (!z) return;
  if (st.ruta) { st.ruta = null; eligeRuta(null); }
  marcaRefugio(null);
  st.zona = z;
  st.desdeZona = null;
  ponCampo(z.nombre);
  marcaZona(z);
  if (st.v3d && document.body.dataset.vista === '3d') st.v3d.encuadra(puntosZona(z));
  else encuadra(puntosZona(z), 90);
  pintaPanel();
}

const cimasZona = z => (z.cimas.length ? z.cimas : z.enRecta.map(x => x.c.nombre));

/** Encuadre de una zona: el lugar, sus salidas y sus cimas. */
function puntosZona(z) {
  const nombres = cimasZona(z);
  return [[z.lat, z.lon], ...z.salidas.map(x => [x.s.lat, x.s.lon]),
          ...st.tr.cimas.filter(c => nombres.includes(c.nombre)).map(c => [c.lat, c.lon])];
}

/** Marca en el mapa las cimas de la zona y dibuja sus salidas («P»). */
function marcaZona(z) {
  const nombres = new Set(z ? cimasZona(z) : []);
  for (const g of document.querySelectorAll('#capaSVG .cima')) g.classList.toggle('is-zona', nombres.has(g.dataset.cima));
  const capa = $('capaSVG').querySelector('.salidas');
  capa.innerHTML = (z?.salidas || []).map(({ s }) => {
    const [x, y] = aMapa(s.lat, s.lon);
    return `<g class="salida" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g class="esc"><rect x="-7" y="-7" width="14" height="14" rx="2.5"/><text class="p" y="4.2">P</text><text x="11" y="4">${esc(s.nombre)}</text></g></g>`;
  }).join('');
  aplicaVista();
  st.v3d?.marcaZona([...nombres], (z?.salidas || []).map(x => x.s));
}

function listaCimasHtml(lista) {
  return `<ul class="tr-refs">${lista.map(({ c, pie }) => `<li><button type="button" data-cima="${esc(c.nombre)}">
    <i class="tr-ref tr-ref--cima" aria-hidden="true"></i><span>${esc(nombreCompleto(c))}</span>
    <small>${miles(c.z)} m, ${pie}</small></button></li>`).join('')}</ul>`;
}

/** Ficha de la zona: desde qué salidas se empieza y a qué cimas llevan. */
function pintaZona() {
  const z = st.zona;
  const cima = n => st.tr.cimas.find(c => c.nombre === n);
  const esSalida = z.tipo === 'salida';
  ponFicha(z.nombre);
  const propia = esSalida ? z.salidas.find(x => x.d === 0)?.s : null;
  let html = `<p class="mu-eyebrow">${esSalida ? 'Salida de itinerarios (camptocamp)' : 'Pueblo (OpenStreetMap)'}</p>
    <h2>${esc(z.nombre)}</h2>
    <div class="tr-cifras">
      <div class="tr-cifra"><small>Altitud</small><b>${z.z ? `${miles(z.z)} m` : '—'}</b></div>
      <div class="tr-cifra"><small>Cimas</small><b>${z.cimas.length}</b></div>
      <div class="tr-cifra"><small>Salidas</small><b>${z.salidas.length}</b></div>
    </div>
    ${propia ? `<a class="tr-planifica" href="${enlacePlanifica(propia)}">Planificar una travesía desde aquí</a>` : ''}`;

  if (!z.salidas.length) {
    html += `<p class="tr-vacio">No hay salidas de itinerarios reseñados a menos de ${String(z.tipo === 'pueblo' ? 4 : 2.6).replace('.', ',')} km.</p>`;
  }
  for (const { s, d } of z.salidas) {
    const cimas = s.cimas.map(x => ({ c: cima(x.nombre), pie: nIt(x.itinerarios) })).filter(x => x.c);
    html += `<h3>${d === 0 ? 'Cimas desde aquí' : `Desde ${esc(s.nombre)}`} <span class="tr-etq tr-etq--osm">camptocamp (CC BY-SA)</span></h3>
      ${d === 0 ? '' : `<p class="tr-barra-txt">Salida a ${miles(s.z)} m, a ${km(d)} en línea recta. <a href="${enlacePlanifica(s)}">Planificar desde aquí</a></p>`}
      ${cimas.length ? listaCimasHtml(cimas)
        : `<p class="tr-vacio">${s.itinerarios ? `${nIt(s.itinerarios)}, pero ninguno acaba en una cima de este mapa.` : 'Sin itinerarios reseñados que salgan de aquí.'}</p>`}`;
  }
  if (z.enRecta.length) {
    html += `<h3>Cimas cerca, en línea recta</h3>
      <p class="tr-barra-txt">Ningún itinerario reseñado lleva de aquí a una cima del mapa. Estas son las más cercanas, sin camino conocido.</p>
      ${listaCimasHtml(z.enRecta.map(({ c, d }) => ({ c, pie: `a ${km(d)}` })))}`;
  }
  html += `<p class="tr-nota">Salidas e itinerarios de camptocamp, sin revisar por COTA. Que un itinerario salga de aquí no dice si hoy se puede subir: manda el boletín de aludes. COTA no sabe si la carretera está abierta ni si se puede aparcar.</p>`;
  ponPanel(html);
}

/** Desde qué salidas llega a esta cima algún itinerario reseñado. */
function salidasCimaHtml(c) {
  const lista = salidasDeCima(c.nombre, st.salidas);
  if (!lista.length) return '';
  return `<h3>Dónde se empieza <span class="tr-etq tr-etq--osm">camptocamp (CC BY-SA)</span></h3>
    <ul class="tr-refs">${lista.map(({ s, itinerarios }) => `<li><button type="button" data-zona="salida:${esc(s.id)}">
      <i class="tr-ref tr-ref--salida" aria-hidden="true">P</i><span>${esc(s.nombre)}</span>
      <small>${miles(s.z)} m, ${nIt(itinerarios)}</small></button></li>`).join('')}</ul>`;
}

function eligeRuta(it) {
  st.ruta = it;
  if (st.v3d) {
    if (it) st.v3d.muestraRuta(st.tr.itinerarios.indexOf(it), it);
    else { st.v3d.muestraRuta(null); if (st.cara) st.v3d.muestraCara(st.cara); }
  }
  for (const p of document.querySelectorAll('#capaSVG .itin')) {
    p.classList.toggle('is-sel', it != null && p.dataset.ruta === String(st.tr.itinerarios.indexOf(it)));
  }
  aplicaVista();
  pintaPanel();
  if (it) alPrincipioDelPanel();
}

function pintaPie() {
  const m = st.tr.metodo;
  $('pie').innerHTML = `<p><b>Piloto.</b> Cimas elegidas por COTA entre las de OpenStreetMap; caras calculadas sobre el relieve.</p>
    <p>Montaña: ${esc(m.montana)}. Caras: ${esc(m.caras)}. Sol: ${esc(m.sol)}. Pendientes: ${esc(m.pendientes)} (colores habituales de los mapas de aludes; no están en el libro de marca).</p>
    <p>${st.tr.fuentes.map(f => esc(sinPunto(f).replace(' — ', ', '))).join('. ')}. Tiempo: motor COTA (GFS, IFS e ICON-EU)${st.prev ? `, actualizado el ${esc(new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(st.prev.generado_en)))}` : ''}.</p>
    <p><a href="/privacidad.html">Política de privacidad</a>.</p>`;
}

inicia();
