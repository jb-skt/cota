/* COTA · Planifica tu travesía.
 *
 * Quien sale elige desde dónde (un aparcamiento, el final de unos trazados
 * o un refugio donde ha dormido) y encadena paradas por tramos reseñados.
 * Para cada parada y cada tramo, el tiempo previsto a la hora a la que pasa
 * (travesia_ruta.js). Si duerme en un refugio, el día siguiente sale de ahí.
 *
 * Datos: travesia_grafo.json (construccion/travesia_grafo.py) y prevision.json
 * de la zona de travesía de la estación (travesia_zona.js). El boletín de
 * aludes, en directo del ICGC en Arán; en el Pirineo aragonés, el de AEMET y
 * el Gobierno de Aragón que leyó la última actualización (aludes.js).
 * Plan y criterios: docs/TRAVESIA_RUTAS.md.
 */

import { calculaRuta, siguientes, queDia, recorrido, puntoEn, banda, caminosDeVuelta, gpx, RITMOS } from './travesia_ruta.js';
import { pideBoletin } from './travesia_tiempo.js';
import { MapaRuta, COLOR_BANDA } from './planifica_mapa.js';
import { MapaMovil } from './mapa_movil.js';
import { hayWebGL } from './travesia3d.js';
import { IC, nombreDia } from './prevision.js';
import { refPunto } from './datos.js';
import { zonaTravesia, aplicaZona, conEstacion } from './travesia_zona.js';
import { GRADOS, pideBoletinAragon, boletinAragonHtml, juntaAludes, pieAragon, alCaducar } from './aludes.js';

const Z = zonaTravesia();

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const dec = (v, nd = 1) => v.toFixed(nd).replace('.', ',');
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;
const duracion = min => (min < 60 ? `${Math.round(min)} min`
  : `${Math.floor(min / 60)} h${Math.round(min % 60) ? ` ${Math.round(min % 60)} min` : ''}`);
const grados = t => (t == null ? '—' : `${Math.round(t)} °C`.replace('-', '−'));
const mayus = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
const MAX_DIAS = 3;
// El icono «despejado» del libro de marca (§05), como los de IC.
const SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M2 12h2m16 0h2M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/></svg>';
// La última ruta, por zona: la de Arán no vale en el Valle de Tena.
const GUARDADO = Z.estacion === 'baqueira-beret' ? 'cota.planifica' : `cota.planifica.${Z.estacion}`;
const GUARDADO_FONDO = 'cota.planifica.fondo';   // «satelite» (por defecto) o «mapa»

const TIPO = { salida: 'Salida', refugio: 'Refugio', cima: 'Cima', collado: 'Collado', lago: 'Lago', extremo: 'Final de un trazado' };
const TIPO_REF = { guardado: 'Refugio guardado', libre: 'Refugio libre (sin guarda)', cabana: 'Cabaña o abrigo' };
const ORDEN_TIPO = { refugio: 0, cima: 1, collado: 2, lago: 3, salida: 4, extremo: 5 };

const st = {
  g: null, prev: null, bpa: null, nudos: new Map(), tramos: new Map(),
  fechas: [], dia: null, hora: '08:00', ritmo: 'normal',
  dias: [],             // [{ salida, pasos: [{ tramo, sentido }] }], uno por día
  vistaDia: 0, destino: null, todas: false,
  vista: { s: 1, x: 0, y: 0 },   // mapa 2D (sin WebGL)
  ml: null,                      // mapa MapLibre (planifica_mapa.js)
  vuelta: false,                 // «Ya no subo más»: se enseñan los caminos de vuelta
  opcionesVuelta: [],
  kpi: {},                       // las cifras del resumen pintadas, para animar el cambio
};
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* --------------------------------------------------------------- arranque */

async function inicia() {
  aplicaZona(Z);
  const [g, prev] = await Promise.all([
    fetch(`${Z.datos}travesia_grafo.json`).then(r => r.json()),
    fetch(Z.prevision).then(r => r.json()).catch(() => null),
  ]);
  g.mapa.dir = Z.datos;           // de donde el mapa pide pendientes y teselas
  st.g = g; st.prev = prev;
  st.nudos = new Map(g.nudos.map(n => [n.id, n]));
  st.tramos = new Map(g.tramos.map(t => [t.id, t]));
  // Los días con previsión hora a hora desde hoy (con una previsión vieja,
  // los que tenga: la página no se queda vacía).
  const fechas = prev ? [...new Set(prev.horas.map(h => h.slice(0, 10)))] : [];
  st.fechas = fechas.filter(f => f >= hoy()).length ? fechas.filter(f => f >= hoy()) : fechas;
  st.dia = st.fechas[0] || null;
  restaura();
  montaMapa();
  enlaza();
  enlazaBarra();
  pinta({ encuadra: true });
  if (Z.bol.directo) pideBoletin().then(b => { st.bpa = b; pintaAludes(); });
  if (Z.bol.aragon) {
    pideBoletinAragon().then(b => {
      st.bpa = b;
      $('pieBoletin').textContent = pieAragon(b);
      alCaducar(b, pintaAludes);
      pintaAludes();
    });
  }
}

/** Estado desde la URL (para compartir una ruta) o, si no trae nada, desde
 *  la última ruta de este navegador. */
function restaura() {
  const q = new URLSearchParams(location.search);
  let s = Object.fromEntries(q);
  if (!q.has('ruta') && !q.has('destino')) {
    try { s = { ...JSON.parse(localStorage.getItem(GUARDADO) || '{}'), ...s }; } catch { /* sin almacenamiento */ }
  }
  if (s.dia && st.fechas.includes(s.dia)) st.dia = s.dia;
  if (/^\d\d:\d\d$/.test(s.hora || '')) st.hora = s.hora;
  if (RITMOS[s.ritmo]) st.ritmo = s.ritmo;
  st.destino = s.destino || null;
  st.dias = [];
  for (const parte of (s.ruta || '').split(';').filter(Boolean)) {
    const [salida, pasos = ''] = parte.split('|');
    if (!st.nudos.has(salida)) break;
    const dia = { salida, pasos: [] };
    let actual = salida;
    for (const p of pasos.split(',').filter(Boolean)) {
      const [id, sentido] = p.split('~');
      const t = st.tramos.get(id);
      const s1 = Number(sentido) < 0 ? -1 : 1;
      if (!t || (s1 > 0 ? t.desde : t.hasta) !== actual) break;
      dia.pasos.push({ tramo: id, sentido: s1 });
      actual = s1 > 0 ? t.hasta : t.desde;
    }
    st.dias.push(dia);
  }
  st.vistaDia = Math.max(0, st.dias.length - 1);
}

function guarda() {
  const ruta = st.dias.map(d => `${d.salida}|${d.pasos.map(p => `${p.tramo}~${p.sentido}`).join(',')}`).join(';');
  const q = new URLSearchParams(Z.q);      // fuera de Baqueira, ?estacion=…
  if (st.dia && st.dia !== st.fechas[0]) q.set('dia', st.dia);
  if (st.hora !== '08:00') q.set('hora', st.hora);
  if (st.ritmo !== 'normal') q.set('ritmo', st.ritmo);
  if (ruta) q.set('ruta', ruta);
  else if (st.destino) q.set('destino', st.destino);
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`);
  try { localStorage.setItem(GUARDADO, JSON.stringify({ hora: st.hora, ritmo: st.ritmo, ruta })); } catch { /* sin almacenamiento */ }
}

/* ------------------------------------------------------------------ días */

function fechaDe(k) {
  const [a, m, d] = st.dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + k)).toISOString().slice(0, 10);
}

const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
const nombreFecha = f => nombreDia(f, hoy()).corto;

/** La ruta de un día como la quiere travesia_ruta.js. */
const rutaDelDia = k => ({ ...st.dias[k], dia: fechaDe(k), hora: st.hora, ritmo: st.ritmo });
const calculo = new Map();
function calcula(ruta) {
  const clave = JSON.stringify(ruta);
  if (!calculo.has(clave)) calculo.set(clave, calculaRuta(st.g, st.prev || { horas: [], sectores: {} }, ruta));
  return calculo.get(clave);
}

/** El último nudo de un día. */
function ultimoDe(d) {
  if (!d.pasos.length) return d.salida;
  const p = d.pasos.at(-1), t = st.tramos.get(p.tramo);
  return p.sentido > 0 ? t.hasta : t.desde;
}

/* ------------------------------------------------------------ elecciones */

function pintaElige() {
  $('dias').innerHTML = st.fechas.slice(0, MAX_DIAS).map(f =>
    `<button type="button" data-dia="${f}" aria-pressed="${f === st.dia}">${esc(nombreFecha(f))}</button>`).join('')
    || '<span class="tr-vacio">Sin previsión cargada.</span>';
  $('ritmos').innerHTML = Object.entries(RITMOS).map(([k, v]) =>
    `<button type="button" data-ritmo="${k}" aria-pressed="${k === st.ritmo}">${{ tranquilo: 'Tranquilo', normal: 'Normal', rapido: 'Rápido' }[k]}, ${v} m/h</button>`).join('');
  $('hora').value = st.hora;
}

/** El GPX del día que se ve: nombre de archivo, título y contenido. */
function gpxDelDia() {
  const actual = recorridoActual();
  if (!actual) return null;
  const { r, rec } = actual;
  const ini = r.paradas[0].nudo.nombre || 'salida', fin = r.paradas.at(-1).nudo.nombre || 'final';
  const fecha = fechaDe(st.vistaDia);
  const nombre = `${ini} – ${fin}${st.dias.length > 1 ? `, día ${st.vistaDia + 1}` : ''}`;
  const archivo = `cota-${`${ini}-${fin}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${fecha}.gpx`;
  return { archivo, nombre, texto: gpx(rec, r, { nombre, fecha: `${nombreFecha(fecha)} (${fecha}), salida a las ${st.hora}` }) };
}

async function exportaGpx(compartir) {
  const g = gpxDelDia();
  if (!g) return;
  const archivo = new File([g.texto], g.archivo, { type: 'application/gpx+xml' });
  if (compartir && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: g.nombre }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(archivo), download: g.archivo });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function enlaza() {
  $('recorrido').addEventListener('click', e => {
    const b = e.target.closest('button[data-accion="gpx"], button[data-accion="compartir"]');
    if (b) exportaGpx(b.dataset.accion === 'compartir');
  });
  $('dias').addEventListener('click', e => {
    const b = e.target.closest('button[data-dia]'); if (b) { st.dia = b.dataset.dia; pinta(); }
  });
  $('ritmos').addEventListener('click', e => {
    const b = e.target.closest('button[data-ritmo]'); if (b) { st.ritmo = b.dataset.ritmo; pinta(); }
  });
  $('hora').addEventListener('change', e => { if (/^\d\d:\d\d$/.test(e.target.value)) { st.hora = e.target.value; pinta(); } });
  $('ruta').addEventListener('click', alPulsarRuta);
  // Pasar por una salida o un destino de la lista lo resalta en el mapa.
  $('ruta').addEventListener('pointerover', e => {
    const b = e.target.closest('[data-salida], [data-paso]');
    if (!b) return st.ml?.resalta(null);
    if (b.dataset.salida) return st.ml?.resalta(b.dataset.salida);
    const [id, sentido] = b.dataset.paso.split('~'), t = st.tramos.get(id);
    st.ml?.resalta(Number(sentido) > 0 ? t.hasta : t.desde);
  });
  $('ruta').addEventListener('pointerleave', () => st.ml?.resalta(null));
  $('queDia').addEventListener('click', e => {
    const b = e.target.closest('button[data-dia]'); if (b) { st.dia = b.dataset.dia; pinta(); }
  });
}

function alPulsarRuta(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = st.dias[st.vistaDia];
  if (b.dataset.salida) eligeSalida(b.dataset.salida);
  else if (b.dataset.paso) anadePaso(b.dataset.paso); else if (b.dataset.accion === 'quita') {
    if (d.pasos.length) d.pasos.pop();
    else { st.dias.splice(st.vistaDia); st.vistaDia = Math.max(0, st.vistaDia - 1); }
    pinta({ encuadra: true });
  } else if (b.dataset.accion === 'otra') { st.dias = []; st.vistaDia = 0; pinta({ encuadra: true }); }
  else if (b.dataset.accion === 'duermo') {
    st.dias.splice(st.vistaDia + 1);
    st.dias.push({ salida: ultimoDe(d), pasos: [] });
    st.vistaDia = st.dias.length - 1;
    pinta({ encuadra: true });
  } else if (b.dataset.verDia != null) { st.vistaDia = Number(b.dataset.verDia); pinta({ encuadra: true }); }
  else if (b.dataset.accion === 'vuelta') { st.vuelta = !st.vuelta; pinta(); if (st.vuelta) $('vuelta')?.scrollIntoView({ behavior: quieto() ? 'auto' : 'smooth', block: 'nearest' }); }
  else if (b.dataset.vuelta != null) {
    const c = st.opcionesVuelta[Number(b.dataset.vuelta)];
    if (c) { d.pasos.push(...c.pasos); st.vuelta = false; pinta({ encuadra: true, anima: true }); }
  }
  else if (b.dataset.accion === 'todas') { st.todas = !st.todas; pinta(); }
  else if (b.dataset.accion === 'sinDestino') { st.destino = null; pinta(); }
}

/** Añade un tramo a la ruta del día que se ve: el mapa lo dibuja y la
 *  parada nueva entra en la lista. */
function anadePaso(clave) {
  const [tramo, sentido] = clave.split('~');
  st.dias[st.vistaDia].pasos.push({ tramo, sentido: Number(sentido) });
  st.vuelta = false;
  pinta({ encuadra: true, anima: true });
}

function eligeSalida(id) {
  st.dias = [{ salida: id, pasos: [] }];
  st.vistaDia = 0;
  st.destino = null;
  pinta({ encuadra: true });
}

/* --------------------------------------------------------------- tiempo */

/** El tiempo de un punto, en cuatro datos con su icono. */
function tiempoHtml(t) {
  if (!t?.c) return `<p class="pl-sindatos">Sin previsión hora a hora para esa hora.</p>`;
  const c = t.c;
  const viento = c.viento == null ? 'Viento: sin datos'
    : `${c.viento_cat.texto}, ${Math.round(c.viento)} km/h${c.rachas ? ` con rachas de ${Math.round(c.rachas)}` : ''}`;
  const vis = c.enNube ? 'Dentro de la nube'
    : c.visibilidadCat.id === 'desconocida' ? 'Visibilidad: sin datos' : `Visibilidad ${c.visibilidadCat.texto.toLowerCase()}`;
  const cielo = c.tipoPrecip === 'ninguna' ? c.cielo.texto
    : `${{ nieve: 'Nieva', lluvia: 'Llueve', aguanieve: 'Aguanieve' }[c.tipoPrecip]}, ${dec(c.precipitacion)} mm/h`;
  return `<ul class="pl-tiempo">
    <li>${IC.termo}${grados(c.temperatura)}</li>
    <li>${IC.viento}${esc(viento)}</li>
    <li>${IC.ojo}${esc(vis)}</li>
    <li>${c.tipoPrecip === 'nieve' ? IC.nieve : c.tipoPrecip === 'ninguna' ? SOL : IC.gota}${esc(cielo)}${t.noche ? '. De noche' : ''}</li>
  </ul>`;
}

const pegaHtml = p => `<span class="pl-pega pl-pega--${p.nivel >= 2 ? 'fuerte' : 'leve'}">${esc(mayus(p.motivo))}${
  p.motivo === 'indicio de placas' ? ` (nieve con viento de ${p.viento} km/h antes de pasar)` : `, ${hhmm(p.desde)}${p.hasta - p.desde >= 30 ? `–${hhmm(p.hasta)}` : ''}`}</span>`;

/** Una pega resumida para una opción o un día: la peor, o que no hay. */
function peorHtml(p, sinTexto = 'Nada que señalar a tu hora') {
  return p ? `<span class="pl-pega pl-pega--${p.nivel >= 2 ? 'fuerte' : 'leve'}">${esc(mayus(p.motivo))}</span>`
           : `<span class="pl-pega pl-pega--no">${sinTexto}</span>`;
}

/* -------------------------------------------------------------- la ruta */

function salidasPosibles() {
  return st.g.nudos.filter(n => n.tramos > 0 && (n.tipo === 'salida' ||
    ((n.tipo === 'collado' || n.tipo === 'lago') && n.extremo_de >= 2)));
}

/** Nudos a los que se llega desde `desde` con hasta `max` tramos. */
function alcanzables(desde, max = 4) {
  const vistos = new Set([desde]);
  let frontera = [desde];
  for (let k = 0; k < max; k++) {
    const sig = [];
    for (const n of frontera) for (const s of siguientes(st.g, n)) if (!vistos.has(s.hasta)) { vistos.add(s.hasta); sig.push(s.hasta); }
    frontera = sig;
  }
  return vistos;
}

function pintaSalidas() {
  let lista = salidasPosibles();
  let filtro = '';
  if (st.destino) {
    const meta = st.g.nudos.filter(n => n.cima_travesia === st.destino || n.nombre === st.destino).map(n => n.id);
    const llegan = lista.filter(s => meta.some(m => alcanzables(s.id).has(m)));
    filtro = meta.length
      ? `<p class="pl-filtro">Salidas desde las que se llega a <b>${esc(st.destino)}</b> por tramos reseñados: ${llegan.length}.
         <button type="button" class="tr-volver" data-accion="sinDestino">Ver todas</button></p>`
      : `<p class="pl-filtro">Ningún tramo de ruta llega a <b>${esc(st.destino)}</b>. <button type="button" class="tr-volver" data-accion="sinDestino">Ver todas las salidas</button></p>`;
    if (meta.length) lista = llegan;
  }
  lista.sort((a, b) => b.tramos - a.tramos || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const visibles = st.todas || st.destino ? lista : lista.slice(0, 8);
  const tarjeta = n => {
    const r = calcula({ salida: n.id, pasos: [], dia: st.dia, hora: st.hora, ritmo: st.ritmo });
    const t = r.paradas[0].tiempo;
    const tipo = n.tipo === 'salida' ? 'Aparcamiento o acceso' : `${TIPO[n.tipo]} donde empiezan ${n.extremo_de} trazados`;
    return `<li><button type="button" class="pl-opcion" data-salida="${n.id}">
      <span class="pl-opcion__cab"><b>${esc(n.nombre || 'Sin nombre')}</b><span>${n.z != null ? `${miles(n.z)} m` : ''}</span></span>
      <span class="pl-opcion__det">${esc(tipo)}. ${n.tramos} ${n.tramos === 1 ? 'tramo de ruta' : 'tramos de ruta'} desde aquí.</span>
      <span class="pl-opcion__tiempo">A las ${esc(st.hora)}: ${t.c ? `${grados(t.c.temperatura)}, ${esc(t.c.viento_cat.texto.toLowerCase())}${t.c.enNube ? ', con niebla' : ''}` : 'sin previsión'}</span>
      <span class="pl-opcion__nota">Acceso en invierno: sin datos</span>
    </button></li>`;
  };
  const refugios = st.g.nudos.filter(n => n.tipo === 'refugio' && n.tramos > 0)
    .sort((a, b) => b.tramos - a.tramos || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  return `<h2 class="pl-paso">¿Desde dónde sales?</h2>
    ${filtro}
    <ul class="pl-opciones">${visibles.map(tarjeta).join('')}</ul>
    ${!st.destino && lista.length > 8 ? `<button type="button" class="tr-volver" data-accion="todas">${st.todas ? 'Ver menos' : `Ver las ${lista.length} salidas`}</button>` : ''}
    <h3 class="pl-sub">O desde un refugio donde has dormido</h3>
    <div class="pl-chips">${refugios.map(n => `<button type="button" data-salida="${n.id}">${esc(n.nombre)}, ${n.z != null ? `${miles(n.z)} m` : ''}</button>`).join('')}</div>`;
}

function refugioHtml(n) {
  const r = n.refugio;
  if (n.tipo !== 'refugio') return '';
  const datos = [r?.tipo_osm ? TIPO_REF[r.tipo_osm] : 'Refugio', r?.plazas ? `${r.plazas} plazas` : null].filter(Boolean).join(', ');
  const enlaces = [r?.web ? `<a href="${esc(r.web)}" target="_blank" rel="noopener">web del refugio</a>` : null,
                   r?.telefono ? `<a href="tel:${esc(r.telefono.replace(/\s/g, ''))}">${esc(r.telefono)}</a>` : null].filter(Boolean).join(', ');
  return `<p class="pl-refugio">${esc(datos)}${enlaces ? `. ${enlaces}` : ''}. COTA no sabe si está abierto ni si quedan plazas.</p>`;
}

function pintaDia(k) {
  const d = st.dias[k];
  const r = calcula(rutaDelDia(k));
  const ultimo = st.nudos.get(ultimoDe(d));
  const total = r.tramos.reduce((a, t) => ({ km: a.km + t.tramo.largo_m / 1000, sube: a.sube + t.sube, baja: a.baja + t.baja }), { km: 0, sube: 0, baja: 0 });

  const paradas = r.paradas.map((p, i) => {
    const n = p.nudo, t = r.tramos[i];
    const tramo = t ? `<div class="pl-tramo">
        <p>${dec(t.tramo.largo_m / 1000)} km, +${miles(t.sube)} m y −${miles(t.baja)} m, ${duracion(t.minutos)} (estimado).
          ${t.tramo.labande ? `Dificultad ${esc(t.tramo.labande)}.` : ''} ${t.tramo.pct_35}&nbsp;% del tramo pasa de 35°.</p>
        ${t.pegas.length ? `<p class="pl-pegas">${t.pegas.map(pegaHtml).join(' ')}</p>` : ''}
        <p class="pl-resena">Reseña: <a href="${esc(t.tramo.url)}" target="_blank" rel="noopener">${esc([t.tramo.cima_resena, t.tramo.titulo].filter(Boolean).join(', '))}</a> (camptocamp)</p>
      </div>` : '';
    const cima = n.cima_travesia ? ` <a class="pl-caras" href="${conEstacion(`travesia.html?cima=${encodeURIComponent(n.cima_travesia)}`, Z)}">Ver sus caras en Travesía</a>` : '';
    return `<li class="pl-parada">
      <span class="pl-hora">${hhmm(p.llegada)}</span>
      <span class="pl-num" aria-hidden="true">${i + 1}</span>
      <div class="pl-parada__cuerpo">
        <p class="pl-tipo">${esc(i === 0 ? (k === 0 ? 'Salida' : 'Salida del día') : TIPO[n.tipo])}${p.sale > p.llegada ? `. Sales a las ${hhmm(p.sale)}` : ''}</p>
        <h3>${esc(n.nombre || 'Final del trazado')} <span>${n.z != null ? `${miles(n.z)} m` : ''}</span></h3>
        ${tiempoHtml(p.tiempo)}
        ${refugioHtml(n)}${cima}
        ${tramo}
      </div>
    </li>`;
  }).join('');

  // Lo que sale de la última parada, con el tiempo a la hora de llegar.
  const opciones = siguientes(st.g, ultimo.id).map(s => {
    const prueba = calcula({ ...rutaDelDia(k), pasos: [...d.pasos, { tramo: s.tramo.id, sentido: s.sentido }] });
    return { s, n: st.nudos.get(s.hasta), llega: prueba.paradas.at(-1), peor: peorDeTramo(prueba.tramos.at(-1)) };
  }).sort((a, b) => ORDEN_TIPO[a.n.tipo] - ORDEN_TIPO[b.n.tipo] || String(a.n.nombre).localeCompare(String(b.n.nombre), 'es'));
  const sube = s => (s.sentido > 0 ? s.tramo.sube_m : s.tramo.baja_m), baja = s => (s.sentido > 0 ? s.tramo.baja_m : s.tramo.sube_m);
  // Un destino, una entrada; dentro, cada reseña que lleva hasta él.
  const porDestino = new Map();
  for (const o of opciones) (porDestino.get(o.n.id) || porDestino.set(o.n.id, []).get(o.n.id)).push(o);
  const variante = ({ s, llega, peor }) => `<button type="button" class="pl-opcion" data-paso="${s.tramo.id}~${s.sentido}">
      <span class="pl-opcion__det">${esc(s.tramo.titulo || 'Reseña sin título')}${s.tramo.labande ? ` (${esc(s.tramo.labande)})` : ''}: +${miles(sube(s))} m, −${miles(baja(s))} m, ${dec(s.tramo.largo_m / 1000)} km</span>
      <span class="pl-opcion__tiempo">Llegas a las ${hhmm(llega.llegada)}${llega.tiempo.c ? `: ${grados(llega.tiempo.c.temperatura)}, ${esc(llega.tiempo.c.viento_cat.texto.toLowerCase())}` : ''}. ${peorHtml(peor)}</span>
    </button>`;
  const opcionesHtml = opciones.length ? `<ul class="pl-opciones">${[...porDestino.values()].map(lista => {
    const n = lista[0].n;
    return `<li class="pl-destino"><p class="pl-opcion__cab"><b>${esc(n.nombre || 'Final del trazado')}</b><span>${esc(TIPO[n.tipo])}${n.z != null ? `, ${miles(n.z)} m` : ''}${lista.length > 1 ? `, ${lista.length} reseñas` : ''}</span></p>
      ${lista.map(variante).join('')}</li>`;
  }).join('')}</ul>`
    : '<p class="tr-vacio">Desde aquí no sale ningún otro tramo de ruta.</p>';

  const sinTrazado = st.g.sin_trazado.filter(x => x.desde === ultimo.id || x.pasa_por.includes(ultimo.id));
  const sinHtml = sinTrazado.length ? `<details class="pl-sintrazado"><summary>${sinTrazado.length} ${sinTrazado.length === 1 ? 'reseña' : 'reseñas'} sin trazado GPS desde aquí</summary>
    <ul>${sinTrazado.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc([x.cima_resena, x.titulo].filter(Boolean).join(', '))}</a>
      hasta ${esc(st.nudos.get(x.hasta)?.nombre || '—')}${x.desnivel ? ` (+${miles(x.desnivel)} m según la reseña)` : ''}</li>`).join('')}</ul>
    <p class="tr-nota">Sin GPS no se puede dibujar ni calcular su tiempo: se dejan aquí para leerlas.</p></details>` : '';

  const puedeDormir = ultimo.tipo === 'refugio' && d.pasos.length && k < MAX_DIAS - 1 && k === st.dias.length - 1;
  return `
    <div class="pl-resumen">
      ${d.pasos.length ? `<p class="pl-frase">${esc(r.frase)}</p>
      <p>${dec(total.km)} km, +${miles(total.sube)} m y −${miles(total.baja)} m. Llegada a las ${hhmm(r.paradas.at(-1).llegada)}.</p>` : '<p>Elige la primera parada.</p>'}
    </div>
    <ol class="pl-paradas">${paradas}</ol>
    <div class="pl-acciones">
      ${puedeDormir ? `<button type="button" class="pl-primario" data-accion="duermo">Duermo en ${esc(ultimo.nombre)} y sigo mañana</button>` : ''}
      ${d.pasos.length && ultimo.id !== st.dias[0].salida ? `<button type="button" class="pl-vuelta-btn" data-accion="vuelta" aria-expanded="${st.vuelta}">Ya no subo más: volver</button>` : ''}
      <button type="button" data-accion="quita">${d.pasos.length ? 'Quitar la última parada' : (k ? 'Quitar este día' : 'Cambiar la salida')}</button>
      <button type="button" data-accion="otra">Empezar de nuevo</button>
    </div>
    ${st.vuelta ? vueltaHtml(k, ultimo) : ''}
    <h3 class="pl-sub">Siguiente parada desde ${esc(ultimo.nombre || 'aquí')}</h3>
    ${opcionesHtml}
    ${sinHtml}`;
}

/** «Ya no subo más»: por dónde se vuelve desde la última parada, sólo por
 *  tramos reseñados. Primero al coche (la salida del día 1) y después, si las
 *  hay, otras dos salidas más cercanas en tiempo que no suban más de 200 m. */
function vueltaHtml(k, ultimo) {
  const d = st.dias[k];
  const coche = st.dias[0].salida;
  const ritmo = RITMOS[st.ritmo];
  const otras = salidasPosibles().map(n => n.id).filter(id => id !== coche);
  const opciones = [...caminosDeVuelta(st.g, ultimo.id, [coche], { ritmo, max: 1 }),
                    ...caminosDeVuelta(st.g, ultimo.id, otras, { ritmo, max: 2, subeMax: 200 })];
  st.opcionesVuelta = opciones;
  const lista = opciones.map((c, i) => {
    const prueba = calcula({ ...rutaDelDia(k), pasos: [...d.pasos, ...c.pasos] });
    const tramos = prueba.tramos.slice(d.pasos.length);
    let peor = null;
    for (const t of tramos) for (const p of t.pegas) if (!peor || p.nivel > peor.nivel) peor = p;
    const pct35 = Math.round(tramos.reduce((a, t) => a + t.tramo.pct_35 * t.tramo.largo_m, 0) / Math.max(1, tramos.reduce((a, t) => a + t.tramo.largo_m, 0)));
    const por = prueba.paradas.slice(d.pasos.length + 1, -1).map(p => p.nudo.nombre).filter(Boolean);
    const hasta = st.nudos.get(c.hasta);
    return `<li><button type="button" class="pl-opcion pl-opcion--vuelta" data-vuelta="${i}">
      <span class="pl-opcion__cab"><b>${c.hasta === coche ? 'Al coche' : 'A otra salida'}: ${esc(hasta.nombre || 'salida')}</b><span>${duracion(c.minutos)}</span></span>
      <span class="pl-opcion__det">−${miles(c.baja)} m${c.sube ? `, +${miles(c.sube)} m` : ''}, ${dec(c.km)} km${por.length ? `, por ${esc(por.join(', '))}` : ''}. ${pct35}&nbsp;% por encima de 35°.</span>
      <span class="pl-opcion__tiempo">Llegas a las ${hhmm(prueba.paradas.at(-1).llegada)}. ${peorHtml(peor)}</span>
      ${c.hasta !== coche ? '<span class="pl-opcion__nota">El coche se queda en la salida del primer día.</span>' : ''}
    </button></li>`;
  }).join('');
  return `<section class="pl-vuelta" id="vuelta" aria-label="Volver">
    <h3 class="pl-sub">Volver desde ${esc(ultimo.nombre || 'aquí')}</h3>
    ${opciones.length ? `<ul class="pl-opciones">${lista}</ul>` : '<p class="tr-vacio">Desde aquí ningún tramo reseñado lleva a una salida. Vuelve por donde has venido quitando paradas.</p>'}
    <p class="tr-nota">Son los encadenados de reseñas de camptocamp que menos tiempo estimado suman (con tu ritmo), no una recomendación de COTA: lee las reseñas y el boletín de aludes antes de bajar por ellos.</p>
  </section>`;
}

function peorDeTramo(t) {
  let peor = null;
  for (const p of t.pegas) if (!peor || p.nivel > peor.nivel) peor = p;
  return peor;
}

function pintaRuta() {
  if (!st.dias.length) { $('ruta').innerHTML = pintaSalidas(); return; }
  const pestanas = st.dias.length > 1 ? `<div class="pl-pestanas" role="group" aria-label="Día de la travesía">${st.dias.map((_, k) =>
    `<button type="button" data-ver-dia="${k}" aria-pressed="${k === st.vistaDia}">Día ${k + 1}, ${esc(nombreFecha(fechaDe(k)))}</button>`).join('')}</div>` : '';
  $('ruta').innerHTML = `${pestanas}<h2 class="pl-paso">${st.dias.length > 1 ? `Día ${st.vistaDia + 1}` : 'Tu ruta'}</h2>${pintaDia(st.vistaDia)}`;
}

/* ------------------------------------------------- lo que te vas a encontrar */

/** Celdas seguidas con el mismo texto, unidas: [{ desde, hasta, texto, clase }]. */
function franjas(trozos) {
  const fuera = [];
  for (const t of trozos) {
    const u = fuera.at(-1);
    if (u && u.texto === t.texto && Math.abs(u.hasta - t.desde) < 1) u.hasta = t.hasta;
    else fuera.push({ ...t });
  }
  return fuera;
}

function pintaTiempo() {
  const caja = $('tiempo');
  const d = st.dias[st.vistaDia];
  if (!d?.pasos.length) { caja.hidden = true; return; }
  const r = calcula(rutaDelDia(st.vistaDia));
  let base = 0;
  const filas = { sol: [], viento: [], vis: [], precip: [] }, marcas = [{ m: 0, n: 1 }];
  r.tramos.forEach((t, k) => {
    const corte = (lista, x) => lista.map((s, i) => ({
      desde: base + (i ? (lista[i - 1].m + s.m) / 2 : 0),
      hasta: base + (i < lista.length - 1 ? (s.m + lista[i + 1].m) / 2 : t.tramo.largo_m), ...x(s) }));
    filas.sol.push(...corte(t.sol, s => ({ texto: { sol: 'Sol', sombra: 'Sombra', noche: 'Noche' }[s.estado], clase: s.estado })));
    filas.viento.push(...corte(t.muestras, s => (s.c ? { texto: s.c.viento_cat.texto, clase: s.c.viento_cat.esquiable ? (s.c.viento_cat.id === 'fuerte' ? 'aviso' : 'bien') : 'mal' } : { texto: 'Sin datos', clase: 'sindatos' })));
    filas.vis.push(...corte(t.muestras, s => (!s.c ? { texto: 'Sin datos', clase: 'sindatos' }
      : s.c.enNube ? { texto: 'En la nube', clase: (s.c.visibilidad ?? 9e9) < 200 ? 'mal' : 'aviso' }
      : s.c.visibilidadCat.id === 'desconocida' ? { texto: 'Visibilidad: sin datos', clase: 'sindatos' }
      : { texto: `Visibilidad ${s.c.visibilidadCat.texto.toLowerCase()}`, clase: 'bien' })));
    filas.precip.push(...corte(t.muestras, s => (s.c ? (s.c.tipoPrecip === 'ninguna' ? { texto: 'Sin precipitación', clase: 'bien' } : { texto: mayus(s.c.tipoPrecip), clase: 'aviso' }) : { texto: 'Sin datos', clase: 'sindatos' })));
    base += t.tramo.largo_m;
    marcas.push({ m: base, n: k + 2 });
  });
  const D = base || 1;
  const fila = (etq, icono, lista) => `<div class="pl-fila-t"><span class="pl-fila-t__etq">${icono}${etq}</span>
    <div class="pl-celdas">${franjas(lista).map(c => `<span class="pl-celda pl-celda--${c.clase}" style="width:${((c.hasta - c.desde) / D * 100).toFixed(2)}%" title="${esc(c.texto)}">${esc(c.texto)}</span>`).join('')}</div></div>`;
  const ref = r.tramos[0].ref;
  caja.hidden = false;
  caja.innerHTML = `<h2>Lo que te vas a encontrar <span class="tr-etq tr-etq--est">ESTIMADO</span></h2>
    <p class="tr-nota">${esc(nombreFecha(fechaDe(st.vistaDia)))}, saliendo a las ${esc(st.hora)}. De izquierda a derecha, la ruta en el orden en que se hace, con cada parada y su hora.</p>
    <div class="pl-marcas" aria-hidden="true">
      ${marcas.map((mk, i) => `<span class="pl-perfil__num${i === 0 ? ' pl-perfil__num--ini' : i === marcas.length - 1 ? ' pl-perfil__num--fin' : ''}" style="left:${(mk.m / D * 100).toFixed(2)}%">${mk.n}<small>${hhmm(r.paradas[i].llegada)}</small></span>`).join('')}
    </div>
    ${fila('Sol en la ladera', SOL, filas.sol)}
    ${fila('Viento', IC.viento, filas.viento)}
    ${fila('¿Se ve?', IC.ojo, filas.vis)}
    ${fila('Precipitación', IC.gota, filas.precip)}
    <p class="tr-nota">Tiempo del punto COTA más cercano (${esc(refPunto(ref?.ref) || '—')}, a ${ref ? dec(ref.km) : '—'} km) llevado a la altitud de cada punto. Sol con el horizonte real de la ladera y cielo despejado: las nubes van en «¿Se ve?». Hora de paso: convención de ${RITMOS[st.ritmo]} m/h de subida.</p>`;
}

function pintaQueDia() {
  const caja = $('queDia');
  const d = st.dias[st.vistaDia];
  if (!d?.pasos.length || st.vistaDia > 0 || !st.prev) { caja.hidden = true; return; }
  const dias = queDia(st.g, st.prev, rutaDelDia(0), MAX_DIAS);
  caja.hidden = false;
  caja.innerHTML = `<h2>¿Qué día te conviene?</h2>
    <p class="tr-nota">Lo peor que te encontrarías en esta ruta, saliendo a las ${esc(st.hora)}, cada día con previsión hora a hora.</p>
    <div class="pl-dias">${dias.map(x => `<button type="button" data-dia="${x.dia}" aria-pressed="${x.dia === st.dia}">
      <b>${esc(nombreFecha(x.dia))}</b>${peorHtml(x.peor, 'Nada que señalar')}
      ${x.peor && x.peor.motivo !== 'sin datos' ? `<small>${hhmm(x.peor.desde)}${x.peor.hasta - x.peor.desde >= 30 ? `–${hhmm(x.peor.hasta)}` : ''}</small>` : ''}</button>`).join('')}</div>
    ${st.dias.length > 1 ? '<p class="tr-nota">Con noche en un refugio, los días siguientes se mueven con el primero.</p>' : ''}`;
}

function pintaAludes() {
  const caja = $('aludes');
  const d = st.dias[st.vistaDia];
  if (!d?.pasos.length) { caja.hidden = true; return; }
  const r = calcula(rutaDelDia(st.vistaDia));
  const zonas = [...new Map(r.tramos.map(t => t.tramo.zona_aludes).filter(Boolean).map(z => [z.id_bpa, z])).values()];
  const enlace = Z.bol.enlace;
  const boletin = z => {
    if (!st.bpa) return `<p class="tr-bpa">Boletín de aludes (${esc(z.nombre)}): cargando…</p>`;
    const b = st.bpa.zonas?.find(x => Number(x.id_zona) === z.id_bpa);
    if (st.bpa.error || !b) return `<p class="tr-bpa"><b>Boletín de aludes:</b> sin datos (no se ha podido leer). Consulta ${enlace}.</p>`;
    const g = Number(b.grau_perill_primari);
    if (!(g >= 1 && b.datavalidesabutlleti >= st.bpa.pedido)) {
      return `<p class="tr-bpa"><b>Boletín de aludes (${esc(b.nom_zona)}):</b> sin boletín en vigor (el ICGC sólo lo emite en temporada). Sin boletín no hay grado: no significa peligro bajo. ${enlace}</p>`;
    }
    const [nombre, color] = GRADOS[g] || ['—', '#9BAABB'];
    return `<div class="tr-bpa tr-bpa--vigente"><span class="tr-grado" style="--c:${color}">${g}</span>
      <div><b>Peligro de aludes ${g} (${nombre})</b> <small>Boletín oficial del ICGC para ${esc(b.nom_zona)}, válido hasta el ${esc(new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${b.datavalidesabutlleti}T12:00:00Z`)))}. ${enlace}</small></div></div>`;
  };
  caja.hidden = false;
  caja.innerHTML = `<h2>Aludes y pendientes</h2>
    ${Z.bol.aragon ? boletinAragonHtml(st.bpa, juntaAludes(r.tramos.map(t => t.tramo.aludes)), enlace)
      : Z.bol.frase ? `<p class="tr-bpa"><b>Boletín de aludes:</b> ${Z.bol.frase}</p>`
      : !Z.bol.directo
      ? `<p class="tr-bpa"><b>Boletín de aludes:</b> COTA no lee todavía ${Z.bol.quien}. Consúltalo antes de salir en ${enlace}. Sin leerlo no hay grado: no significa peligro bajo.</p>`
      : zonas.length ? zonas.map(boletin).join('') : `<p class="tr-bpa"><b>Boletín de aludes:</b> fuera de las zonas del ICGC. Consulta ${enlace}.</p>`}
    <ul class="pl-pendientes">${r.tramos.map((t, k) => `<li>${esc(r.paradas[k].nudo.nombre || 'Inicio')} → ${esc(r.paradas[k + 1].nudo.nombre || 'final')}: <b>${t.tramo.pct_35}&nbsp;%</b> por encima de 35° (${t.tramo.pct_30}&nbsp;% por encima de 30°)</li>`).join('')}</ul>
    <p class="tr-nota">Pendientes medidas sobre el MDT05 a lo largo del trazado. Sin boletín no quiere decir peligro bajo.</p>`;
}

/* ------------------------------------------------------------- recorrido */

/** Paradas de la ruta, una por sitio, con todos sus números (ida y vuelta). */
function paradasPorSitio(r) {
  const sitios = new Map();
  r.paradas.forEach((p, i) => (sitios.get(p.nudo.id) || sitios.set(p.nudo.id, { nudo: p.nudo, numeros: [] }).get(p.nudo.id)).numeros.push(i + 1));
  return [...sitios.values()];
}

/** El recorrido del día que se ve (o null sin tramos). */
function recorridoActual() {
  const d = st.dias[st.vistaDia];
  if (!d?.pasos.length) return null;
  const r = calcula(rutaDelDia(st.vistaDia));
  return { r, rec: recorrido(r) };
}

const NOMBRE_BANDA = ['menos de 30°', '30–35°', '35–40°', '40° o más'];

/** «Tu recorrido»: las cifras de la ruta entera, su perfil coloreado por la
 *  pendiente del terreno con las paradas y los puntos clave, y la lista de
 *  esos puntos. Pasar por el perfil mueve un punto por el mapa. */
function pintaRecorrido() {
  const caja = $('recorrido');
  const d = st.dias[st.vistaDia];
  if (!d) { caja.hidden = true; return; }
  caja.hidden = false;
  const actual = recorridoActual();
  if (!actual) {
    caja.innerHTML = `<h2 class="pl-rec-tit">Tu recorrido</h2>
      <p class="pl-rec-vacio">Añade paradas desde ${esc(st.nudos.get(d.salida).nombre || 'la salida')}: aquí irá saliendo el recorrido entero, su perfil y sus puntos clave.</p>`;
    st.kpi = {};
    return;
  }
  const { r, rec } = actual;
  const D = rec.km * 1000 || 1;
  const kpis = [
    ['km', 'Distancia', dec(rec.km), ' km'],
    ['sube', 'Desnivel +', miles(rec.sube), ' m'],
    ['baja', 'Desnivel −', miles(rec.baja), ' m'],
    ['dur', 'Duración', duracion(rec.duracion), ''],
    ['zmax', 'Altitud máx.', miles(rec.zMax), ' m'],
    ['llega', 'Llegada', hhmm(r.paradas.at(-1).llegada), ''],
  ];

  // Perfil: un polígono por cada trozo seguido de la misma banda de pendiente.
  const z0 = rec.zMin - 40, z1 = rec.zMax + 60;
  const X = m => m / D * 1000, Y = z => 190 - (z - z0) / (z1 - z0) * 175;
  let areas = '', trozo = [rec.puntos[0]];
  const cierra = () => {
    if (trozo.length < 2) return;
    const b = banda(trozo.at(-1).pend);
    areas += `<polygon class="pl-p2-banda" fill="${COLOR_BANDA[b]}" points="${X(trozo[0].m).toFixed(1)},190 ${trozo.map(p => `${X(p.m).toFixed(1)},${Y(p.z).toFixed(1)}`).join(' ')} ${X(trozo.at(-1).m).toFixed(1)},190"/>`;
  };
  for (let k = 1; k < rec.puntos.length; k++) {
    const p = rec.puntos[k];
    trozo.push(p);
    const sig = rec.puntos[k + 1];
    if (!sig || banda(sig.pend) !== banda(p.pend)) { cierra(); trozo = [p]; }
  }
  const lineaPerfil = rec.puntos.map(p => `${X(p.m).toFixed(1)},${Y(p.z).toFixed(1)}`).join(' ');
  const emp = rec.empinado && rec.empinado.pend >= 30 ? rec.empinado : null;
  const pct = m => `${(m / D * 100).toFixed(2)}%`;
  const altoTop = `${(Y(rec.alto.z) / 200 * 100).toFixed(1)}%`;

  // Puntos clave, en el orden en que se pasa por ellos.
  const claves = [
    ...rec.paradas.map(p => ({ m: p.m, tipo: p.i === 0 ? 'salida' : p.nudo.tipo, n: p.i + 1,
      texto: `${esc(p.nudo.nombre || 'Final del trazado')}`, det: `${hhmm(p.llegada)}${p.nudo.z != null ? `, ${miles(p.nudo.z)} m` : ''}` })),
    { m: rec.alto.m, tipo: 'alto', texto: 'Punto más alto', det: `${miles(rec.zMax)} m, km ${dec(rec.alto.m / 1000)}` },
    ...(emp ? [{ m: (emp.desde + emp.hasta) / 2, tipo: 'empinado', texto: 'Lo más empinado',
                 det: `${emp.pend}° de media en 200 m, km ${dec(emp.desde / 1000)}` }] : []),
  ].sort((a, b) => a.m - b.m || (a.n ? -1 : 1));
  const pegas = rec.pegas.filter(p => p.motivo !== 'sin datos');

  const nuevo = !caja.querySelector('.pl-kpis');
  caja.innerHTML = `
    <div class="pl-rec-cab">
      <h2 class="pl-rec-tit">Tu recorrido${st.dias.length > 1 ? `, día ${st.vistaDia + 1}` : ''}</h2>
      <span class="tr-etq tr-etq--est">ESTIMADO</span>
      <span class="pl-gpx">
        <button type="button" data-accion="gpx">Descargar GPX</button>
        ${navigator.canShare?.({ files: [new File([''], 'r.gpx', { type: 'application/gpx+xml' })] }) ? '<button type="button" data-accion="compartir">Enviar al móvil o al reloj</button>' : ''}
      </span>
    </div>
    <dl class="pl-kpis">${kpis.map(([k, etq, v, u]) => `<div><dt>${etq}</dt><dd><span data-kpi="${k}">${v}</span>${u}</dd></div>`).join('')}</dl>
    <div class="pl-p2" id="perfil2" tabindex="0" role="img"
         aria-label="Perfil del recorrido: ${dec(rec.km)} km, de ${miles(rec.zMin)} a ${miles(rec.zMax)} m. Con las flechas se recorre.">
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
        ${emp ? `<rect class="pl-p2-emp" x="${X(emp.desde).toFixed(1)}" y="0" width="${Math.max(2, X(emp.hasta) - X(emp.desde)).toFixed(1)}" height="190"/>` : ''}
        ${areas}
        <polyline class="pl-p2-linea" points="${lineaPerfil}"/>
        ${rec.paradas.map(p => `<line class="pl-p2-parada" x1="${X(p.m).toFixed(1)}" x2="${X(p.m).toFixed(1)}" y1="0" y2="190"/>`).join('')}
      </svg>
      ${rec.paradas.map((p, k) => `<span class="pl-p2-num${k === 0 ? ' pl-p2-num--ini' : k === rec.paradas.length - 1 ? ' pl-p2-num--fin' : ''}" style="left:${pct(p.m)}">${p.i + 1}</span>`).join('')}
      <span class="pl-p2-alto" style="left:${pct(rec.alto.m)};top:${altoTop}"><i aria-hidden="true"></i>${miles(rec.zMax)} m</span>
      <span class="pl-p2-z pl-p2-z--alto">${miles(z1 - 60)} m</span><span class="pl-p2-z pl-p2-z--bajo">${miles(z0 + 40)} m</span>
      <span class="pl-p2-cursor" id="p2Cursor" hidden></span>
      <span class="pl-p2-tip" id="p2Tip" hidden></span>
    </div>
    <div class="pl-p2-eje"><span>0 km</span><span>${dec(rec.km / 2)} km</span><span>${dec(rec.km)} km</span></div>
    ${pegas.length ? `<div class="pl-p2-pegas" aria-label="Tiempo adverso a lo largo del recorrido">${pegas.map(p =>
      `<span class="pl-p2-pega pl-p2-pega--${p.nivel >= 2 ? 'fuerte' : 'leve'}" style="left:${pct(p.desde)};width:${pct(Math.max(p.hasta - p.desde, D * 0.012))}" title="${esc(mayus(p.motivo))}"></span>`).join('')}</div>
      <p class="pl-p2-leyenda">Marcado en la barra: ${[...new Set(pegas.map(p => p.motivo))].map(mayus).map(esc).join(', ')}.</p>` : ''}
    <p class="pl-p2-leyenda">El color es la pendiente del terreno bajo el trazado: ${NOMBRE_BANDA.map((t, b) => `<i style="background:${COLOR_BANDA[b]}"></i>${t}`).join(' ')}. ${rec.pct35} % del recorrido pasa por encima de 35°.</p>
    <p class="pl-p2-leyenda">El GPX lleva la ruta con su altitud y las paradas, sin las horas estimadas. Se importa en Garmin Connect (Recorridos), Suunto, Coros o Wikiloc y de ahí pasa al reloj.</p>
    <h3 class="pl-sub">Puntos clave</h3>
    <ol class="pl-claves">${claves.map(c => `<li><button type="button" data-m="${c.m.toFixed(0)}">
      <span class="pl-clave-ico pl-clave-ico--${c.tipo}" aria-hidden="true">${c.n ?? ''}</span>
      <span><b>${c.texto}</b><small>${esc(c.det)}</small></span></button></li>`).join('')}</ol>`;
  animaCifras(Object.fromEntries(kpis.map(([k, , v]) => [k, v])), nuevo);
  enlazaPerfil(rec);
}

/** Las cifras que cambian se mueven de su valor anterior al nuevo (0,4 s). */
function animaCifras(valores, nuevo) {
  const num = v => Number(String(v).replace(/\./g, '').replace(',', '.'));
  for (const el of $('recorrido').querySelectorAll('[data-kpi]')) {
    const k = el.dataset.kpi, fin = valores[k], ini = st.kpi[k];
    if (nuevo || quieto() || ini == null || ini === fin || !/^[\d.,]+$/.test(fin) || !/^[\d.,]+$/.test(ini)) continue;
    const a = num(ini), b = num(fin), decimales = fin.includes(',') ? 1 : 0;
    const t0 = performance.now();
    const paso = ahora => {
      const t = Math.min(1, (ahora - t0) / 400), v = a + (b - a) * (1 - (1 - t) ** 3);
      el.textContent = decimales ? dec(v) : miles(v);
      if (t < 1) requestAnimationFrame(paso); else el.textContent = fin;
    };
    el.textContent = ini;
    requestAnimationFrame(paso);
  }
  st.kpi = valores;
}

/** Pasar por el perfil (ratón, dedo o flechas) enseña dónde, a qué altura,
 *  con qué pendiente y a qué hora, y mueve el punto del mapa. */
function enlazaPerfil(rec) {
  const caja = $('perfil2'), cursor = $('p2Cursor'), tip = $('p2Tip');
  const D = rec.km * 1000;
  let mActual = null;
  const muestra = m => {
    mActual = Math.max(0, Math.min(D, m));
    const p = puntoEn(rec, mActual);
    const x = mActual / D * 100;
    cursor.hidden = tip.hidden = false;
    cursor.style.left = `${x}%`;
    tip.style.left = `${x}%`;
    tip.classList.toggle('pl-p2-tip--izq', x > 60);
    tip.innerHTML = `<b>${miles(p.z)} m</b> km ${dec(mActual / 1000)}<br>${Math.round(p.pend)}° de pendiente, hacia las ${hhmm(p.minuto)}`;
    st.ml?.marcaPunto(p.lat, p.lon);
  };
  const oculta = () => { cursor.hidden = tip.hidden = true; st.ml?.quitaPunto(); };
  const enM = e => { const r = caja.getBoundingClientRect(); return (e.clientX - r.left) / r.width * D; };
  caja.addEventListener('pointermove', e => muestra(enM(e)));
  caja.addEventListener('pointerdown', e => muestra(enM(e)));
  caja.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') oculta(); });
  caja.addEventListener('blur', oculta);
  caja.addEventListener('keydown', e => {
    const paso = { ArrowRight: 100, ArrowLeft: -100, PageUp: 1000, PageDown: -1000 }[e.key];
    if (paso == null) return;
    e.preventDefault();
    muestra((mActual ?? 0) + paso);
  });
  $('recorrido').querySelector('.pl-claves')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    muestra(Number(b.dataset.m));
    const p = puntoEn(rec, Number(b.dataset.m));
    st.ml?.irA(p.lat, p.lon);
  });
}

/** En el teléfono: las cifras del recorrido en una barra abajo mientras el
 *  resumen no se ve; pulsarla baja (o sube) hasta él. */
function pintaBarra() {
  const barra = $('barra');
  const actual = recorridoActual();
  if (!actual) { barra.hidden = true; return; }
  const { r, rec } = actual;
  barra.hidden = false;
  barra.innerHTML = `<b>${dec(rec.km)} km</b><span>+${miles(rec.sube)} m</span><span>${duracion(rec.duracion)}</span><span>Llegada ${hhmm(r.paradas.at(-1).llegada)}</span><span class="pl-barra__ir">Ver el recorrido</span>`;
}

function enlazaBarra() {
  $('barra').addEventListener('click', () => { st.movil.amplia(false); $('recorrido').scrollIntoView({ behavior: quieto() ? 'auto' : 'smooth', block: 'center' }); });
  // La barra se esconde cuando el resumen ya está en pantalla.
  new IntersectionObserver(([e]) => document.body.classList.toggle('pl-rec-visible', e.isIntersecting),
    { threshold: 0.25 }).observe($('recorrido'));
}

/* ------------------------------------------------------------------ mapa */

function montaMapa() {
  // En el teléfono el mapa no atrapa el dedo y se puede ampliar; la barra con
  // las cifras del recorrido sigue a mano encima.
  st.movil = new MapaMovil({ caja: document.querySelector('.pl-mapa-caja'), boton: $('ampliar'), ancho: 960, fuera: [$('barra')],
    alCambiar: () => requestAnimationFrame(() => encuadra()) });
  $('optPendientes').addEventListener('change', e => {
    $('mapa').dataset.pendientes = e.target.checked ? 'si' : 'no';
    st.ml?.ponPendientes(e.target.checked);
  });
  if (hayWebGL()) {
    $('mapaML').hidden = false;
    $('z3D').hidden = false;
    $('mapa').insertAdjacentHTML('beforeend', '<p class="pl-mapa-cargando" id="mapaCargando">Cargando el mapa…</p>');
    // Donde no hay ortofoto (Andorra) se empieza siempre por el mapa; la
    // foto sigue a un clic.
    let fondo = Z.sinOrtofoto ? 'mapa' : 'satelite';
    try {
      const g = localStorage.getItem(GUARDADO_FONDO);
      if (g === 'mapa' || (g === 'satelite' && !Z.sinOrtofoto)) fondo = g;
    } catch { /* sin almacenamiento */ }
    const marcaFondo = f => { for (const b of $('fondo').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.fondo === f)); };
    marcaFondo(fondo);
    $('fondo').hidden = false;
    $('fondo').addEventListener('click', e => {
      const b = e.target.closest('button[data-fondo]'); if (!b) return;
      marcaFondo(b.dataset.fondo);
      st.ml?.ponFondo(b.dataset.fondo);
      try { localStorage.setItem(GUARDADO_FONDO, b.dataset.fondo); } catch { /* sin almacenamiento */ }
    });
    st.ml = new MapaRuta($('mapaML'), st.g.mapa, { alElegirSalida: eligeSalida, alAnadirPaso: anadePaso,
      alCrear: ml => st.movil.ponMapa(ml), fondo });
    st.ml.listo.then(ml => {
      $('mapaCargando')?.remove();
      ml.todos(st.g.tramos.map(t => t.linea));
      pintaMapa();
      encuadra({ anima: false });
    }).catch(e => { console.error(e); $('mapaCargando')?.remove(); st.ml = null; $('mapaML').hidden = true; montaMapa2D(); pintaMapa(); encuadra(); });
    $('zMas').onclick = () => st.ml?.zoom(1);
    $('zMenos').onclick = () => st.ml?.zoom(-1);
    $('zTodo').onclick = () => encuadra();
    $('z3D').onclick = () => {
      const si = $('z3D').getAttribute('aria-pressed') !== 'true';
      $('z3D').setAttribute('aria-pressed', String(si));
      st.ml?.pon3D(si, puntosAEncuadrar(), rumboDeLaRuta());
    };
    new ResizeObserver(() => st.ml?.redimensiona()).observe($('mapa'));
  } else montaMapa2D();
}

/** Lo que hay que encuadrar: la ruta y lo que sale de su última parada, o
 *  todas las salidas. */
function puntosAEncuadrar() {
  const d = st.dias[st.vistaDia];
  if (!d) return salidasPosibles().map(n => [n.lat, n.lon]);
  const calc = calcula(rutaDelDia(st.vistaDia));
  return [...calc.paradas.map(p => [p.nudo.lat, p.nudo.lon]), ...calc.tramos.flatMap(t => t.tramo.linea),
          ...siguientes(st.g, ultimoDe(d)).flatMap(s => s.tramo.linea)];
}

/** Hacia dónde se va: de la salida al punto más alto (en una ida y vuelta,
 *  el final es la salida). La vista 3D mira en ese sentido. */
function rumboDeLaRuta() {
  const rec = recorridoActual()?.rec;
  if (!rec) return 0;
  const a = rec.linea[0], b = puntoEn(rec, rec.alto.m);
  const dx = (b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), dy = b.lat - a.lat;
  return Math.hypot(dx, dy) < 1e-4 ? 0 : (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
}

function encuadra({ anima = true } = {}) {
  if (st.ml) { if (st.ml.cargado) st.ml.encuadra(puntosAEncuadrar(), { anima }); return; }
  encuadra2D();
}

function pintaMapa({ anima = false } = {}) {
  if (st.ml) {
    if (!st.ml.cargado) return;
    const d = st.dias[st.vistaDia];
    if (!d) {
      const lista = salidasPosibles().sort((a, b) => b.tramos - a.tramos);
      st.ml.pintaSalidas(lista.map(n => ({ id: n.id, nombre: n.nombre || 'Salida', lat: n.lat, lon: n.lon })));
      return;
    }
    const r = calcula(rutaDelDia(st.vistaDia));
    const sitios = paradasPorSitio(r);
    const enRuta = new Set(sitios.map(x => x.nudo.id));
    const sig = siguientes(st.g, ultimoDe(d)).map(s => ({ clave: `${s.tramo.id}~${s.sentido}`, nudo: st.nudos.get(s.hasta),
      linea: s.tramo.linea, yaEsParada: enRuta.has(s.hasta) }));
    st.ml.pintaRuta(d.pasos.length ? recorrido(r) : null, sitios, sig, { anima });
    return;
  }
  pintaMapa2D();
}

/* ------------------------------------------------- mapa 2D (sin WebGL) */

const W = () => st.g.mapa.ancho, H = () => st.g.mapa.alto;
function aMapa(lat, lon) {
  const c = st.g.mapa.caja;
  return [(lon - c.lon_min) / (c.lon_max - c.lon_min) * W(), (c.lat_max - lat) / (c.lat_max - c.lat_min) * H()];
}

function montaMapa2D() {
  const m = st.g.mapa;
  $('lienzo').hidden = false;
  $('lienzo').style.width = `${m.ancho}px`;
  $('lienzo').style.height = `${m.alto}px`;
  $('imgRelieve').src = `${Z.datos}${m.relieve}`;
  $('imgPendientes').src = `${Z.datos}${m.pendientes}`;
  $('capaSVG').setAttribute('viewBox', `0 0 ${m.ancho} ${m.alto}`);

  const mapa = $('mapa');
  let arrastre = null;
  mapa.addEventListener('pointerdown', e => {
    if (e.target.closest('.tr-zoom, .tr-ampliar')) return;
    if (st.movil.compartido && e.pointerType === 'touch') { arrastre = { movido: false, quieto: true }; return; }
    arrastre = { x: e.clientX, y: e.clientY, vx: st.vista.x, vy: st.vista.y, movido: false, id: e.pointerId };
  });
  mapa.addEventListener('pointermove', e => {
    if (!arrastre || arrastre.quieto) return;
    const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
    if (!arrastre.movido && Math.hypot(dx, dy) < 5) return;
    if (!arrastre.movido) { arrastre.movido = true; mapa.setPointerCapture(arrastre.id); mapa.classList.add('is-arrastrando'); }
    st.vista.x = arrastre.vx + dx; st.vista.y = arrastre.vy + dy; aplicaVista();
  });
  const suelta = e => {
    if (!arrastre) return;
    const movido = arrastre.movido;
    arrastre = null; mapa.classList.remove('is-arrastrando');
    if (!movido) pulsaMapa(e.target);
  };
  mapa.addEventListener('pointerup', suelta);
  mapa.addEventListener('pointercancel', () => { arrastre = null; mapa.classList.remove('is-arrastrando'); });
  mapa.addEventListener('wheel', e => {
    e.preventDefault();
    const r = mapa.getBoundingClientRect();
    zoom(st.vista.s * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  mapa.addEventListener('keydown', e => {
    const g = e.target.closest?.('[data-nudo], [data-paso]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pulsaMapa(g); }
  });
  const centro = () => { const r = mapa.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $('zMas').onclick = () => zoom(st.vista.s * 1.4, ...centro());
  $('zMenos').onclick = () => zoom(st.vista.s / 1.4, ...centro());
  $('zTodo').onclick = () => encuadra2D();
  new ResizeObserver(() => aplicaVista()).observe(mapa);
}

function pulsaMapa(objetivo) {
  const g = objetivo.closest?.('[data-nudo], [data-paso]');
  if (!g) return;
  if (g.dataset.nudo) eligeSalida(g.dataset.nudo);
  else anadePaso(g.dataset.paso);
}

/** Un marcador a tamaño constante en pantalla: se escala con la vista. */
const marca = (x, y, dentro, attrs = '') => `<g class="esc" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" ${attrs}>${dentro}</g>`;
const puntos = linea => linea.map(([la, lo]) => aMapa(la, lo).map(v => v.toFixed(1)).join(',')).join(' ');

function pintaMapa2D() {
  const svg = $('capaSVG');
  let html = '';
  // Todos los tramos, apenas marcados, para ubicarse.
  html += `<g class="pl-todos">${st.g.tramos.map(t => `<polyline points="${puntos(t.linea)}"/>`).join('')}</g>`;
  const d = st.dias[st.vistaDia];
  if (!d) {
    for (const n of salidasPosibles()) {
      const [x, y] = aMapa(n.lat, n.lon);
      html += marca(x, y, `<circle r="10" class="pl-m-salida"/><text class="pl-m-p" y="4.5">P</text><text class="pl-m-nombre" x="14" y="4">${esc(n.nombre || '')}</text>`,
        `data-nudo="${n.id}" role="button" tabindex="0" aria-label="Salir de ${esc(n.nombre || 'aquí')}"`);
    }
  } else {
    const r = calcula(rutaDelDia(st.vistaDia));
    const sitios = paradasPorSitio(r);
    // Un rótulo por sitio: un destino que ya es parada, o que ya se ha
    // rotulado, lleva sólo su círculo.
    const rotulados = new Set(sitios.map(x => x.nudo.id));
    for (const s of siguientes(st.g, ultimoDe(d))) {
      const n = st.nudos.get(s.hasta);
      html += `<polyline class="pl-sig" points="${puntos(s.tramo.linea)}"/>`;
      const [x, y] = aMapa(n.lat, n.lon);
      const nombre = rotulados.has(n.id) ? '' : `<text class="pl-m-nombre" x="11" y="4">${esc(n.nombre || 'Final del trazado')}</text>`;
      rotulados.add(n.id);
      html += marca(x, y, `<circle r="7" class="pl-m-sig"/>${nombre}`,
        `data-paso="${s.tramo.id}~${s.sentido}" role="button" tabindex="0" aria-label="Añadir ${esc(n.nombre || 'el final del trazado')}"`);
    }
    for (const t of r.tramos) html += `<polyline class="pl-ruta-linea" points="${puntos(t.tramo.linea)}"/>`;
    for (const { nudo: n, numeros: i } of sitios) {
      const [x, y] = aMapa(n.lat, n.lon);
      const otros = i.length > 1 ? ` (${i.slice(0, -1).join(', ')} y ${i.at(-1)})` : '';
      html += marca(x, y, `<circle r="11" class="pl-m-parada"/><text class="pl-m-num" y="4.5">${i[0]}</text><text class="pl-m-nombre" x="15" y="4">${esc(n.nombre || '')}${otros}</text>`);
    }
  }
  svg.innerHTML = html;
  aplicaVista();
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

function encuadra2D() {
  const r = $('mapa').getBoundingClientRect();
  if (!r.width) return;
  const xy = puntosAEncuadrar().map(([la, lo]) => aMapa(la, lo));
  const m = 60;
  const x0 = Math.min(...xy.map(p => p[0])) - m, x1 = Math.max(...xy.map(p => p[0])) + m;
  const y0 = Math.min(...xy.map(p => p[1])) - m, y1 = Math.max(...xy.map(p => p[1])) + m;
  st.vista.s = Math.min(3, r.width / (x1 - x0), r.height / (y1 - y0));
  st.vista.x = r.width / 2 - (x0 + x1) / 2 * st.vista.s;
  st.vista.y = r.height / 2 - (y0 + y1) / 2 * st.vista.s;
  aplicaVista();
}

function aplicaVista() {
  const r = $('mapa').getBoundingClientRect();
  if (!r.width || $('lienzo').hidden) return;
  const { s } = st.vista;
  st.vista.x = Math.min(r.width * 0.5, Math.max(r.width * 0.5 - W() * s, st.vista.x));
  st.vista.y = Math.min(r.height * 0.5, Math.max(r.height * 0.5 - H() * s, st.vista.y));
  $('lienzo').style.transform = `translate(${st.vista.x}px, ${st.vista.y}px) scale(${s})`;
  const k = (1 / s).toFixed(4);
  for (const g of $('capaSVG').querySelectorAll('.esc')) g.setAttribute('transform', `translate(${g.dataset.x} ${g.dataset.y}) scale(${k})`);
  $('capaSVG').style.setProperty('--trazo', `${(1 / s).toFixed(3)}px`);
}

/* ----------------------------------------------------------------- todo */

function pinta({ encuadra: enc = false, anima = false } = {}) {
  pintaElige();
  pintaRuta();
  pintaMapa({ anima });
  pintaRecorrido();
  pintaBarra();
  pintaTiempo();
  pintaQueDia();
  pintaAludes();
  guarda();
  if (anima) entraUltimaParada();
  if (enc) requestAnimationFrame(() => encuadra({ anima: true }));
}

/** La parada recién añadida entra con un fundido (sólo transform y opacity)
 *  y la lista se mueve lo justo para que se vea. */
function entraUltimaParada() {
  const li = $('ruta').querySelector('.pl-parada:last-child');
  if (!li) return;
  if (!quieto()) li.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  const r = li.getBoundingClientRect();
  if (r.top < 70 || r.bottom > innerHeight) li.scrollIntoView({ behavior: quieto() ? 'auto' : 'smooth', block: 'nearest' });
}

inicia().catch(e => {
  $('ruta').innerHTML = `<p class="tr-vacio">No se han podido cargar los datos de la travesía. Vuelve a cargar la página.</p>`;
  console.error(e);
});
