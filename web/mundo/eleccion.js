/* COTA · pantalla de elección de estación.
 *
 * Lo pidió Javier el 2026-12-14 (maqueta aprobada el mismo día): la primera
 * vez que se entra en la portada se elige la estación, que se guarda en este
 * navegador (datos.js → guardaMiEstacion); las siguientes, COTA abre en ella.
 * La misma pantalla se abre desde el botón de la cabecera para cambiarla.
 *
 * Primera vez: ocupa la pantalla, dice qué hay en COTA y no se cierra sin
 * elegir. Para cambiar: sin esos tres puntos y con «Cerrar».
 *
 * Las estaciones salen agrupadas por zona geográfica (ZONAS_GEO, en su
 * orden) y, dentro, de oeste a este. Se buscan por nombre, región, alias o
 * sector (un sector abre la estación con su panel); se filtran por país y se
 * ordenan por cercanía con la ubicación del navegador, que no se guarda.
 * Añadir una estación o un país es tocar datos.js, no esta pantalla.
 */

import { ESTACIONES, PAISES, ZONAS_GEO, PILOTO, estacionActual, estacionDePagina, guardaMiEstacion, miEstacion } from './datos.js';
import { urlEstacion } from './estacion.js';
import { iconoLineal } from './ui.js';

const SECCION = { plan: 'Plan del día', webcams: 'Webcams', travesia: 'Travesía', modelos: 'Modelos' };
const normal = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Punto de miles desde cuatro cifras (guía editorial): «2.599 m».
const miles = n => String(n).replace(/\B(?=(\d{3})+$)/g, '.');

/** Una entrada por zona de estación (hoy, una por estación). */
const LISTA = Object.entries(ESTACIONES).flatMap(([id, e]) => Object.entries(e.zonas).map(([zona, z]) => ({
  id, zona, nombre: z.nombre, region: z.region, lat: z.lat, lon: z.lon,
  pais: e.pais, zonaGeo: e.zonaGeo, cotas: e.cotas, tiene: e.tiene, boletin: e.travesia?.boletin,
  sectores: Object.entries(z.sectores || {}),
  claves: [z.nombre, e.nombre, z.region, ZONAS_GEO[e.zonaGeo]?.nombre || '', ...(z.alias || [])].map(normal),
})));

function km(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Perfil de la estación a escala común (1.000–3.400 m): la cima en su cota
 *  más alta y la línea de puntos en la más baja. */
function perfil(cotas) {
  if (!cotas) return '';
  const [base, alta] = cotas;
  const y = m => 70 - (m - 1000) / 2400 * 62;
  const yb = y(base), ya = y(alta), mid = (yb + ya) / 2;
  const monte = `M4 74 L4 ${yb + 4} C14 ${yb} 22 ${mid + 6} 30 ${mid} C36 ${mid - 4} 38 ${ya + 6} 44 ${ya} C48 ${ya - 2} 52 ${ya + 8} 56 ${ya + 14} C62 ${mid} 66 ${mid + 4} 70 ${yb + 2} L70 74 Z`;
  const curva = `M18 ${mid + 10} C28 ${mid + 2} 36 ${ya + 14} 46 ${ya + 10} C52 ${ya + 12} 58 ${mid + 6} 64 ${mid + 14}`;
  return `<svg class="mu-el-est__perfil" viewBox="0 0 128 76" aria-hidden="true">
    <path class="monte" d="${monte}"/><path class="curva" d="${curva}"/>
    <line class="base" x1="0" x2="74" y1="${yb}" y2="${yb}"/>
    <text class="alta" x="76" y="${Math.max(ya + 3, 9)}">${miles(alta)} m</text>
    <text x="76" y="${yb + 3}">${miles(base)} m</text></svg>`;
}

const lista = n => n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`;

/** Las estaciones que tienen una sección, para decirlo sin prometerla en las demás. */
const con = s => lista(LISTA.filter(e => e.tiene.includes(s)).map(e => e.nombre));

/** Qué hay en COTA, contado con la pantalla de verdad. Cada funcionalidad
 *  es una pequeña demostración: estados reales de la web (capturas del
 *  2026-12-14 con los datos publicados ese día, `web/imagenes/cota/`) que
 *  pasan solos y se pulsan, en la propia pantalla (`puntos`: a qué paso lleva
 *  cada uno y dónde está) o en la lista de pasos. Lo pidió Javier: «que se vea cómo pulsando
 *  cosas van cambiando», integrado con un fundido y el texto siempre en el
 *  mismo lado. `en` y `m`: el sitio en % de la captura, de escritorio y de
 *  teléfono. El primer punto es el que late y lleva al paso siguiente. */
const CAPTURA = n => new URL(`../imagenes/cota/${n}.webp?v=4`, import.meta.url).href;
/** En el teléfono, las mismas pantallas tal como se ven en un teléfono
 *  (`…-m.webp`, 780 × 1.120, con sus propios puntos `m`): las de escritorio a
 *  390 px no se podían leer. Las hace construccion/capturas_landing.cjs. */
const ESTRECHA = '(max-width: 860px)';
// Del remonte más bajo al más alto de cada estación: el menor y el mayor.
const DESNIVEL = LISTA.map(e => e.cotas[1] - e.cotas[0]).sort((a, b) => a - b);
// Donde nadie emite boletín de aludes (datos.js → travesia.boletin), se dice.
const SIN_BOLETIN = LISTA.filter(e => e.boletin === 'ninguno').map(e => e.nombre);
const FUNCIONES = [
  { id: 'cotas', alto: 922, etq: 'Por cota',
    t: 'Arriba no hace el mismo tiempo que abajo',
    p: `Entre el remonte más bajo y el más alto hay de ${miles(DESNIVEL[0])} a ${miles(DESNIVEL.at(-1))} m, según la estación. COTA da el tiempo de cada sector en tres cotas, con la montaña de la estación delante.`,
    pasos: [
      { t: 'Ahora, cada sector sobre su montaña', alt: 'Portada de Baqueira Beret: la montaña en relieve y el tiempo ahora en Beret, Baciver, Baqueira y Bonaigua.',
        puntos: [{ ir: 1, en: [23.5, 95.7], m: [80.9, 95.7] }] },
      { t: 'Pulsas «Mañana» y todo pasa a esa hora', alt: 'La misma portada con el tiempo de mañana a las 16 h.',
        puntos: [{ ir: 2, en: [22.8, 22.3], m: [26.3, 55] }, { ir: 0, en: [4.8, 95.7], m: [12, 95.7] }] },
      { t: 'Pulsas un sector: su cima, su media ladera y su base', alt: 'Panel del sector Beret con el tiempo a 2.506, 2.199 y 1.838 m.',
        puntos: [{ ir: 1, en: [87.5, 3.9], m: [90.7, 9.3] }] },
    ] },
  { id: 'dias', alto: 742, etq: '14 días',
    t: 'Hoy, el fin de semana y las dos semanas que vienen',
    p: 'Nieve nueva, cota de nieve, temperatura, sensación, viento y rachas. Una sola previsión hecha con tres modelos (GFS, IFS e ICON-EU) llevados a la altitud de cada cota.',
    pasos: [
      { t: 'Siete días por mañana, tarde y noche, y la tendencia hasta el 14', alt: 'Tabla de previsión a 14 días de Beret a 2.199 m, por tramos del día.',
        puntos: [{ ir: 1, en: [40.5, 20.8], m: [12.5, 26.9] }] },
      { t: 'Pulsas «Alta»: la misma tabla, en la cima', alt: 'La tabla de previsión de Beret a 2.506 m.',
        puntos: [{ ir: 2, en: [12.5, 20.8], m: [40.3, 6.1] }, { ir: 0, en: [45, 20.8], m: [29.3, 26.9] }] },
      { t: 'Pulsas «Hora a hora»: los tres primeros días, hora a hora', alt: 'Previsión hora a hora de los tres primeros días en Beret a 2.506 m.',
        puntos: [{ ir: 1, en: [6, 20.8], m: [16, 6.1] }] },
    ] },
  { id: 'plan', alto: 880, etq: 'Plan del día', seccion: 'plan',
    t: 'Por dónde empezar y cuándo cambiar de sector',
    p: 'COTA ordena el día por sectores según cómo estará la nieve, el sol en cada ladera y el viento, y explica el orden: a primera hora, la cara que antes coge sol; a mediodía, donde la nieve aún aguanta.',
    pasos: [
      { t: 'Eliges tu nivel, tu horario y desde dónde sales', alt: 'Plan del día de Grandvalira para nivel intermedio: plan A según nieve y tiempo.',
        puntos: [{ ir: 1, en: [36.3, 17.8], m: [81.6, 43.7] }] },
      { t: 'Cambias a «Avanzado»: rojas y negras, y otro recorrido', alt: 'El plan del día para nivel avanzado, con otro recorrido.',
        puntos: [{ ir: 2, en: [49.8, 86.5], m: [50, 86.4] }, { ir: 0, en: [29.2, 17.8], m: [81.6, 43.7] }] },
      { t: 'Pulsas «Plan B»: más kilómetros y más sectores', alt: 'El plan B: más kilómetros y sectores.',
        puntos: [{ ir: 1, en: [20, 86.5], m: [50, 71.7] }] },
    ] },
  { id: 'travesia', alto: 910, etq: 'Travesía',
    t: 'Tu ruta sobre el mapa, con el tiempo en cada parada',
    p: 'Tramo a tramo, sobre el satélite o el mapa: el tiempo a la hora a la que llegas a cada parada, la pendiente de cada tramo, el perfil y el GPX para llevarlo en el reloj.',
    seccion: 'travesia', nota: `COTA no evalúa el peligro de aludes: cada ruta enlaza el boletín oficial${SIN_BOLETIN.length ? `, salvo en ${lista(SIN_BOLETIN)}, donde no se emite` : ''}.`,
    pasos: [
      { t: 'Eliges desde dónde sales', alt: 'Planificador de travesía: las salidas del Val d’Aran sobre el satélite.',
        puntos: [{ ir: 1, en: [17.4, 50.4], m: [43.6, 39.3] }] },
      { t: 'Pulsas una salida: los tramos que parten de ella', alt: 'Desde Baños de Tredos, los tramos posibles y el tiempo al llegar a cada destino.',
        puntos: [{ ir: 2, en: [68.1, 49.6], m: [60, 67.3] }] },
      { t: 'Eliges un tramo: la ruta, con el tiempo en cada parada', alt: 'La ruta de Baños de Tredos al Tuc Gran de Sendrosa, con el tiempo en cada parada y el perfil.',
        puntos: [{ ir: 3, en: [42.6, 5.3], m: [32.7, 6.6] }] },
      { t: 'Pulsas «Mapa»: el topográfico del IGN', alt: 'La misma ruta sobre el mapa topográfico.',
        puntos: [{ ir: 2, en: [37.5, 5.3], m: [12.7, 6.6] }] },
    ] },
];

/** Dónde hay esa sección, sólo si no la tienen todas (con todas, sobra), y
 *  la nota fija de la funcionalidad. */
function donde(f) {
  const todas = !f.seccion || LISTA.every(e => e.tiene.includes(f.seccion));
  return [todas ? '' : `En ${con(f.seccion)}.`, f.nota || ''].filter(Boolean).join(' ');
}

function funciones() {
  return FUNCIONES.map((f, k) => `
    <article class="mu-el__func" data-demo="${f.id}">
      <div class="mu-el__texto">
        <span class="mu-el__num" aria-hidden="true"><span>${String(k + 1).padStart(2, '0')}</span></span>
        <span class="mu-el__etq">${f.etq}</span>
        <h3 id="elF${k}">${f.t}</h3>
        <p>${f.p}</p>
      </div>
      <ol class="mu-el__pasos" aria-label="Cómo se usa">
        ${f.pasos.map((x, j) => `<li><button type="button" data-paso="${j}" aria-pressed="${j === 0}" aria-controls="elV${k}">
          <span class="mu-el__pnum">${j + 1}</span><span class="mu-el__ptxt">${x.t}</span><i aria-hidden="true"></i></button></li>`).join('')}
      </ol>
      ${donde(f) ? `<p class="mu-el__donde">${donde(f)}</p>` : ''}
      <figure class="mu-el__pantalla" id="elV${k}" aria-labelledby="elF${k}"><div class="mu-el__marco">
        ${f.pasos.map((x, j) => `<picture><source media="${ESTRECHA}" srcset="${CAPTURA(`${f.id}-${j}-m`)}" width="780" height="1120"><img src="${CAPTURA(`${f.id}-${j}`)}" width="1600" height="${f.alto}" alt="${j === 0 ? x.alt : ''}"
          ${j ? 'aria-hidden="true"' : ''} data-alt="${x.alt}" class="${j === 0 ? 'is-activa' : ''}" loading="lazy" decoding="async"></picture>`).join('')}
        ${f.pasos.map((x, j) => x.puntos.map((q, n) => `<button type="button" tabindex="-1" class="mu-el__punto${n || q.ir < j ? '' : ' es-sig'}" data-de="${j}" data-ir="${q.ir}"
          aria-label="${f.pasos[q.ir].t}" style="--x:${q.en[0]}%;--y:${q.en[1]}%;--mx:${q.m[0]}%;--my:${q.m[1]}%" ${j ? 'hidden' : ''}></button>`).join('')).join('')}
      </div></figure>
    </article>`).join('');
}

/** Cada demostración: pasa sola mientras se ve (3,6 s por paso, con la marca
 *  del toque antes de cambiar), se para al pulsar un paso o la pantalla
 *  (quien pulsa manda) y no pasa sola con movimiento reducido. Pulsar donde
 *  no hay nada enseña dónde sí. Los puntos repiten la lista de pasos, que es
 *  la que se recorre con el teclado. */
const PASO_MS = 3600, TOQUE_MS = 700;
function demos(cont) {
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  cont.querySelectorAll('[data-demo]').forEach(art => {
    const f = FUNCIONES.find(x => x.id === art.dataset.demo);
    const imgs = [...art.querySelectorAll('.mu-el__marco img')];
    const bots = [...art.querySelectorAll('[data-paso]')];
    const marco = art.querySelector('.mu-el__marco');
    const puntos = [...art.querySelectorAll('.mu-el__punto')];
    let k = 0, reloj = null, manual = false, visible = false;
    const muestra = j => {
      k = j;
      imgs.forEach((im, n) => {
        const si = n === j;
        im.classList.toggle('is-activa', si);
        im.alt = si ? im.dataset.alt : '';
        if (si) im.removeAttribute('aria-hidden'); else im.setAttribute('aria-hidden', 'true');
      });
      bots.forEach((b, n) => b.setAttribute('aria-pressed', String(n === j)));
      puntos.forEach(b => { b.hidden = +b.dataset.de !== j; b.classList.remove('is-toca'); });
    };
    const para = () => { clearTimeout(reloj); reloj = null; art.classList.remove('is-pasando'); };
    const sigue = () => {
      para();
      if (manual || !visible || quieto || document.hidden) return;
      // Reinicia la barra del paso activo.
      void art.offsetWidth; art.classList.add('is-pasando');
      reloj = setTimeout(() => {
        const j = (k + 1) % imgs.length;
        const t = puntos.find(b => +b.dataset.de === k && +b.dataset.ir === j);
        t?.classList.add('is-toca');
        reloj = setTimeout(() => { muestra(j); sigue(); }, t ? TOQUE_MS : 0);
      }, PASO_MS - TOQUE_MS);
    };
    const ve = j => { manual = true; para(); muestra(j); };
    bots.forEach((b, j) => b.addEventListener('click', () => ve(j)));
    marco.addEventListener('click', ev => {
      const b = ev.target.closest('.mu-el__punto');
      if (b) { ve(+b.dataset.ir); return; }
      manual = true; para();
      marco.classList.remove('is-pista'); void marco.offsetWidth; marco.classList.add('is-pista');
    });
    art.style.setProperty('--paso', `${PASO_MS}ms`);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { if (!reloj) sigue(); } else para(); },
        { root: dlg, threshold: 0.45 }).observe(art);
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) para(); else if (visible) sigue(); });
  });
}

/** Cuánto acierta COTA, con lo medido (datos/acierto.json, que se rehace en
 *  cada actualización; medicion/acierto.py). La temperatura, frente al mejor
 *  de los tres modelos por separado, y también el viento, que acierta menos.
 *  Sin el fichero o con menos días de los que hacen falta para decidir, no
 *  sale nada. */
const MODELO = { gfs_0p25: 'GFS', ifs_oper_0p25: 'IFS', icon_eu: 'ICON-EU' };
async function prueba(caja) {
  let a;
  try {
    const r = await fetch(new URL('../datos/acierto.json', import.meta.url), { cache: 'no-cache' });
    a = r.ok ? await r.json() : null;
  } catch { return; }
  const t = a?.cota?.temperatura, v = a?.cota?.viento, mejor = a?.mejor_modelo_solo;
  if (!a?.suficiente_para_decidir || t?.acierto_2c_pct == null) return;
  const dia = d => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
  const dato = (n, txt) => `<div class="mu-el__dato"><dt>${txt}</dt><dd>${Math.round(n)} %</dd></div>`;
  caja.innerHTML = `
    <span class="mu-el__etq">Cuánto acierta</span>
    <h3 id="elPrueba">Lo que dijo COTA, frente a lo que se midió</h3>
    <dl class="mu-el__datos">
      ${dato(t.acierto_2c_pct, 'de las veces, la temperatura de COTA queda a 2 °C o menos de la medida')}
      ${MODELO[mejor?.modelo] ? dato(mejor.acierto_2c_pct, `lo mismo con ${MODELO[mejor.modelo]}, el mejor de los tres modelos por separado`) : ''}
      ${v?.acierto_categoria_pct != null ? dato(v.acierto_categoria_pct, 'de las veces, el viento cae en la categoría prevista (calma, flojo, moderado…)') : ''}
    </dl>
    <p>${miles(t.n)} comparaciones de temperatura con ${a.estaciones} estaciones de la XEMA (Meteocat) en el Pirineo catalán, del ${dia(a.desde)} al ${dia(a.hasta)}. En las demás zonas el error puede ser otro. <a href="${new URL('../modelos.html', import.meta.url).href}">Ver el acierto por día</a></p>`;
  caja.hidden = false;
}

/** El botón que acompaña la bajada: sale al dejar atrás la portada y se va al
 *  llegar a la lista. Quien ya se ha decidido no tiene que buscar dónde. */
function botonFijo() {
  const b = dlg.querySelector('[data-fija]');
  if (!('IntersectionObserver' in window)) return;
  const ve = { portada: true, lista: false };
  const mira = (el, k) => new IntersectionObserver(([e]) => {
    ve[k] = e.isIntersecting; b.classList.toggle('is-visible', !ve.portada && !ve.lista);
  }, { root: dlg }).observe(el);
  mira(dlg.querySelector('.mu-el__elige'), 'portada');
  mira(dlg.querySelector('.mu-el__filtros'), 'lista');
}

// La foto del libro de marca (cap. «La montaña ocupa el primer plano»), tal
// cual sale de él: 1.650 × 929, la mayor que tiene. Ruta relativa a este
// módulo, para que valga también desde 404.html.
const FOTO = new URL('../imagenes/montana-amanecer.webp?v=1', import.meta.url).href;

const LUPA = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.4 10.4 L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const PUNTO = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.5s4.8-4.4 4.8-8.1A4.8 4.8 0 0 0 3.2 6.4c0 3.7 4.8 8.1 4.8 8.1z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="6.4" r="1.7" fill="currentColor"/></svg>';
const FLECHA = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MARCA = document.querySelector('.mu-marca svg')?.outerHTML || '';

/** Curvas de nivel del fondo de la lista: las del símbolo, repetidas y estiradas. */
function curvas() {
  let d = '';
  for (let k = 0; k < 16; k++) {
    const y = 120 + k * 34, a = 70 + k * 3;
    d += `<path opacity="${(0.05 + k * 0.012).toFixed(3)}" d="M-50 ${y + 120} C150 ${y + 110} 260 ${y + 40} 380 ${y - a + 30} S560 ${y - a - 20} 640 ${y - a + 40} S780 ${y + 60} 900 ${y - 10} S1080 ${y - a - 40} 1180 ${y - a + 10} S1360 ${y + 70} 1500 ${y + 90}"/>`;
  }
  return d;
}

/** La cresta de Baqueira Beret (IGN, MDT05: `cresta` de datos/panorama.json,
 *  simplificada a 1,2 px): el borde entre la portada y la parte clara. */
const CRESTA = `<svg class="mu-el__cresta" viewBox="0 0 1760 238" preserveAspectRatio="none" aria-hidden="true"><path d="M0 238L0 215L17 227L28 232L42 223L56 211L70 205L107 172L145 144L182 123L196 120L202 115L208 114L224 102L244 92L251 92L262 98L273 101L291 102L298 106L322 110L344 123L363 121L374 123L380 122L392 127L404 130L413 125L428 126L447 131L461 132L482 117L493 116L510 118L530 99L542 94L560 80L583 46L608 14L624 16L655 11L660 13L665 7L675 4L680 5L684 9L688 5L694 10L702 1L723 4L740 9L748 1L769 0L788 28L793 31L800 32L814 39L818 39L823 47L834 54L842 57L847 53L854 55L863 63L876 70L881 70L886 66L898 63L909 71L922 76L931 76L946 71L954 71L977 54L993 49L999 54L1010 70L1019 76L1027 77L1039 73L1057 61L1064 58L1077 56L1093 60L1133 51L1148 52L1159 47L1164 48L1169 45L1181 45L1240 117L1261 133L1287 146L1292 143L1298 144L1305 150L1313 141L1327 141L1339 138L1357 128L1374 148L1380 160L1386 162L1393 171L1397 173L1403 171L1416 161L1429 158L1441 145L1462 116L1471 111L1484 98L1497 89L1504 87L1523 65L1533 61L1542 60L1563 66L1572 65L1585 61L1600 69L1616 73L1647 85L1663 85L1690 77L1711 87L1719 96L1750 104L1759 109L1760 109V238Z"/></svg>`;

/** Con pocas estaciones, todas a un toque debajo del buscador, en el orden de
 *  la lista; con más, el buscador y el enlace a la lista. */
const DIRECTAS = LISTA.length <= 8;
const enOrden = l => Object.keys(ZONAS_GEO).flatMap(z => l.filter(e => e.zonaGeo === z).sort((a, b) => a.lon - b.lon));

let dlg = null;
const estado = { pais: 'todos', texto: '', yo: null, primera: false };

function crea() {
  dlg = document.createElement('dialog');
  dlg.className = 'mu-eleccion';
  dlg.setAttribute('aria-labelledby', 'elTitulo');
  dlg.innerHTML = `
    <div class="mu-el__progreso" aria-hidden="true"></div>
    <div class="mu-el__portada">
      <div class="mu-el__fotomarco"><img class="mu-el__foto" src="${FOTO}" alt="" decoding="async" fetchpriority="high"></div>
      <div class="mu-el__cab">
        <span class="mu-el__marca">${MARCA}<span translate="no">COTA</span></span>
        <button class="mu-el__cerrar" type="button" data-cierra>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          Cerrar
        </button>
      </div>
      <div class="mu-el__centro">
        <div class="mu-el__lema" data-lema>
          <span class="mu-el__etq">Previsión de montaña para esquiar</span>
          <h1 id="elTitulo"><span>El tiempo cambia.</span> <span>Tu plan también.</span></h1>
          <p>Nieve, viento y visibilidad en cada sector de tu estación: cima, media ladera y base. Para hoy, para el fin de semana y hasta 14 días.</p>
        </div>
        <div class="mu-el__elige" role="search">
          <label class="mu-el__rotulo" for="elBusca">Elige tu estación</label>
          <label class="mu-el__combo" for="elBusca">${LUPA}
            <input id="elBusca" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false"
              aria-controls="elSugerencias" autocomplete="off" spellcheck="false" enterkeyhint="go"
              placeholder="Estación, valle, pueblo o sector" data-busca>
          </label>
          <ul class="mu-el__sug" id="elSugerencias" role="listbox" aria-label="Estaciones" hidden data-sug></ul>
          ${DIRECTAS ? `<ul class="mu-el__directas" aria-label="Estaciones">${enOrden(LISTA).map(e => `<li><button type="button" data-id="${e.id}" data-zona="${e.zona}">${esc(e.nombre)}</button></li>`).join('')}</ul>` : ''}
          <p class="mu-el__atajos">
            <span>Gratis y sin registro</span>
            ${DIRECTAS ? '' : '<button type="button" data-baja="#elLista">Ver todas las estaciones</button>'}
            <button type="button" data-baja="#elQue">Qué hay en COTA</button>
          </p>
        </div>
      </div>
      ${CRESTA}
      <span class="mu-el__desliza" aria-hidden="true"></span>
    </div>
    <section class="mu-el__que" id="elQue" aria-label="Qué hay en COTA" data-que></section>
    <section class="mu-el__prueba" aria-labelledby="elPrueba" data-prueba hidden></section>
    <div class="mu-el__in" id="elLista">
      <div class="mu-el__fondo" aria-hidden="true"><svg viewBox="0 0 1400 700" preserveAspectRatio="xMidYMid slice"><g>${curvas()}</g></svg></div>
      <div class="mu-el__intro">
        <h2 id="elTitulo2" data-titulo>Elige tu estación</h2>
      </div>
      <div class="mu-el__filtros" role="search">
        <label class="mu-el__busca">${LUPA}
          <span class="mu-oculto">Buscar estación</span>
          <input type="search" autocomplete="off" spellcheck="false" placeholder="Estación, valle, pueblo o sector" data-filtro>
        </label>
        <div class="mu-el__seg" role="group" aria-label="País" data-paises></div>
        <button class="mu-el__cerca" type="button" aria-pressed="false" data-cerca>${PUNTO} Más cerca de mí</button>
        <p class="mu-el__nota" aria-live="polite" data-nota></p>
      </div>
      <div data-lista></div>
      <p class="mu-el__pie">COTA hace su propia previsión: baja los modelos GFS, IFS e ICON-EU a la altitud real de cada cota y mide cada día cuánto acierta. Las cotas de cada tarjeta son la estación de remonte más baja y la más alta que usa COTA (IGN MDT05). Tu ubicación, si la pides, se usa sólo en este navegador para ordenar la lista y no se guarda.</p>
    </div>
    <button class="mu-el__fija" type="button" data-baja="#elLista" data-fija>Elige tu estación</button>`;
  document.body.append(dlg);
  const q = sel => dlg.querySelector(sel);
  const campo = q('[data-filtro]');
  combo(q('[data-busca]'), q('[data-sug]'));

  for (const caja of dlg.querySelectorAll('[data-lista], .mu-el__directas')) caja.addEventListener('click', ev => {
    const b = ev.target.closest('[data-id]');
    if (b) elige(b.dataset.id, b.dataset.zona, b.dataset.sector || null);
  });
  campo.addEventListener('input', () => { estado.texto = campo.value; pinta(); });
  campo.addEventListener('keydown', ev => {
    // Intro con un solo resultado: se elige sin ir al ratón.
    if (ev.key !== 'Enter') return;
    const l = filtradas();
    if (l.length === 1) elige(l[0].id, l[0].zona, l[0].sector);
  });
  q('[data-paises]').addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (b) { estado.pais = b.dataset.pais; pintaPaises(); pinta(); }
  });
  q('[data-cerca]').addEventListener('click', cercania);
  q('[data-cierra]').addEventListener('click', cierra);
  dlg.querySelectorAll('[data-baja]').forEach(b => b.addEventListener('click', () => {
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    q(b.dataset.baja).scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
    // El foco, con la página: si no, el tabulador seguiría donde estaba.
    if (b.dataset.baja === '#elLista') { const t = q('#elTitulo2'); t.tabIndex = -1; t.focus({ preventScroll: true }); }
  }));
  // Esc: la primera vez no cierra (hay que elegir).
  dlg.addEventListener('cancel', ev => { if (estado.primera) ev.preventDefault(); });
}

/** Sugerencias del buscador de la portada: todas las estaciones si no hay
 *  texto; si lo hay, primero las que empiezan por él, luego las que lo
 *  contienen (nombre, valle, pueblo, alias) y por último las que lo tienen
 *  en un sector, que abren ese sector. */
function sugerencias(texto) {
  const t = normal(texto);
  if (!t) return LISTA.map(e => ({ e, sector: null, peso: 0 }));
  const res = [];
  for (const e of LISTA) {
    if (e.claves.some(c => c.startsWith(t) || c.includes(' ' + t))) res.push({ e, sector: null, peso: 0 });
    else if (e.claves.some(c => c.includes(t))) res.push({ e, sector: null, peso: 1 });
    else {
      const s = e.sectores.find(([, n]) => normal(n).includes(t));
      if (s) res.push({ e, sector: s, peso: 2 });
    }
  }
  return res.sort((a, b) => a.peso - b.peso);
}

/** Resalta lo escrito dentro de un nombre (sin tildes al comparar). */
function resalta(nombre, texto) {
  const t = normal(texto), i = t ? normal(nombre).indexOf(t) : -1;
  if (i < 0) return esc(nombre);
  return `${esc(nombre.slice(0, i))}<mark>${esc(nombre.slice(i, i + t.length))}</mark>${esc(nombre.slice(i + t.length))}`;
}

/** El buscador de la portada: un combobox con su lista (patrón ARIA 1.2).
 *  Se abre al pulsar en él o al escribir; flechas para moverse, Intro para
 *  elegir, Esc para cerrar la lista. */
function combo(input, ul) {
  let items = [], activo = -1;
  const pon = k => {
    activo = k;
    ul.querySelectorAll('[role="option"]').forEach((li, j) => li.setAttribute('aria-selected', String(j === k)));
    const li = ul.querySelectorAll('[role="option"]')[k];
    if (li) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const cierraSug = () => { ul.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); activo = -1; };
  const abre = () => {
    items = sugerencias(input.value);
    // Sin resultados no se deja a nadie en una calle sin salida: las que hay.
    const nada = !items.length;
    if (nada) items = sugerencias('');
    const busca = nada ? '' : input.value;
    ul.innerHTML = (nada ? `<li class="mu-el__sugnada" role="presentation">COTA no tiene «${esc(input.value.trim())}». Tiene estas:</li>` : '') + items.map(({ e, sector }, k) => `
      <li role="option" id="elSug${k}" aria-selected="false" data-k="${k}">
        <span class="mu-el__sugnom">${resalta(e.nombre, sector ? '' : busca)}</span>
        <span class="mu-el__sugreg">${sector ? `Sector ${resalta(sector[1], busca)}` : resalta(e.region, busca)}</span>
        <span class="mu-el__sugpais">${esc(PAISES[e.pais] || '')}</span>
      </li>`).join('');
    ul.hidden = false; input.setAttribute('aria-expanded', 'true');
    pon(input.value.trim() && !nada ? 0 : -1);
  };
  const escoge = k => {
    const it = items[k];
    if (!it) return;
    cierraSug();
    input.value = it.sector ? `${it.e.nombre}, ${it.sector[1]}` : it.e.nombre;
    elige(it.e.id, it.e.zona, it.sector?.[0] || null);
  };
  input.addEventListener('input', abre);
  input.addEventListener('pointerdown', () => { if (ul.hidden) requestAnimationFrame(abre); });
  input.addEventListener('focus', () => {
    // En el teléfono el teclado tapa media pantalla: el buscador sube arriba.
    if (matchMedia('(max-width: 760px)').matches) {
      const y = input.getBoundingClientRect().top - 72;
      if (y > 0) dlg.scrollBy({ top: y, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  });
  input.addEventListener('keydown', ev => {
    const n = items.length;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (ul.hidden) abre(); else if (n) pon((activo + 1) % n); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (!ul.hidden && n) pon(activo <= 0 ? n - 1 : activo - 1); }
    else if (ev.key === 'Enter') { ev.preventDefault(); if (!ul.hidden) escoge(activo >= 0 ? activo : (n === 1 ? 0 : -1)); }
    else if (ev.key === 'Escape' && !ul.hidden) { ev.preventDefault(); ev.stopPropagation(); cierraSug(); }
  });
  // pointerdown en la lista: que el campo no pierda el foco antes del clic.
  ul.addEventListener('pointerdown', ev => ev.preventDefault());
  ul.addEventListener('click', ev => { const li = ev.target.closest('[role="option"]'); if (li) escoge(+li.dataset.k); });
  ul.addEventListener('pointermove', ev => { const li = ev.target.closest('[role="option"]'); if (li && +li.dataset.k !== activo) pon(+li.dataset.k); });
  input.addEventListener('blur', () => setTimeout(cierraSug, 0));
}

/** Las estaciones que pasan el filtro. Si el texto es de un sector, la
 *  entrada lleva ese sector para abrir su panel. */
function filtradas() {
  const t = normal(estado.texto);
  const res = [];
  for (const e of LISTA) {
    if (estado.pais !== 'todos' && e.pais !== estado.pais) continue;
    if (!t || e.claves.some(c => c.includes(t))) { res.push({ ...e, sector: null }); continue; }
    const s = e.sectores.find(([, n]) => normal(n).includes(t));
    if (s) res.push({ ...e, sector: s[0], nombreSector: s[1] });
  }
  return res;
}

function tarjeta(e, i, mia) {
  const dist = estado.yo ? `<span class="mu-el-est__dist">a ${miles(Math.round(km(estado.yo, e)))} km</span>` : '';
  const tuya = mia?.id === e.id ? '<span class="mu-el-est__tuya">Tu estación</span>' : '';
  const chips = e.tiene.filter(s => SECCION[s]).map(s => `<span>${SECCION[s]}</span>`).join('');
  const sectores = e.sector
    ? `Sector ${esc(e.nombreSector)}.`
    : `${e.sectores.length} ${e.sectores.length === 1 ? 'sector' : 'sectores'}: ${esc(lista(e.sectores.map(([, n]) => n)))}.`;
  return `<li><button class="mu-el-est" type="button" data-id="${e.id}" data-zona="${e.zona}" ${e.sector ? `data-sector="${e.sector}"` : ''}
      style="--i:${i}" ${mia?.id === e.id ? 'aria-current="true"' : ''}>
    ${dist}${tuya}
    <span class="mu-el-est__region">${esc(e.region)}</span>
    <span class="mu-el-est__nombre">${esc(e.nombre)}</span>
    ${perfil(e.cotas)}
    <span class="mu-el-est__sectores">${sectores}</span>
    <span class="mu-el-est__pie"><span class="mu-el-est__chips">${chips || '<span>Previsión por sector</span>'}</span>
      <span class="mu-el-est__ir" aria-hidden="true">${FLECHA}</span></span>
  </button></li>`;
}

function pinta() {
  const res = filtradas(), mia = miEstacion();
  const caja = dlg.querySelector('[data-lista]');
  let html = '', i = 0;
  if (estado.yo) {
    res.sort((a, b) => km(estado.yo, a) - km(estado.yo, b));
    html = `<section class="mu-el__zona"><div class="mu-el__zcab"><h2>Por cercanía</h2></div>
      <ul class="mu-el__rejilla">${res.map(e => tarjeta(e, i++, mia)).join('')}</ul></section>`;
  } else {
    for (const [zid, z] of Object.entries(ZONAS_GEO)) {
      const deZona = res.filter(e => e.zonaGeo === zid).sort((a, b) => a.lon - b.lon);
      if (!deZona.length) continue;
      html += `<section class="mu-el__zona" aria-labelledby="elz-${zid}"><div class="mu-el__zcab"><h2 id="elz-${zid}">${z.nombre}</h2><span class="mu-el__etq">${PAISES[z.pais]}</span></div>
        <ul class="mu-el__rejilla">${deZona.map(e => tarjeta(e, i++, mia)).join('')}</ul></section>`;
    }
  }
  caja.innerHTML = res.length ? html
    : `<p class="mu-el__vacio">Ninguna estación coincide con «${esc(estado.texto.trim())}». Prueba con el valle o un pueblo cercano.</p>`;
  if (!estado.yo) dlg.querySelector('[data-nota]').textContent = estado.texto.trim() ? `${res.length} de ${LISTA.length} estaciones` : '';
}

function pintaPaises() {
  const n = id => LISTA.filter(e => id === 'todos' || e.pais === id).length;
  // Con un solo país no hay nada que filtrar.
  const paises = Object.keys(PAISES).filter(p => n(p));
  dlg.querySelector('[data-paises]').innerHTML = paises.length < 2 ? '' : [['todos', 'Todas'], ...paises.map(p => [p, PAISES[p]])]
    .map(([id, nombre]) => `<button type="button" data-pais="${id}" aria-pressed="${estado.pais === id}">${nombre} <small>${n(id)}</small></button>`).join('');
}

function cercania() {
  const boton = dlg.querySelector('[data-cerca]'), nota = dlg.querySelector('[data-nota]');
  if (estado.yo) { estado.yo = null; boton.setAttribute('aria-pressed', 'false'); nota.textContent = ''; pinta(); return; }
  if (!navigator.geolocation) { nota.textContent = 'Este navegador no da la ubicación.'; return; }
  nota.textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    p => {
      estado.yo = { lat: p.coords.latitude, lon: p.coords.longitude };
      boton.setAttribute('aria-pressed', 'true');
      nota.textContent = 'Distancia en línea recta desde donde estás.';
      pinta();
    },
    () => { nota.textContent = 'No se ha podido saber dónde estás. Busca la estación por su nombre o su valle.'; },
    { timeout: 8000, maximumAge: 600000 });
}

/** Elegir: se guarda y se va a la portada de esa estación. Si ya se está en
 *  ella, sólo se cierra. */
function elige(id, zona, sector) {
  const antes = miEstacion()?.id;
  const ok = guardaMiEstacion(id, zona);
  try {
    sessionStorage.setItem('cota.aviso', ok ? (antes !== id ? 'guardada' : '') : 'sin-memoria');
  } catch { /* sin almacenamiento */ }
  const fija = estacionDePagina();
  const enSuPortada = !sector && document.getElementById('hero')
    && (fija ? fija.id === id : estacionActual().id === id && id === PILOTO);
  if (enSuPortada) { cierra(); avisoGuardada(); return; }
  location.href = urlEstacion(id, zona, sector);
}

export function abreEleccion({ primera = false } = {}) {
  if (!dlg) crea();
  estado.primera = primera; estado.texto = '';
  dlg.classList.toggle('is-primera', primera);
  dlg.setAttribute('aria-labelledby', primera ? 'elTitulo' : 'elTitulo2');
  dlg.querySelector('[data-cierra]').hidden = primera;
  dlg.querySelector('[data-titulo]').textContent = primera ? 'Elige tu estación' : 'Cambiar de estación';
  const que = dlg.querySelector('[data-que]');
  que.innerHTML = primera ? funciones() : '';
  if (primera) { aparece(que); demos(que); prueba(dlg.querySelector('[data-prueba]')); botonFijo(); }
  const campo = dlg.querySelector('[data-filtro]');
  const busca = dlg.querySelector('[data-busca]');
  campo.value = ''; busca.value = '';
  dlg.querySelector('[data-sug]').hidden = true;
  busca.setAttribute('aria-expanded', 'false');
  pintaPaises(); pinta();
  dlg.showModal();
  dlg.scrollTop = 0;
  delete document.documentElement.dataset.eleccion;
  // En el teléfono no se abre el teclado solo: taparía la lista.
  // La primera vez, el buscador de la portada (sin abrir el desplegable:
  // eso lo hace quien escribe o pulsa en él).
  if (matchMedia('(hover: hover)').matches) (primera ? busca : campo).focus({ preventScroll: true });
  else {
    const titulo = dlg.querySelector(primera ? '#elTitulo' : '#elTitulo2');
    titulo.tabIndex = -1;
    titulo.focus({ preventScroll: true });
  }
}

/** Cada funcionalidad, y luego la lista, entra al llegar a ella (dentro del
 *  diálogo, que es el que hace scroll), una sola vez. Sin
 *  IntersectionObserver o con movimiento reducido, se ve todo desde el
 *  principio. */
function aparece(cont) {
  const els = [...cont.querySelectorAll('.mu-el__func'), dlg.querySelector('#elLista')];
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    els.forEach(e => e.classList.add('is-vista')); return;
  }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('is-vista'); io.unobserve(e.target); }
  }), { root: dlg, threshold: 0.18 });
  els.forEach(e => io.observe(e));
}

function cierra() {
  dlg.classList.add('is-saliendo');
  setTimeout(() => {
    dlg.close(); dlg.classList.remove('is-saliendo');
    document.dispatchEvent(new Event('cota:eleccion-cerrada'));   // publicidad.js espera a esto
  }, 240);
}

/** Aviso tras elegir (también en la página a la que se llega). */
export function avisoGuardada() {
  let que = null;
  try { que = sessionStorage.getItem('cota.aviso'); sessionStorage.removeItem('cota.aviso'); } catch { return; }
  if (!que) return;
  const est = estacionActual();
  const nombre = est.zonas[est.zona].nombre;
  const texto = que === 'guardada' ? `${nombre} es ahora tu estación en este navegador.`
    : `Este navegador no deja guardar la estación: COTA la pedirá otra vez en la próxima visita.`;
  const av = document.createElement('div');
  av.className = 'mu-el-aviso'; av.setAttribute('role', 'status');
  av.innerHTML = `<span>${esc(texto)}</span><button type="button">Cambiar</button>`;
  av.querySelector('button').addEventListener('click', () => { av.remove(); abreEleccion(); });
  document.body.append(av);
  requestAnimationFrame(() => av.classList.add('is-visible'));
  setTimeout(() => { av.classList.remove('is-visible'); setTimeout(() => av.remove(), 300); }, 6000);
}
