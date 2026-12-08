/* COTA · interfaz.
 *
 * Sólo pinta. Todo lo que muestra viene ya derivado de meteo.js, de modo que
 * una ficha nunca puede contradecir al mapa: leen el mismo objeto.
 */

import { CATEGORIAS, estacionActual } from './datos.js';
import { pastilla, iconoEstado, ETQ, puntos } from './parte.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mayus = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
// es-ES no agrupa los números de cuatro cifras: el punto de las altitudes se pone a mano.
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/* ----------------------------------------------------- teclado y pestañas */

/** Pestañas de día (El día en la estación y Tu plan del día). Sólo la
 *  pestaña elegida entra en el orden de tabulación; las demás se alcanzan
 *  con las flechas, como pide el patrón de pestañas de WAI-ARIA. */
export function pestanasDia(prefijo, dias, fecha) {
  return `<div class="pv-dias" role="tablist" aria-label="Día">
    ${dias.map(d => `<button type="button" role="tab" id="${prefijo}-dia-${d.fecha}" data-fecha="${d.fecha}"
      aria-selected="${d.fecha === fecha}" aria-controls="${prefijo}-panel"
      tabindex="${d.fecha === fecha ? 0 : -1}">${esc(d.corto)}</button>`).join('')}
  </div>`;
}

/** Flechas en pestañas (izquierda y derecha) y en grupos de opción (las
 *  cuatro), con Inicio y Fin. La selección sigue al foco: se enfoca la
 *  opción nueva y se pulsa, y el repintado devuelve el foco a ella. */
export function teclasDeGrupo(raiz) {
  raiz.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const b = e.target.closest?.('[role="tab"], [role="radio"]');
    const grupo = b?.closest('[role="tablist"], [role="radiogroup"]');
    if (!grupo) return;
    const pestanas = grupo.getAttribute('role') === 'tablist';
    const pasos = pestanas ? { ArrowRight: 1, ArrowLeft: -1 }
                           : { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const items = [...grupo.querySelectorAll('[role="tab"], [role="radio"]')].filter(x => !x.disabled);
    const k = items.indexOf(b);
    let j = null;
    if (e.key in pasos) j = (k + pasos[e.key] + items.length) % items.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = items.length - 1;
    if (j == null || j === k) return;
    e.preventDefault();
    items[j].focus();
    items[j].click();
  });
}

/* ---------------------------------------------------------------- iconos */

/** Icono que corresponde a una cota: manda lo que tapa la vista. */
export function iconoCota(c, esNoche) {
  if (c.tipoPrecip === 'nieve') return 'nevada';
  if (c.tipoPrecip === 'aguanieve') return 'aguanieve';
  if (c.tipoPrecip === 'lluvia') return 'lluvia';
  if (c.enNube) return 'niebla';
  const id = c.cielo.id;
  if (esNoche) return id === 'despejado' ? 'noche' : (id === 'poco' ? 'noche-poco' : id);
  return id;
}

export function iconoSector(sector, esNoche) {
  const { alta, media, baja } = sector.cotas;
  if (alta.tipoPrecip === 'nieve' || media.tipoPrecip === 'nieve') return 'nevada';
  if (baja.tipoPrecip === 'lluvia') return 'lluvia';
  if (sector.niebla && alta.enNube) return 'niebla';
  return iconoCota(alta, esNoche);
}

/* --------------------------------------------------------------- frases */

/** El tiempo de una cota en tres o cuatro palabras, como lo diría alguien
 *  que está mirando por la ventana. */
export function fraseCota(c, esNoche) {
  if (c.tipoPrecip === 'nieve') {
    return c.intensidadPrecip > 0.5 ? 'nevando fuerte'
         : c.intensidadPrecip > 0.2 ? 'nevando' : 'nieve débil';
  }
  if (c.tipoPrecip === 'lluvia') return c.intensidadPrecip > 0.4 ? 'lluvia' : 'llovizna';
  if (c.tipoPrecip === 'aguanieve') return 'aguanieve';
  if (c.enNube) {
    return (c.visibilidad ?? 9999) < 400 ? 'niebla densa'
         : (c.visibilidad ?? 9999) < 1200 ? 'niebla' : 'niebla parcial';
  }
  const v = c.visibilidadCat;
  switch (c.cielo.id) {
    case 'despejado':
      if (esNoche) return 'despejado';
      return 'sol, despejado';
    case 'poco': return esNoche ? 'casi despejado' : 'sol, poca nube';
    case 'intervalos': return 'intervalos nubosos';
    case 'nuboso': return v.nivel <= 2 ? 'nuboso, visibilidad media' : 'nuboso';
    case 'cubierto': return v.nivel <= 1 ? 'cubierto, mala visibilidad' : 'cubierto';
    default: return 'sin dato';
  }
}

export function sello(origen) {
  const c = CATEGORIAS[origen] || CATEGORIAS.estimado;
  return `<span style="color:${c.color};font-weight:800">${c.etiqueta}</span>`;
}

/* ---------------------------------------------- estado del dato (píldora) */

export function pintaEstado(el, doc, cuando, vieja = false) {
  const demo = doc?.origen === 'demo';
  el.className = 'mu-estado' + (demo ? ' mu-estado--demo' : vieja || !doc ? ' mu-estado--vieja' : '');
  el.innerHTML = `<div class="mu-estado__t"><i></i>${
    demo ? 'Escenario simulado' : !doc ? 'Sin previsión' : vieja ? 'Sin actualizar' : 'Previsión'}</div>
    <div class="mu-estado__s">${esc(cuando)}</div>`;
}

/* ------------------------------------------------- resúmenes sobre mapa */

/** Los dominios se solapan de verdad en pantalla (Baciver cae sobre
 *  Baqueira), así que las etiquetas hay que separarlas. */
function coloca(sectores, pano, ancho) {
  const minGap = Math.min(27, (230 / Math.max(360, ancho)) * 100);
  const pos = sectores.map(s => ({ id: s.id, x: (s.cx / pano.ancho) * 100 }));
  pos.sort((a, b) => a.x - b.x);
  // Con cinco sectores apilados (Sierra Nevada) cuatro vueltas no bastaban.
  const vueltas = pos.length > 4 ? 40 : 4;
  for (let k = 0; k < vueltas; k++) {
    for (let i = 1; i < pos.length; i++) {
      const falta = minGap - (pos[i].x - pos[i - 1].x);
      if (falta > 0) { pos[i - 1].x -= falta / 2; pos[i].x += falta / 2; }
    }
    const m = minGap / 2 + 2;
    for (const p of pos) p.x = Math.max(m, Math.min(100 - m, p.x));
  }
  return Object.fromEntries(pos.map(p => [p.id, p.x]));
}

/* Iconos lineales del libro de marca (§05 Iconografía: trazo 1,65 y
 * currentColor), copiados tal cual. El libro no tiene luna: de noche se
 * usa una propia con el mismo trazo (abajo) hasta que el libro la incluya. */
const LINEAL = {
  despejado: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M2 12h2m16 0h2M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/>',
  poco: '<path d="M4 7V4m4 3H5m-1.8-3.8 1.9 1.9"/><path d="M8.5 11a4 4 0 0 1 6-4.5"/><path d="M8 20h10a4 4 0 0 0 .3-8 5.9 5.9 0 0 0-11.4.9A3.6 3.6 0 0 0 8 20Z"/>',
  nuboso: '<path d="M6 19h12a4 4 0 0 0 .2-8 6.5 6.5 0 0 0-12.7 1A3.5 3.5 0 0 0 6 19Z"/>',
  cubierto: '<path d="M4 18h15a3 3 0 0 0 .3-6 6 6 0 0 0-10.9-3.6 5 5 0 0 0-4.4 9.6Z"/><path d="M7 6.5a6 6 0 0 1 9-1"/>',
  niebla: '<path d="M5 11h14a3.4 3.4 0 0 0-1-6.5 6 6 0 0 0-10.5.4A3.5 3.5 0 0 0 5 11ZM3 15h18M5 19h14M8 23h8"/>',
  nieve: '<path d="M12 2v20M4 7l16 10M4 17 20 7M9 4l3 3 3-3M9 20l3-3 3 3M3.7 10 8 9l-1-4M20.3 14 16 15l1 4M3.7 14 8 15l-1 4M20.3 10 16 9l1-4"/>',
  lluvia: '<path d="M5 15h14a4 4 0 0 0 .2-8 5.8 5.8 0 0 0-11-1A4.5 4.5 0 0 0 5 15Z"/><path d="m8 18-1 3m6-3-1 3m6-3-1 3"/>',
  aguanieve: '<path d="M5 14h14a3.5 3.5 0 0 0 0-7A6 6 0 0 0 8 7a4 4 0 0 0-3 7Z"/><path d="m7 17-1 3m6-3v4m-2-2h4m5-2-1 3"/>',
  // Para el parte de la estación (§05: wind, snow, visibility, avalanche, contour).
  viento: '<path d="M3 8h12a3 3 0 1 0-3-3M2 12h18a3 3 0 1 1-3 3M4 17h9a3 3 0 1 1-3 3"/>',
  visibilidad: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  // Más iconos del libro (§05), copiados tal cual: i-gust, i-snow-showers,
  // i-droplet y los remontes por tipo (i-lift-chair, -gondola, -tbar, -carpet).
  racha: '<path d="M2 7h14a3 3 0 1 0-3-3M3 12h19M7 17h13a3 3 0 1 1-3 3"/><path d="m3 12 3-2m-3 2 3 2"/>',
  nevada: '<path d="M5 15h14a3.7 3.7 0 0 0 0-7.4A5.5 5.5 0 0 0 8.7 7 4 4 0 0 0 5 15Z"/><path d="M8 18v4m-2-2h4m6-2v4m-2-2h4"/>',
  gota: '<path d="M12 2S5 10.5 5 15a7 7 0 0 0 14 0c0-4.5-7-13-7-13Z"/>',
  'r-silla': '<path d="M1 3h22M12 3v8M6 12h12v4H6zM6 16v3m12-3v3M4 19h16"/>',
  'r-cabina': '<path d="M2 5h20M12 5v4"/><path d="M6 10h12l2 9H4l2-9Z"/><path d="M8 10v5m8-5v5M5 16h14"/>',
  'r-arrastre': '<path d="M1 3h22M12 3v12m-6 0h12m-10 0v4m8-4v4"/>',
  'r-cinta': '<path d="M2 10h20v8H2z"/><path d="M6 10v8m4-8v8m4-8v8m4-8v8"/><path d="m5 4 4 0m-2-2 2 2-2 2"/>',
  // La luna NO está en el libro. Dibujada con su trazo (1,65, currentColor)
  // para que de noche el icono sea de la misma familia; antes salía uno de
  // color, relleno, que no casaba con los demás. A cambiar por la del libro
  // el día que la incluya.
  noche: '<path d="M20.4 14.3A8.4 8.4 0 1 1 9.7 3.6a6.6 6.6 0 0 0 10.7 10.7Z"/>',
  'noche-poco': '<path d="M11.6 2.4a4.4 4.4 0 0 0 4.6 6.3 4.3 4.3 0 0 1-1 .9M11.6 2.4A4.4 4.4 0 0 0 8.3 8"/><path d="M8 20h10a4 4 0 0 0 .3-8 5.9 5.9 0 0 0-11.4.9A3.6 3.6 0 0 0 8 20Z"/>',
  aludes: '<path d="m2 21 8-16 5 9 3-5 4 12Z"/><path d="m10 11 2 2-1 2 3 2"/><path d="m8 20 2-2 2 2"/>',
  relieve: '<path d="M2 19c5 0 6-9 10-9s5 9 10 9M2 15c5 0 6-9 10-9s5 9 10 9M2 11c5 0 6-9 10-9s5 9 10 9"/>',
};
LINEAL.intervalos = LINEAL.poco;

export function iconoLineal(id, tam) {
  const f = LINEAL[id] || LINEAL.nuboso;
  return `<svg class="ico" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${f}</svg>`;
}

/* Componente «etiqueta de mapa + métrica» del libro (web-float y la
 * etiqueta del mapa móvil): caja clara con el nombre del sector, la
 * naturaleza del dato, la temperatura y la altitud de la cota alta, y un
 * palito hasta el punto exacto de esa cota sobre el relieve. */
/** Línea de apertura del parte en un resumen de sector: estado con su
 *  símbolo y las pistas abiertas (con los remontes además la caja se
 *  ensanchaba hasta pisar a la de al lado; están en el panel). Sólo con parte vigente (o la demostración); sin él
 *  no se añade nada: el «sin datos» ya lo dice el panel. */
function lineaParte(ps) {
  if (!ps?.vig?.apertura) return '';
  return `<span class="mu-res__parte">${pastilla(ps.estado)}
    <span>${ps.pistas.abiertos}/${ps.pistas.total} pistas</span></span>`;
}

/* La tarjeta de un sector, para leerla de un vistazo (2026-11-16). Cuatro
 * cosas y nada más, siempre en el mismo sitio:
 *   1. cielo y temperatura arriba y en la base (el tiempo cambia con la cota);
 *   2. qué hace: el titular del sector («Nevada débil», «Niebla abajo, sol
 *      arriba»);
 *   3. lo que condiciona el esquí, si hay algo, con su icono («Viento
 *      fuerte»); si no hay nada, no se pone nada;
 *   4. dos o tres cifras: rachas arriba, visibilidad y lo que cae.
 * La misma para la caja sobre la montaña y para la del teléfono. `pega`:
 * { id, texto } de prevision.js → factor(valoraSector), o null. */
const ICONO_PEGA = { viento: 'racha', ojo: 'visibilidad', nieve: 'nieve', gota: 'gota', termo: 'nieve' };
const grados = t => (t == null ? '—' : `${Math.round(t)}°`.replace('-', '−'));
const coma = (v, d = 1) => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');

function cuerpoTarjeta(sec, luz, pega) {
  const a = sec.cotas.alta, b = sec.cotas.baja;
  const racha = a.rachas ?? a.viento;
  const cae = a.tipoPrecip === 'nieve' ? ['nieve', `${coma(a.nieve ?? 0)} cm/h`, 'Nieve nueva por hora, en cota alta']
    : a.tipoPrecip === 'ninguna' ? null
    : ['gota', `${coma(a.precipitacion ?? 0)} mm/h`, a.tipoPrecip === 'aguanieve' ? 'Aguanieve, en cota alta' : 'Lluvia, en cota alta'];
  const dato = (ico, txt, titulo) => `<span class="mu-tj__dato" title="${esc(titulo)}">${iconoLineal(ico, 13)}<span class="mu-oculto">${esc(titulo)}: </span>${txt}</span>`;
  return `<span class="mu-tj__temp">${iconoLineal(iconoSector(sec, luz.esNoche), 22)}
      <b>${grados(a.temperatura)}</b><small>arriba</small>
      <span class="mu-tj__base"><b>${grados(b.temperatura)}</b><small>base</small></span></span>
    <span class="mu-tj__que">${esc(sec.titular)}</span>
    ${pega && pega.id !== 'nada' ? `<span class="mu-tj__pega">${iconoLineal(ICONO_PEGA[pega.id] || 'viento', 13)}${esc(pega.texto)}</span>` : ''}
    <span class="mu-tj__datos">
      ${racha == null ? '' : dato('racha', `<b>${Math.round(racha)}</b> km/h`, 'Rachas de viento en cota alta')}
      ${dato('visibilidad', esc(a.visibilidadCat.texto), 'Visibilidad en cota alta')}
      ${cae ? dato(cae[0], cae[1], cae[2]) : ''}
    </span>`;
}

export function pintaResumenes(cont, pano, estado, luz, sel, parte = null, pegas = null) {
  const xs = coloca(pano.sectores, pano, cont.clientWidth);
  const demo = estado.origen === 'demo';
  // Todo lo de la portada es previsión: sólo se rotula lo que no lo es.
  const natur = demo ? '<span class="mu-natur mu-natur--sim">Simulado</span>' : '';
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id];
    if (!sec) return '';
    // La caja es un botón: abre el panel del sector, como la montaña.
    return `<div class="mu-res" data-sector="${s.id}" data-sel="${sel === s.id ? 'si' : 'no'}"
      style="left:${xs[s.id].toFixed(2)}%">
      <button type="button" class="mu-res__caja mu-tj" data-sector="${s.id}" aria-expanded="${sel === s.id}"
        aria-controls="panelSector">
        <span class="mu-res__cab"><span class="mu-res__nom" translate="no">${esc(s.nombre)}</span>${natur}</span>
        ${cuerpoTarjeta(sec, luz, pegas?.[s.id])}
        ${lineaParte(parte?.[s.id])}
      </button>
      <i class="mu-res__palito" aria-hidden="true" hidden></i>
    </div>`;
  }).join('');
  ponPalitos(cont, pano);
}

/** En pantalla estrecha los resúmenes no caben sobre el cielo sin pisarse:
 *  van debajo de la montaña, en una rejilla de dos por dos. La misma tarjeta
 *  y el mismo comportamiento que el mapa: pulsar abre el sector. */
export function pintaChipsSector(cont, pano, estado, luz, sel, parte = null, pegas = null) {
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id];
    if (!sec) return '';
    return `<button type="button" class="mu-chip-sec mu-tj" data-sector="${s.id}" aria-expanded="${sel === s.id}"
      aria-controls="panelSector">
      <span class="mu-chip-sec__nom" translate="no">${esc(s.nombre)}</span>
      ${cuerpoTarjeta(sec, luz, pegas?.[s.id])}
      ${parte?.[s.id]?.vig?.apertura ? `<span class="mu-chip-sec__parte mu-estado-txt--${parte[s.id].estado}">${iconoEstado(parte[s.id].estado, 13)}${ETQ[parte[s.id].estado]}, ${parte[s.id].remontes.abiertos}/${parte[s.id].remontes.total} rem.</span>` : ''}
    </button>`;
  }).join('');
}

/** Cada palito sale del pie de la caja y acaba en la cota alta del sector
 *  (la que da la temperatura). Si la caja ya tapa ese punto, no hay palito. */
export function ponPalitos(cont, pano, intentos = 3) {
  const W = cont.clientWidth;
  // Recién cargada la página la capa aún puede no tener ancho: se reintenta
  // en los fotogramas siguientes (en el móvil va oculta y se deja estar).
  if (!W) { if (intentos > 0) requestAnimationFrame(() => ponPalitos(cont, pano, intentos - 1)); return; }
  // Por debajo de 1.000 px la escena se recorre de lado y deja de medir lo
  // que la capa de encima: el palito apuntaría a otro sitio.
  const ajustada = document.getElementById('escenaWrap')?.dataset.modo !== 'recorrer';
  const H = W * pano.alto / pano.ancho;            // la escena guarda la proporción del panorama
  const top = cont.offsetTop;
  // Primero se mide todo y luego se escribe: medir después de cada escritura
  // obligaba al navegador a maquetar la página una vez por sector.
  const medidas = [...cont.children].map(el => {
    const s = pano.sectores.find(x => x.id === el.dataset.sector);
    const p = s?.cotas?.alta?.p;
    const palito = el.querySelector('.mu-res__palito');
    if (!p || !palito) return null;
    const bx = parseFloat(el.style.left) / 100 * W;
    const by = el.querySelector('.mu-res__caja').offsetHeight;
    return { palito, dx: p[0] / pano.ancho * W - bx, dy: p[1] / pano.alto * H - top - by };
  });
  for (const m of medidas) {
    if (!m) continue;
    const { palito, dx, dy } = m;
    palito.hidden = !ajustada || dy < 8;
    if (palito.hidden) continue;
    palito.style.height = `${Math.hypot(dx, dy).toFixed(1)}px`;
    palito.style.transform = `rotate(${(-Math.atan2(dx, dy) * 180 / Math.PI).toFixed(2)}deg)`;
  }
}

/* ----------------------------------------------------------------- panel */

export function pintaPanel(panel, sec, pano, operativa, luz) {
  const s = pano.sectores.find(x => x.id === sec.id);
  const op = operativa[sec.id] || {};
  const fila = (nivel, etq) => {
    const c = sec.cotas[nivel];
    const t = [fraseCota(c, luz.esNoche),
               `visibilidad ${c.visibilidadCat.texto.toLowerCase()}`,
               `${c.viento_cat.texto.toLowerCase()}, ${Math.round(c.viento ?? 0)} km/h con rachas de ${Math.round(c.rachas ?? 0)}`];
    if (c.sensacion != null && c.temperatura - c.sensacion >= 1) t.push(`sensación térmica ${Math.round(c.sensacion)}° por el viento`);
    return `<div class="mu-cota">
      <div><div class="mu-cota__n">${etq}</div><div class="mu-cota__m">${miles(c.m)} m</div></div>
      <div><div class="mu-cota__d">${esc(t.map(mayus).join('. '))}.</div>
           <div class="mu-cota__ref">${esc(c.ref)}</div></div>
      <div class="mu-cota__t">${c.temperatura == null ? '—' : Math.round(c.temperatura) + '°'}</div>
    </div>`;
  };
  // Sección de la página (no ventana): cabecera de capítulo como «El día» y,
  // en pantalla ancha, dos columnas: el tiempo por cota a la izquierda; el
  // parte, las pistas y los remontes a la derecha.
  panel.innerHTML = `
    <header class="mu-cap mu-sector__cab">
      <p class="mu-cap__kick">Sector</p>
      <h2 class="mu-cap__tit" id="panelTitulo"><span class="mu-panel__ico">${iconoLineal(iconoSector(sec, luz.esNoche), 34)}</span><span translate="no">${esc(s.nombre)}</span></h2>
      <p class="mu-cap__ent">${esc(mayus(sec.titular))}</p>
      <button class="mu-cerrar" type="button" id="cerrarPanel" aria-label="Cerrar el sector">×</button>
    </header>
    <div class="mu-sector__cols">
    <div class="mu-sector__a">
    ${fila('alta', 'Alta')}${fila('media', 'Media')}${fila('baja', 'Base')}
    ${op.parte?.sensores?.length ? '' : `<div class="mu-cota">
      <div><div class="mu-cota__n">Nieve</div></div>
      <div class="mu-cota__d">${
        // Con parte, la nieve acumulada del sector va en el bloque del parte
        // (parteSector). Sin él: escenario de demostración, observación o
        // estimación; la nieve acumulada medida sale en «El día».
        op.espesorCm != null ? `<b>${op.espesorCm} cm</b>${op.estadoNieve ? `, ${esc(op.estadoNieve)}` : ''} <span class="mu-natur mu-natur--sim">Simulado</span>`
          : op.estadoNieveOrigen === 'observado' ? `<b>${esc(mayus(op.estadoNieve))}</b> <span class="mu-natur mu-natur--obs">Observado</span>`
          : op.estadoNieve ? `<b>${esc(mayus(op.estadoNieve))}</b> <span class="mu-natur mu-natur--est">Estimado</span>`
          : '<span class="mu-sindato">Sin dato</span>'}</div>
      <div></div>
    </div>`}
    <div class="mu-cota" style="grid-template-columns:1fr">
      <div class="mu-cota__d">
        ${sec.inversion ? '<b>Inversión térmica:</b> hace más frío abajo que arriba. ' : ''}
        ${sec.capaBaja ? `Capa de nube baja estimada entre <b>${sec.capaBaja.base} m</b> y <b>${sec.capaBaja.techo} m</b>. ` : 'Sin capa de nube baja. '}
        ${sec.cotaNieve != null ? `Cota de nieve estimada en <b>${miles(sec.cotaNieve)} m</b> (isocero a ${miles(sec.congelacion)} m).` : ''}
      </div>
    </div>
    </div>
    <div class="mu-sector__b">
    ${op.parte?.sensores?.length ? parteSector(op.parte) : ''}
    ${inventario(s, pano, op)}
    </div>
    </div>`;
  enlazaInventario(panel);
  panel.hidden = false;
}

/* ------------------------------------------------- el parte en el panel */

const natParte = ps => ps.vig.demo
  ? '<span class="mu-natur mu-natur--sim">Demo</span>'
  : '<span class="mu-natur mu-natur--obs">Parte</span>';

const RIESGO = ['', 'débil', 'limitado', 'notable', 'fuerte', 'muy fuerte'];

/** Lo que la estación dice de cada sector, con la misma división que su
 *  web, que se lee de un vistazo: «Parte de viento» (viento, dirección,
 *  visibilidad) y «Parte de nieve» (tipo, nieve acumulada, nieve nueva,
 *  relieve). Las escalas de cinco puntos acompañan a la palabra. Va aparte
 *  de la previsión de arriba: es otra fuente, con su hora. Baqueira tiene
 *  dos sensores (1800 y 2500): un bloque por sensor. */
function parteSector(ps) {
  const cm = v => (v == null ? '—' : `${Math.round(v)} cm`);
  const grado = v => (v ? `${puntos(v, 'grado')}${esc(v)}` : '—');
  const fila = (etq, valor) => `<div><dt>${etq}</dt><dd>${valor}</dd></div>`;
  const bloque = (sen, conNombre) => {
    const n = sen.nieve || {};
    const temp = sen.temperatura == null ? '' : `<b class="mu-parte__t">${`${Math.round(sen.temperatura)}°`.replace('-', '−')}</b>`;
    return `<div class="mu-parte__sensor">
      ${conNombre || temp ? `<div class="mu-parte__quien"><span>${conNombre ? esc(sen.sensor) : ''}</span>${temp}</div>` : ''}
      <div class="mu-parte__cols">
        <div class="mu-parte__col">
          <h4>${iconoLineal('viento', 15)}Parte de viento</h4>
          <dl>
            ${fila('Viento', sen.viento ? `${puntos(sen.viento, 'viento')}${esc(sen.viento)}` : '—')}
            ${fila('Dirección', sen.viento_dir ? esc(sen.viento_dir) : '—')}
            ${fila('Visibilidad', grado(sen.visibilidad))}
          </dl>
        </div>
        <div class="mu-parte__col">
          <h4>${iconoLineal('nieve', 15)}Parte de nieve</h4>
          <dl>
            ${fila('Tipo', sen.nieve?.tipo ? esc(sen.nieve.tipo) : '—')}
            ${fila('Nieve acumulada', cm(n.espesor_cm))}
            ${fila('Nieve nueva', cm(n.nueva_cm))}
            ${fila('Relieve', grado(sen.relieve))}
          </dl>
        </div>
      </div>
      ${sen.riesgo_aludes ? `<div class="mu-parte__aludes">${iconoLineal('aludes', 15)}Riesgo de aludes <b>${sen.riesgo_aludes}</b> (${RIESGO[sen.riesgo_aludes]}), según el parte</div>` : ''}
    </div>`;
  };
  const lista = ps.sensores;
  const avisos = lista.flatMap(x => x.avisos || []);
  const quien = ps.vig.demo ? 'Demostración, valores inventados' : `${lista.map(x => esc(x.sensor)).join(' y ')}, ${esc(ps.vig.hora)}`;
  return `<section class="mu-parte" aria-label="Parte de la estación">
    <div class="mu-parte__cab"><h3>Según la estación</h3>${natParte(ps)}</div>
    ${lista.map(x => bloque(x, lista.length > 1)).join('')}
    <p class="mu-cota__ref">${quien}. Relieve: cómo se distingue el terreno (con luz plana, poco).${
      avisos.length ? ` Aviso: ${esc(avisos.join('; '))}.` : ''}</p>
  </section>`;
}

/* ------------------------------------------------- pistas y remontes */

// Dificultad de OSM con la escala europea (ruta.js → GUSTO): easy es azul.
const DIF = { novice: 'Verde', easy: 'Azul', intermediate: 'Roja',
              advanced: 'Negra', expert: 'Negra, muy difícil', freeride: 'Itinerario',
              nordic: 'Fondo' };
const ORDEN_DIF = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'];
const COLOR_DIF = { novice: 'verde', easy: 'azul', intermediate: 'roja',
                    advanced: 'negra', expert: 'negra', freeride: 'itinerario' };
// La marca de dificultad lleva forma además de color, como en el parte de la
// estación y en los carteles: círculo verde, cuadrado azul, rombo rojo y
// negro. Así no depende sólo del color (libro, cap. 9).
const FORMA_DIF = { novice: 'circulo', easy: 'cuadrado', intermediate: 'rombo', advanced: 'rombo', expert: 'rombo', freeride: 'rombo' };
const marcaDif = d => `<i class="mu-inv__dif mu-inv__dif--${FORMA_DIF[d] || 'circulo'} mu-dif__t--${COLOR_DIF[d] || 'sin'}" aria-hidden="true"></i>`;

const GRUPOS = [['pista', 'Pistas'], ['remonte', 'Remontes'], ['acceso', 'Accesos'], ['aparcamiento', 'Parkings']];
const PALABRA = {
  estado: { abierto: 'Abierto', cerrado: 'Cerrado', espera: 'En espera', sin_datos: 'Sin datos' },
  pisado: { pisada: 'Pisada', 'sin pisar': 'Sin pisar', 'pisada en parte': 'Pisada en parte' },
};
// Sí, no, a medias y sin dato: visto bueno, aspa, raya y guion, cada uno con
// su palabra para quien no ve el símbolo.
const TRAZO = { si: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', no: '<path d="m7 7 10 10M17 7 7 17"/>',
                medio: '<path d="M6 12h12"/>', nada: '<path d="M9 12h6"/>' };
function marca(clase, palabra) {
  return `<span class="mu-inv__m mu-inv__m--${clase}" title="${esc(palabra)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRAZO[clase]}</svg><span class="mu-oculto">${esc(palabra)}</span></span>`;
}
// El tipo de remonte por cómo lo nombra la estación (TSD y TS, telesilla; TC,
// telecabina; TQ, telesquí; CT, cinta), con el icono del libro para cada uno.
const iconoRemonte = nombre => iconoLineal(/^(TC\b|Telecabina)/.test(nombre) ? 'r-cabina' : /^(TQ|Telesqu)/.test(nombre) ? 'r-arrastre'
  : /^(CT\b|Alfombra)/.test(nombre) ? 'r-cinta' : 'r-silla', 16);
const marcaEstado = e => marca(e === 'abierto' ? 'si' : e === 'cerrado' ? 'no' : e === 'espera' ? 'medio' : 'nada', PALABRA.estado[e] || 'Sin datos');
const marcaPisada = p => marca(p === 'pisada' ? 'si' : p === 'sin pisar' ? 'no' : p === 'pisada en parte' ? 'medio' : 'nada', PALABRA.pisado[p] || 'Sin dato');

/** El grupo desplegado (pistas, remontes…) se recuerda entre repintados y
 *  entre sectores: quien mira las pistas de Beret quiere las de Baciver. */
let invAbierto = null;

/** Lo que hay en el sector, con parte o sin él, en una sola forma: grupos
 *  con sus filas. Con parte, nombres, dificultad y estado son los de la
 *  estación; sin él, el inventario de OpenStreetMap con el estado «sin
 *  datos» (nunca «cerrado»). */
function gruposDe(s, pano, op) {
  const ps = op.parte;
  if (ps) {
    const de = tipo => ps.elementos.filter(e => e.tipo === tipo);
    const fila = e => ({
      nombre: e.nombre, dif: e.tipo === 'pista' ? e.dificultad : null, estado: e.estado, pisado: e.pisado,
      detalle: [e.tipo === 'pista' ? (DIF[e.dificultad] || e.dificultad_fuente) : e.clase,
                e.cadenas ? 'cadenas obligatorias' : null,
                (e.tipo === 'pista' || e.tipo === 'remonte') && !(e.osm || []).length ? 'sin trazado en el mapa' : null].filter(Boolean).join(', '),
    });
    return GRUPOS.map(([tipo, titulo]) => {
      const l = de(tipo);
      return { tipo, titulo, filas: l.map(fila), total: l.length,
               abiertos: ps.vig.apertura ? l.filter(e => e.estado === 'abierto').length : null };
    }).filter(g => g.total);
  }
  const demo = op.origen === 'demo';
  const vistas = new Set();
  const pistas = pano.pistas.filter(p => p.sector === s.id && p.nombre)
    .filter(p => (vistas.has(p.nombre) ? false : (vistas.add(p.nombre), true)));
  const rem = pano.remontes.filter(r => r.sector === s.id).sort((a, b) => b.cima[2] - a.cima[2]);
  const estado = demo ? 'abierto' : 'sin_datos';
  return [
    { tipo: 'pista', titulo: 'Pistas', total: pistas.length, abiertos: demo ? pistas.length : null,
      filas: pistas.map(p => ({ nombre: p.nombre, dif: p.dificultad, estado, pisado: null, detalle: DIF[p.dificultad] || '' })) },
    { tipo: 'remonte', titulo: 'Remontes', total: rem.length, abiertos: demo ? rem.length : null,
      filas: rem.map(r => ({ nombre: r.nombre, dif: null, estado, pisado: null, detalle: `${miles(r.base[2])} a ${miles(r.cima[2])} m` })) },
  ].filter(g => g.total);
}

/**
 * Pistas y remontes del sector, contados como en el parte de la estación
 * (su página «Estado de la estación», que es de donde saldrá el dato):
 * cuatro contadores, «Pistas 3/42», «Remontes 1/13», «Accesos» y «Parkings»,
 * que despliegan su lista; cada pista con su marca de dificultad y dos
 * columnas, Estado y Pisada, con visto bueno o aspa. Sin parte la forma es
 * la misma y el estado dice «sin datos»: el día que llegue no cambia nada
 * más que las marcas.
 */
function inventario(s, pano, op) {
  const ps = op.parte;
  const grupos = gruposDe(s, pano, op);
  const hayApertura = grupos.some(g => g.abiertos != null);
  const porDif = (a, b) => (ORDEN_DIF.indexOf(a.dif) + 99) % 99 - (ORDEN_DIF.indexOf(b.dif) + 99) % 99
    || a.nombre.localeCompare(b.nombre, 'es', { numeric: true });
  const fila = (g, f) => `<li>
      <span class="mu-inv__nom">${g.tipo === 'pista' ? marcaDif(f.dif) : g.tipo === 'remonte' ? iconoRemonte(f.nombre) : ''}<span>${esc(f.nombre.replace(/\s*;\s*/g, ' y '))}${f.detalle && g.tipo !== 'pista'
        ? `<small>${esc(f.detalle)}</small>` : ''}${g.tipo === 'pista' ? `<span class="mu-oculto">, ${esc(f.detalle)}</span>` : ''}</span></span>
      ${marcaEstado(f.estado)}${g.tipo === 'pista' ? marcaPisada(f.pisado) : ''}</li>`;
  const columna = (g, filas, k) => `<div class="mu-inv__col">
      <div class="mu-inv__cabcol" aria-hidden="true"><span></span><span>Estado</span>${g.tipo === 'pista' ? '<span>Pisada</span>' : ''}</div>
      <ul${k ? '' : ` aria-label="${g.titulo}"`}>${filas.map(f => fila(g, f)).join('')}</ul></div>`;
  const lista = g => {
    const filas = g.tipo === 'pista' ? [...g.filas].sort(porDif) : g.filas;
    const medio = Math.ceil(filas.length / 2);
    const cols = filas.length > 6 ? [filas.slice(0, medio), filas.slice(medio)] : [filas];
    return `<div class="mu-inv__lista" id="inv-${g.tipo}" data-inv-lista="${g.tipo}"${invAbierto === g.tipo ? '' : ' hidden'}>
      ${cols.map((c, k) => columna(g, c, k)).join('')}</div>`;
  };
  const cifra = g => `${g.abiertos == null ? '–' : g.abiertos}/${g.total}`;
  const pisadas = ps?.vig.apertura && ps.pistas?.pisadas != null ? `${ps.pistas.pisadas} de ${ps.pistas.abiertos} pistas abiertas, pisadas. ` : '';
  // Lo estrenado esta temporada que OSM aún no tiene (pistas_geojson.py).
  const nuevos = [...pano.remontes, ...pano.pistas].filter(x => x.aprox && x.sector === s.id).map(x => x.nombre);
  const aprox = nuevos.length
    ? ` Trazado aproximado, según el plano de la estación e imágenes de satélite: ${esc([...new Set(nuevos)].join(', ').replace(/, ([^,]*)$/, ' y $1'))}.` : '';
  const pie = ps
    ? `${pisadas}${esc(ps.vig.texto)} Nombres, dificultad y estado son los de la estación${
        ps.sinTrazado ? `; ${ps.sinTrazado} sin trazado en OpenStreetMap, que no se dibujan ni entran en el plan` : ''}.`
    : op.origen === 'demo' ? 'Escenario de demostración: todo abierto. Trazados de OpenStreetMap.'
    : `Inventario de OpenStreetMap. Qué está abierto y qué está pisado lo dice el parte de la estación; ${estacionActual().tiene.includes('parte') ? 'COTA lo enseñará aquí cuando Baqueira autorice a leerlo' : 'COTA todavía no lo lee'}. Hasta entonces, «sin datos», que no es «cerrado».`;
  return `<section class="mu-lista mu-lista--panel mu-inv" aria-label="Pistas y remontes">
    <div class="mu-lista__cab">
      <h3>Pistas y remontes</h3>
      <span class="mu-lista__ap">${ps ? '' : 'Apertura '}${pastilla(ps ? ps.estado : op.origen === 'demo' ? 'abierto' : 'sin_datos')}${
        ps?.vig.apertura && !ps.vig.demo ? `<span>${esc(ps.vig.hora)}</span>` : ''}</span>
    </div>
    <div class="mu-inv__pills" role="group" aria-label="Abiertos sobre el total; pulsa para ver la lista">
      ${grupos.map(g => `<button type="button" class="mu-inv__pill" data-inv="${g.tipo}" aria-expanded="${invAbierto === g.tipo}" aria-controls="inv-${g.tipo}">
        <b>${g.titulo}</b><span aria-label="${g.abiertos == null ? `${g.total}, apertura sin datos` : `${g.abiertos} de ${g.total}`}">${cifra(g)}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`).join('')}
    </div>
    ${grupos.map(lista).join('')}
    <p class="mu-inv__ley" aria-hidden="true">${(hayApertura
      ? [['si', 'Abierto o pisada'], ['no', 'Cerrado o sin pisar'], ['medio', 'En espera o en parte'], ['nada', 'Sin datos']]
      : [['nada', 'Sin datos']]).map(([c, t]) => `<span>${marca(c, t)}${t}</span>`).join('')}</p>
    <p class="mu-cota__ref">${pie}${aprox}</p>
  </section>`;
}

/** Los contadores abren y cierran su lista (uno a la vez). pintaPanel lo
 *  engancha tras pintar; el panel se rehace en cada repintado. */
function enlazaInventario(panel) {
  const pills = panel.querySelector('.mu-inv__pills');
  if (!pills) return;
  pills.onclick = e => {
    const b = e.target.closest('button[data-inv]');
    if (!b) return;
    invAbierto = invAbierto === b.dataset.inv ? null : b.dataset.inv;
    for (const x of pills.querySelectorAll('button[data-inv]')) x.setAttribute('aria-expanded', String(x.dataset.inv === invAbierto));
    for (const l of panel.querySelectorAll('[data-inv-lista]')) l.hidden = l.dataset.invLista !== invAbierto;
  };
}
