/* COTA · Planifica tu travesía.
 *
 * Quien sale elige desde dónde (un aparcamiento, el final de unos trazados
 * o un refugio donde ha dormido) y encadena paradas por tramos reseñados.
 * Para cada parada y cada tramo, el tiempo previsto a la hora a la que pasa
 * (travesia_ruta.js). Si duerme en un refugio, el día siguiente sale de ahí.
 *
 * Datos: datos/travesia_grafo.json (construccion/travesia_grafo.py) y
 * datos/prevision.json. El boletín de aludes, en directo del ICGC.
 * Plan y criterios: docs/TRAVESIA_RUTAS.md.
 */

import { calculaRuta, siguientes, queDia, perfilEnSentido, RITMOS } from './travesia_ruta.js';
import { pideBoletin } from './travesia_tiempo.js';
import { IC, nombreDia } from './prevision.js';
import { refPunto } from './datos.js';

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
const GUARDADO = 'cota.planifica';

const TIPO = { salida: 'Salida', refugio: 'Refugio', cima: 'Cima', collado: 'Collado', lago: 'Lago', extremo: 'Final de un trazado' };
const TIPO_REF = { guardado: 'Refugio guardado', libre: 'Refugio libre (sin guarda)', cabana: 'Cabaña o abrigo' };
const ORDEN_TIPO = { refugio: 0, cima: 1, collado: 2, lago: 3, salida: 4, extremo: 5 };
// Escala europea de peligro de aludes (EAWS): los colores del boletín, siempre con número y nombre.
const GRADOS = { 1: ['Débil', '#CCFF66'], 2: ['Limitado', '#FFFF00'], 3: ['Notable', '#FF9900'],
                 4: ['Fuerte', '#FF0000'], 5: ['Muy fuerte', '#A50000'] };

const st = {
  g: null, prev: null, bpa: null, nudos: new Map(), tramos: new Map(),
  fechas: [], dia: null, hora: '08:00', ritmo: 'normal',
  dias: [],             // [{ salida, pasos: [{ tramo, sentido }] }], uno por día
  vistaDia: 0, destino: null, todas: false,
  vista: { s: 1, x: 0, y: 0 },
};

/* --------------------------------------------------------------- arranque */

async function inicia() {
  const [g, prev] = await Promise.all([
    fetch('datos/travesia_grafo.json').then(r => r.json()),
    fetch('datos/prevision.json').then(r => r.json()).catch(() => null),
  ]);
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
  pinta({ encuadra: true });
  pideBoletin().then(b => { st.bpa = b; pintaAludes(); });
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
  const q = new URLSearchParams();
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

function enlaza() {
  $('dias').addEventListener('click', e => {
    const b = e.target.closest('button[data-dia]'); if (b) { st.dia = b.dataset.dia; pinta(); }
  });
  $('ritmos').addEventListener('click', e => {
    const b = e.target.closest('button[data-ritmo]'); if (b) { st.ritmo = b.dataset.ritmo; pinta(); }
  });
  $('hora').addEventListener('change', e => { if (/^\d\d:\d\d$/.test(e.target.value)) { st.hora = e.target.value; pinta(); } });
  $('ruta').addEventListener('click', alPulsarRuta);
  $('queDia').addEventListener('click', e => {
    const b = e.target.closest('button[data-dia]'); if (b) { st.dia = b.dataset.dia; pinta(); }
  });
}

function alPulsarRuta(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = st.dias[st.vistaDia];
  if (b.dataset.salida) eligeSalida(b.dataset.salida);
  else if (b.dataset.paso) {
    const [tramo, sentido] = b.dataset.paso.split('~');
    d.pasos.push({ tramo, sentido: Number(sentido) });
    pinta({ encuadra: true });
  } else if (b.dataset.accion === 'quita') {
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
  else if (b.dataset.accion === 'todas') { st.todas = !st.todas; pinta(); }
  else if (b.dataset.accion === 'sinDestino') { st.destino = null; pinta(); }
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
function peorHtml(p, sinTexto = 'Sin pegas a tu hora') {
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
      : `<p class="pl-filtro">Ningún tramo con trazado llega a <b>${esc(st.destino)}</b>. <button type="button" class="tr-volver" data-accion="sinDestino">Ver todas las salidas</button></p>`;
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
      <span class="pl-opcion__det">${esc(tipo)}. ${n.tramos} ${n.tramos === 1 ? 'tramo' : 'tramos'} con trazado.</span>
      <span class="pl-opcion__tiempo">A las ${esc(st.hora)}: ${t.c ? `${grados(t.c.temperatura)}, ${esc(t.c.viento_cat.texto.toLowerCase())}${t.c.enNube ? ', dentro de la nube' : ''}` : 'sin previsión'}</span>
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
    const cima = n.cima_travesia ? ` <a class="pl-caras" href="travesia.html?cima=${encodeURIComponent(n.cima_travesia)}">Ver sus caras en Travesía</a>` : '';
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
    : '<p class="tr-vacio">Desde aquí no sale ningún otro tramo con trazado.</p>';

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
      <button type="button" data-accion="quita">${d.pasos.length ? 'Quitar la última parada' : (k ? 'Quitar este día' : 'Cambiar la salida')}</button>
      <button type="button" data-accion="otra">Empezar de nuevo</button>
    </div>
    <h3 class="pl-sub">Siguiente parada desde ${esc(ultimo.nombre || 'aquí')}</h3>
    ${opcionesHtml}
    ${sinHtml}`;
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
  const perfil = [], filas = { sol: [], viento: [], vis: [], precip: [] }, marcas = [{ m: 0, n: 1 }];
  r.tramos.forEach((t, k) => {
    for (const [m, z] of perfilEnSentido(t.tramo, t.sentido)) perfil.push([base + m, z]);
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
  const zs = perfil.map(p => p[1]), z0 = Math.min(...zs) - 50, z1 = Math.max(...zs) + 50;
  const xy = ([m, z]) => `${(m / D * 1000).toFixed(1)},${(150 - (z - z0) / (z1 - z0) * 140).toFixed(1)}`;
  const linea = perfil.map(xy).join(' ');
  const fila = (etq, icono, lista) => `<div class="pl-fila-t"><span class="pl-fila-t__etq">${icono}${etq}</span>
    <div class="pl-celdas">${franjas(lista).map(c => `<span class="pl-celda pl-celda--${c.clase}" style="width:${((c.hasta - c.desde) / D * 100).toFixed(2)}%" title="${esc(c.texto)}">${esc(c.texto)}</span>`).join('')}</div></div>`;
  const ref = r.tramos[0].ref;
  caja.hidden = false;
  caja.innerHTML = `<h2>Lo que te vas a encontrar <span class="tr-etq tr-etq--est">ESTIMADO</span></h2>
    <p class="tr-nota">${esc(nombreFecha(fechaDe(st.vistaDia)))}, saliendo a las ${esc(st.hora)}. De izquierda a derecha, la ruta en el orden en que se hace.</p>
    <div class="pl-perfil">
      <svg viewBox="0 0 1000 150" preserveAspectRatio="none" role="img" aria-label="Perfil de la ruta, de ${miles(Math.min(...zs))} a ${miles(Math.max(...zs))} m">
        <polygon points="0,150 ${linea} 1000,150" class="pl-perfil__area"/>
        <polyline points="${linea}" class="pl-perfil__linea"/>
        ${marcas.map(mk => `<line x1="${(mk.m / D * 1000).toFixed(1)}" x2="${(mk.m / D * 1000).toFixed(1)}" y1="0" y2="150" class="pl-perfil__marca"/>`).join('')}
      </svg>
      ${marcas.map((mk, i) => `<span class="pl-perfil__num${i === 0 ? ' pl-perfil__num--ini' : i === marcas.length - 1 ? ' pl-perfil__num--fin' : ''}" style="left:${(mk.m / D * 100).toFixed(2)}%">${mk.n}<small>${hhmm(r.paradas[i].llegada)}</small></span>`).join('')}
      <span class="pl-perfil__z pl-perfil__z--alto">${miles(Math.max(...zs))} m</span>
      <span class="pl-perfil__z pl-perfil__z--bajo">${miles(Math.min(...zs))} m</span>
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
    <p class="tr-nota">La peor pega de esta ruta, saliendo a las ${esc(st.hora)}, cada día con previsión hora a hora.</p>
    <div class="pl-dias">${dias.map(x => `<button type="button" data-dia="${x.dia}" aria-pressed="${x.dia === st.dia}">
      <b>${esc(nombreFecha(x.dia))}</b>${peorHtml(x.peor, 'Sin pegas')}
      ${x.peor && x.peor.motivo !== 'sin datos' ? `<small>${hhmm(x.peor.desde)}${x.peor.hasta - x.peor.desde >= 30 ? `–${hhmm(x.peor.hasta)}` : ''}</small>` : ''}</button>`).join('')}</div>
    ${st.dias.length > 1 ? '<p class="tr-nota">Con noche en un refugio, los días siguientes se mueven con el primero.</p>' : ''}`;
}

function pintaAludes() {
  const caja = $('aludes');
  const d = st.dias[st.vistaDia];
  if (!d?.pasos.length) { caja.hidden = true; return; }
  const r = calcula(rutaDelDia(st.vistaDia));
  const zonas = [...new Map(r.tramos.map(t => t.tramo.zona_aludes).filter(Boolean).map(z => [z.id_bpa, z])).values()];
  const enlace = '<a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">ICGC</a> o <a href="https://lauegi.report/" target="_blank" rel="noopener">Lauegi</a>';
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
      <div><b>Peligro de aludes ${g} (${nombre})</b> <small>Boletín oficial del ICGC para ${esc(b.nom_zona)}, válido hasta ${esc(b.datavalidesabutlleti)}. ${enlace}</small></div></div>`;
  };
  caja.hidden = false;
  caja.innerHTML = `<h2>Aludes y pendientes</h2>
    ${zonas.length ? zonas.map(boletin).join('') : `<p class="tr-bpa"><b>Boletín de aludes:</b> fuera de las zonas del ICGC. Consulta ${enlace}.</p>`}
    <ul class="pl-pendientes">${r.tramos.map((t, k) => `<li>${esc(r.paradas[k].nudo.nombre || 'Inicio')} → ${esc(r.paradas[k + 1].nudo.nombre || 'final')}: <b>${t.tramo.pct_35}&nbsp;%</b> por encima de 35° (${t.tramo.pct_30}&nbsp;% por encima de 30°)</li>`).join('')}</ul>
    <p class="tr-nota">Pendientes medidas sobre el MDT05 a lo largo del trazado. Sin boletín no quiere decir peligro bajo.</p>`;
}

/* ------------------------------------------------------------------ mapa */

const W = () => st.g.mapa.ancho, H = () => st.g.mapa.alto;
function aMapa(lat, lon) {
  const c = st.g.mapa.caja;
  return [(lon - c.lon_min) / (c.lon_max - c.lon_min) * W(), (c.lat_max - lat) / (c.lat_max - c.lat_min) * H()];
}

function montaMapa() {
  const m = st.g.mapa;
  $('lienzo').style.width = `${m.ancho}px`;
  $('lienzo').style.height = `${m.alto}px`;
  $('imgRelieve').src = `datos/${m.relieve}`;
  $('imgPendientes').src = `datos/${m.pendientes}`;
  $('capaSVG').setAttribute('viewBox', `0 0 ${m.ancho} ${m.alto}`);
  $('optPendientes').addEventListener('change', e => { $('mapa').dataset.pendientes = e.target.checked ? 'si' : 'no'; });

  const mapa = $('mapa');
  let arrastre = null;
  mapa.addEventListener('pointerdown', e => {
    if (e.target.closest('.tr-zoom')) return;
    arrastre = { x: e.clientX, y: e.clientY, vx: st.vista.x, vy: st.vista.y, movido: false, id: e.pointerId };
  });
  mapa.addEventListener('pointermove', e => {
    if (!arrastre) return;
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
  $('zTodo').onclick = () => encuadra();
  new ResizeObserver(() => aplicaVista()).observe(mapa);
}

function pulsaMapa(objetivo) {
  const g = objetivo.closest?.('[data-nudo], [data-paso]');
  if (!g) return;
  if (g.dataset.nudo) eligeSalida(g.dataset.nudo);
  else {
    const [tramo, sentido] = g.dataset.paso.split('~');
    st.dias[st.vistaDia].pasos.push({ tramo, sentido: Number(sentido) });
    pinta({ encuadra: true });
  }
}

/** Un marcador a tamaño constante en pantalla: se escala con la vista. */
const marca = (x, y, dentro, attrs = '') => `<g class="esc" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" ${attrs}>${dentro}</g>`;
const puntos = linea => linea.map(([la, lo]) => aMapa(la, lo).map(v => v.toFixed(1)).join(',')).join(' ');

function pintaMapa() {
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
    const ultimo = ultimoDe(d);
    for (const s of siguientes(st.g, ultimo)) {
      const n = st.nudos.get(s.hasta);
      html += `<polyline class="pl-sig" points="${puntos(s.tramo.linea)}"/>`;
      const [x, y] = aMapa(n.lat, n.lon);
      html += marca(x, y, `<circle r="7" class="pl-m-sig"/><text class="pl-m-nombre" x="11" y="4">${esc(n.nombre || 'Final del trazado')}</text>`,
        `data-paso="${s.tramo.id}~${s.sentido}" role="button" tabindex="0" aria-label="Añadir ${esc(n.nombre || 'el final del trazado')}"`);
    }
    for (const t of r.tramos) html += `<polyline class="pl-ruta-linea" points="${puntos(t.tramo.linea)}"/>`;
    // Una parada repetida (ida y vuelta al refugio) es un solo marcador con sus números.
    const numeros = new Map();
    r.paradas.forEach((p, i) => (numeros.get(p.nudo.id) || numeros.set(p.nudo.id, { n: p.nudo, i: [] }).get(p.nudo.id)).i.push(i + 1));
    for (const { n, i } of numeros.values()) {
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

function encuadra() {
  const r = $('mapa').getBoundingClientRect();
  if (!r.width) return;
  const d = st.dias[st.vistaDia];
  let pts;
  if (d) {
    const calc = calcula(rutaDelDia(st.vistaDia));
    pts = [...calc.paradas.map(p => [p.nudo.lat, p.nudo.lon]), ...calc.tramos.flatMap(t => t.tramo.linea),
           ...siguientes(st.g, ultimoDe(d)).flatMap(s => s.tramo.linea)];
  } else pts = salidasPosibles().map(n => [n.lat, n.lon]);
  const xy = pts.map(([la, lo]) => aMapa(la, lo));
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
  if (!r.width) return;
  const { s } = st.vista;
  st.vista.x = Math.min(r.width * 0.5, Math.max(r.width * 0.5 - W() * s, st.vista.x));
  st.vista.y = Math.min(r.height * 0.5, Math.max(r.height * 0.5 - H() * s, st.vista.y));
  $('lienzo').style.transform = `translate(${st.vista.x}px, ${st.vista.y}px) scale(${s})`;
  const k = (1 / s).toFixed(4);
  for (const g of $('capaSVG').querySelectorAll('.esc')) g.setAttribute('transform', `translate(${g.dataset.x} ${g.dataset.y}) scale(${k})`);
  $('capaSVG').style.setProperty('--trazo', `${(1 / s).toFixed(3)}px`);
}

/* ----------------------------------------------------------------- todo */

function pinta({ encuadra: enc = false } = {}) {
  pintaElige();
  pintaRuta();
  pintaMapa();
  pintaTiempo();
  pintaQueDia();
  pintaAludes();
  guarda();
  if (enc) requestAnimationFrame(encuadra);
}

inicia().catch(e => {
  $('ruta').innerHTML = `<p class="tr-vacio">No se han podido cargar los datos de la travesía. Vuelve a cargar la página.</p>`;
  console.error(e);
});
