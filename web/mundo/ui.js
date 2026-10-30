/* COTA · interfaz.
 *
 * Sólo pinta. Todo lo que muestra viene ya derivado de meteo.js, de modo que
 * una ficha nunca puede contradecir al mapa: leen el mismo objeto.
 */

import { CATEGORIAS } from './datos.js';
import { pastilla, iconoEstado, ETQ } from './parte.js';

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

const SOL = '<circle cx="12" cy="12" r="4.3" fill="#F2B01E"/><g stroke="#F2B01E" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.6v2.3M12 19.1v2.3M2.6 12h2.3M19.1 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3L17.1 6.9M6.9 17.1l-1.6 1.6"/></g>';
const LUNA = '<path d="M16.6 14.8A6.7 6.7 0 0 1 9.3 5.2a7.1 7.1 0 1 0 8.5 9.8c-.4.1-.8.1-1.2-.2z" fill="#D7E6F2"/>';
const NUBE = (c = '#9FB7CA', dx = 0, dy = 0, k = 1) =>
  `<g transform="translate(${dx},${dy}) scale(${k})"><path d="M7.4 18.4h9.3a3.6 3.6 0 0 0 .5-7 5.1 5.1 0 0 0-9.8-1.3 3.65 3.65 0 0 0 0 8.3z" fill="${c}"/></g>`;

const FORMAS = {
  despejado: SOL,
  noche: LUNA,
  poco: `<g transform="translate(-3,-3) scale(.78)">${SOL}</g>${NUBE('#BBCDDC', 1, 2, .92)}`,
  'noche-poco': `<g transform="translate(-2,-2) scale(.86)">${LUNA}</g>${NUBE('#BBCDDC', 1, 2, .92)}`,
  intervalos: `<g transform="translate(-3,-3) scale(.72)">${SOL}</g>${NUBE('#A9BFD0', 1, 2, .95)}`,
  nuboso: `${NUBE('#C2D3E0', -2, -3, .8)}${NUBE('#92ABC1', 1, 2, .95)}`,
  cubierto: `${NUBE('#8AA3BA')}`,
  niebla: `${NUBE('#B4C7D6', 0, -2, .92)}<g stroke="#8AA3BA" stroke-width="1.8" stroke-linecap="round"><path d="M4.5 19.8h15M7 22.4h10.5"/></g>`,
  nieve: `${NUBE('#8FA8BD', 0, -2, .95)}<g fill="#2E6187"><circle cx="8.6" cy="20.4" r="1.15"/><circle cx="12.4" cy="22" r="1.15"/><circle cx="16.2" cy="20.2" r="1.15"/></g>`,
  lluvia: `${NUBE('#8FA8BD', 0, -2, .95)}<g stroke="#2E6187" stroke-width="1.8" stroke-linecap="round"><path d="M8.6 19.8l-1 2.6M12.6 19.8l-1 2.6M16.6 19.8l-1 2.6"/></g>`,
};
FORMAS.aguanieve = FORMAS.lluvia;

export function icono(id, tam = 24) {
  return `<svg width="${tam}" height="${tam}" viewBox="0 0 24 24" aria-hidden="true">${
    FORMAS[id] || NUBE('#C6D5E0')}</svg>`;
}

/** Icono que corresponde a una cota: manda lo que tapa la vista. */
export function iconoCota(c, esNoche) {
  if (c.tipoPrecip === 'nieve') return 'nieve';
  if (c.tipoPrecip === 'aguanieve') return 'aguanieve';
  if (c.tipoPrecip === 'lluvia') return 'lluvia';
  if (c.enNube) return 'niebla';
  const id = c.cielo.id;
  if (esNoche) return id === 'despejado' ? 'noche' : (id === 'poco' ? 'noche-poco' : id);
  return id;
}

export function iconoSector(sector, esNoche) {
  const { alta, media, baja } = sector.cotas;
  if (alta.tipoPrecip === 'nieve' || media.tipoPrecip === 'nieve') return 'nieve';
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

export function pintaEstado(el, doc, cuando) {
  const demo = doc.origen === 'demo';
  el.className = 'mu-estado' + (demo ? ' mu-estado--demo' : '');
  el.innerHTML = `<div class="mu-estado__t"><i></i>${
    demo ? 'Escenario simulado' : 'Previsión de modelo'}</div>
    <div class="mu-estado__s">${esc(cuando)}</div>`;
}

/* ------------------------------------------------- resúmenes sobre mapa */

/** Los dominios se solapan de verdad en pantalla (Baciver cae sobre
 *  Baqueira), así que las etiquetas hay que separarlas. */
function coloca(sectores, pano, ancho) {
  const minGap = Math.min(27, (230 / Math.max(360, ancho)) * 100);
  const pos = sectores.map(s => ({ id: s.id, x: (s.cx / pano.ancho) * 100 }));
  pos.sort((a, b) => a.x - b.x);
  for (let k = 0; k < 4; k++) {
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
 * sigue usando el icono propio de arriba hasta que el libro la incluya. */
const LINEAL = {
  despejado: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M2 12h2m16 0h2M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/>',
  poco: '<path d="M4 7V4m4 3H5m-1.8-3.8 1.9 1.9"/><path d="M8.5 11a4 4 0 0 1 6-4.5"/><path d="M8 20h10a4 4 0 0 0 .3-8 5.9 5.9 0 0 0-11.4.9A3.6 3.6 0 0 0 8 20Z"/>',
  nuboso: '<path d="M6 19h12a4 4 0 0 0 .2-8 6.5 6.5 0 0 0-12.7 1A3.5 3.5 0 0 0 6 19Z"/>',
  cubierto: '<path d="M4 18h15a3 3 0 0 0 .3-6 6 6 0 0 0-10.9-3.6 5 5 0 0 0-4.4 9.6Z"/><path d="M7 6.5a6 6 0 0 1 9-1"/>',
  niebla: '<path d="M5 11h14a3.4 3.4 0 0 0-1-6.5 6 6 0 0 0-10.5.4A3.5 3.5 0 0 0 5 11ZM3 15h18M5 19h14M8 23h8"/>',
  nieve: '<path d="M12 2v20M4 7l16 10M4 17 20 7M9 4l3 3 3-3M9 20l3-3 3 3M3.7 10 8 9l-1-4M20.3 14 16 15l1 4M3.7 14 8 15l-1 4M20.3 10 16 9l1-4"/>',
  lluvia: '<path d="M5 15h14a4 4 0 0 0 .2-8 5.8 5.8 0 0 0-11-1A4.5 4.5 0 0 0 5 15Z"/><path d="m8 18-1 3m6-3-1 3m6-3-1 3"/>',
  aguanieve: '<path d="M5 14h14a3.5 3.5 0 0 0 0-7A6 6 0 0 0 8 7a4 4 0 0 0-3 7Z"/><path d="m7 17-1 3m6-3v4m-2-2h4m5-2-1 3"/>',
};
LINEAL.intervalos = LINEAL.poco;

export function iconoLineal(id, tam) {
  const f = LINEAL[id];
  if (!f) return icono(id, tam);
  return `<svg class="ico" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${f}</svg>`;
}

/* Componente «etiqueta de mapa + métrica» del libro (web-float y la
 * etiqueta del mapa móvil): caja clara con el nombre del sector, la
 * naturaleza del dato, la temperatura y la altitud de la cota alta, y un
 * palito hasta el punto exacto de esa cota sobre el relieve. */
/** Línea de apertura del parte en un resumen de sector: estado con su
 *  símbolo y las cifras. Sólo con parte vigente (o la demostración); sin él
 *  no se añade nada: el «sin datos» ya lo dice el panel. */
function lineaParte(ps) {
  if (!ps?.vig?.apertura) return '';
  return `<span class="mu-res__parte">${pastilla(ps.estado)}
    <span>${ps.remontes.abiertos}/${ps.remontes.total} remontes, ${ps.pistas.abiertos}/${ps.pistas.total} pistas</span></span>`;
}

export function pintaResumenes(cont, pano, estado, luz, sel, parte = null) {
  const xs = coloca(pano.sectores, pano, cont.clientWidth);
  const demo = estado.origen === 'demo';
  const natur = demo
    ? '<span class="mu-natur mu-natur--sim">Simulado</span>'
    : '<span class="mu-natur mu-natur--prev">Previsto</span>';
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id];
    if (!sec) return '';
    const a = sec.cotas.alta;
    // signo menos tipográfico, como en la métrica del libro (−6°)
    const temp = a.temperatura == null ? '—' : `${Math.round(a.temperatura)}°`.replace('-', '−');
    // La caja es un botón: abre el panel del sector, como la montaña.
    return `<div class="mu-res" data-sector="${s.id}" data-sel="${sel === s.id ? 'si' : 'no'}"
      style="left:${xs[s.id].toFixed(2)}%">
      <button type="button" class="mu-res__caja" data-sector="${s.id}" aria-expanded="${sel === s.id}"
        aria-controls="panelSector">
        <span class="mu-res__cab"><span class="mu-res__nom" translate="no">${esc(s.nombre)}</span>${natur}</span>
        <span class="mu-res__met">${iconoLineal(iconoSector(sec, luz.esNoche), 22)}
          <b>${temp}</b><span>${miles(a.m)} m</span></span>
        <span class="mu-res__cond">${esc(sec.titular)}</span>
        <span class="mu-res__det">${esc(a.viento_cat.texto)}, visibilidad ${esc(a.visibilidadCat.texto.toLowerCase())}</span>
        ${lineaParte(parte?.[s.id])}
      </button>
      <i class="mu-res__palito" aria-hidden="true" hidden></i>
    </div>`;
  }).join('');
  ponPalitos(cont, pano);
}

/** En pantalla estrecha los resúmenes no caben sobre el cielo sin pisarse:
 *  van debajo de la montaña, en una rejilla de dos por dos. Mismo dato
 *  (cota alta) y mismo comportamiento que el mapa: pulsar abre el sector. */
export function pintaChipsSector(cont, pano, estado, luz, sel, parte = null) {
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id];
    if (!sec) return '';
    const a = sec.cotas.alta;
    const temp = a.temperatura == null ? '—' : `${Math.round(a.temperatura)}°`.replace('-', '−');
    return `<button type="button" class="mu-chip-sec" data-sector="${s.id}" aria-expanded="${sel === s.id}"
      aria-controls="panelSector">
      <span class="mu-chip-sec__nom" translate="no">${esc(s.nombre)}</span>
      <span class="mu-chip-sec__met">${iconoLineal(iconoSector(sec, luz.esNoche), 20)}<b>${temp}</b>
        <small>${String(a.m).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} m</small></span>
      <span class="mu-chip-sec__cond">${esc(sec.titular)}</span>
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
  panel.innerHTML = `
    <div class="mu-panel__cab">
      <div>
        <h2 id="panelTitulo" translate="no">${esc(s.nombre)}</h2>
        <div class="mu-cota__ref">${esc(sec.titular)}</div>
      </div>
      <span class="mu-panel__ico">${iconoLineal(iconoSector(sec, luz.esNoche), 30)}</span>
      <button class="mu-cerrar" type="button" id="cerrarPanel" aria-label="Cerrar">×</button>
    </div>
    ${fila('alta', 'Alta')}${fila('media', 'Media')}${fila('baja', 'Base')}
    <div class="mu-cota">
      <div><div class="mu-cota__n">Nieve</div></div>
      <div class="mu-cota__d">${
        // El espesor por sector lo da el parte (o un escenario de
        // demostración); la nieve acumulada medida sale en «El día».
        op.parte?.sensor?.nieve?.espesor_cm != null ? nieveParte(op.parte)
          : op.espesorCm != null ? `<b>${op.espesorCm} cm</b>${op.estadoNieve ? `, ${esc(op.estadoNieve)}` : ''} <span class="mu-natur mu-natur--sim">Simulado</span>`
          : op.estadoNieveOrigen === 'observado' ? `<b>${esc(mayus(op.estadoNieve))}</b> <span class="mu-natur mu-natur--obs">Observado</span>`
          : op.estadoNieve ? `<b>${esc(mayus(op.estadoNieve))}</b> <span class="mu-natur mu-natur--est">Estimado</span>`
          : '<span class="mu-sindato">Sin dato</span>'}</div>
      <div></div>
    </div>
    <div class="mu-cota" style="grid-template-columns:1fr">
      <div class="mu-cota__d">
        ${sec.inversion ? '<b>Inversión térmica:</b> hace más frío abajo que arriba. ' : ''}
        ${sec.capaBaja ? `Capa de nube baja estimada entre <b>${sec.capaBaja.base} m</b> y <b>${sec.capaBaja.techo} m</b>. ` : 'Sin capa de nube baja. '}
        ${sec.cotaNieve != null ? `Cota de nieve estimada en <b>${miles(sec.cotaNieve)} m</b> (isocero a ${miles(sec.congelacion)} m).` : ''}
      </div>
    </div>
    ${op.parte?.sensor ? tiempoParte(op.parte) : ''}
    ${op.parte ? inventarioParte(s, op.parte) : inventarioSector(s, pano, op)}`;
  panel.hidden = false;
}

/* ------------------------------------------------- el parte en el panel */

const natParte = ps => ps.vig.demo
  ? '<span class="mu-natur mu-natur--sim">Demo</span>'
  : '<span class="mu-natur mu-natur--obs">Parte</span>';
const deCuando = ps => (ps.vig.demo ? 'demostración' : `${esc(ps.sensor?.sensor || 'parte')}, ${esc(ps.vig.hora)}`);

/** Espesor, base, nueva y tipo de nieve del sensor del sector. */
function nieveParte(ps) {
  const n = ps.sensor.nieve;
  const cm = v => (v == null ? '—' : `${Math.round(v)} cm`);
  return `<b>${cm(n.espesor_cm)}</b>${n.tipo ? `, ${esc(n.tipo)}` : ''} ${natParte(ps)}
    <div class="mu-cota__ref">Base ${cm(n.base_cm)}, nieve nueva ${cm(n.nueva_cm)} (${deCuando(ps)})</div>`;
}

const RIESGO = ['', 'débil', 'limitado', 'notable', 'fuerte', 'muy fuerte'];

/** Lo que la estación dice del tiempo en el sector. Va aparte de la
 *  previsión de arriba: es otra fuente y su origen está por confirmar. */
function tiempoParte(ps) {
  const s = ps.sensor;
  const t = [s.temperatura != null ? `${Math.round(s.temperatura)}°`.replace('-', '−') : null,
             s.viento ? `viento ${esc(s.viento)}${s.viento_dir ? ` del ${esc(s.viento_dir)}` : ''}` : null,
             s.visibilidad ? `visibilidad ${esc(s.visibilidad)}` : null].filter(Boolean);
  if (!t.length && !s.riesgo_aludes) return '';
  return `<div class="mu-cota" style="grid-template-columns:1fr">
    <div class="mu-cota__d">${natParte(ps)} <b>Según la estación:</b> ${t.join(', ')}.
      ${s.riesgo_aludes ? `Riesgo de aludes según el parte: <b>${s.riesgo_aludes} (${RIESGO[s.riesgo_aludes]})</b>.` : ''}
      <div class="mu-cota__ref">${deCuando(ps)}${s.avisos?.length ? `. Aviso: ${esc(s.avisos.join('; '))}` : ''}</div></div>
  </div>`;
}

const ORDEN_TIPO = { remonte: 0, pista: 1, acceso: 2, aparcamiento: 3 };
const TITULO_TIPO = { remonte: 'Remontes', pista: 'Pistas', acceso: 'Accesos', aparcamiento: 'Aparcamientos' };

/** El inventario del sector con el estado de cada elemento, tal como lo da
 *  la estación. La dificultad (color) y el estado (símbolo + palabra) van en
 *  componentes distintos: una pista roja cerrada sigue siendo roja (libro,
 *  cap. 9). */
function inventarioParte(s, ps) {
  const el = [...ps.elementos].sort((a, b) => ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.nombre.localeCompare(b.nombre, 'es'));
  const fila = e => `<li><span${e.tipo === 'pista' ? '' : ' class="mu-lista__sinmarca"'}>${e.tipo === 'pista'
      ? `<i class="mu-dif__p mu-dif__t--${COLOR_DIF[e.dificultad] || 'sin'}" aria-hidden="true"></i>` : ''}${esc(e.nombre)}</span>
    <span class="mu-cota__ref">${esc([e.tipo === 'pista' ? DIF[e.dificultad] || e.dificultad_fuente : e.clase,
      e.pisado, e.cadenas ? 'cadenas obligatorias' : null,
      (e.tipo === 'pista' || e.tipo === 'remonte') && !(e.osm || []).length ? 'sin trazado en el mapa' : null]
      .filter(Boolean).join(', '))}</span>
    ${pastilla(e.estado)}</li>`;
  const grupos = ['remonte', 'pista', 'acceso', 'aparcamiento'].map(tipo => [tipo, el.filter(e => e.tipo === tipo)]).filter(([, l]) => l.length);
  const cifra = c => `${c.abiertos}<small>/${c.total}</small>`;
  return `<section class="mu-lista mu-lista--panel" aria-label="Pistas y remontes">
    <div class="mu-lista__cab">
      <h3>Pistas y remontes</h3>
      <span class="mu-lista__ap">${pastilla(ps.estado)}</span>
    </div>
    <dl class="mu-lista__cifras">
      <div><dt>Remontes abiertos</dt><dd>${ps.vig.apertura ? cifra(ps.remontes) : `—<small>/${ps.remontes.total}</small>`}</dd></div>
      <div><dt>Pistas abiertas</dt><dd>${ps.vig.apertura ? cifra(ps.pistas) : `—<small>/${ps.pistas.total}</small>`}</dd></div>
      <div><dt>Actualizado</dt><dd>${ps.vig.demo ? 'Demo' : esc(ps.vig.hora || '—')}</dd></div>
    </dl>
    <details class="mu-lista__mas">
      <summary>Ver el estado de cada remonte y pista</summary>
      ${grupos.map(([tipo, l]) => `<div class="mu-dato__etq" style="margin-top:12px">${TITULO_TIPO[tipo]}</div>
        <ul class="mu-lista__estados">${l.map(fila).join('')}</ul>`).join('')}
    </details>
    <p class="mu-cota__ref">${esc(ps.vig.texto)} Nombres, dificultad y estado son los de la estación${
      ps.sinTrazado ? `; ${ps.sinTrazado} sin trazado en OpenStreetMap, que no se dibujan ni entran en el plan` : ''}.</p>
  </section>`;
}

/* --------------------------------------------------------------- detalle */

// Dificultad de OSM con la escala europea (ruta.js → GUSTO): easy es azul.
const DIF = { novice: 'Verde', easy: 'Azul', intermediate: 'Roja',
              advanced: 'Negra', expert: 'Negra, muy difícil', freeride: 'Itinerario',
              nordic: 'Fondo' };

const DIF_N = { novice: ['verde', 'verdes'], easy: ['azul', 'azules'],
                intermediate: ['roja', 'rojas'], advanced: ['negra', 'negras'],
                expert: ['negra muy difícil', 'negras muy difíciles'], freeride: ['itinerario', 'itinerarios'] };
const difN = (d, n) => `${n} ${(DIF_N[d] || [d, d])[n === 1 ? 0 : 1]}`;

const ORDEN_DIF = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'];
const COLOR_DIF = { novice: 'verde', easy: 'azul', intermediate: 'roja',
                    advanced: 'negra', expert: 'negra', freeride: 'itinerario' };

/** Inventario de un sector, dentro de su panel: lo que hay, a qué altura y
 *  de qué dificultad. El listado completo queda plegado; quien lo quiere lo
 *  abre. Antes era la sección «Pistas y remontes», con los cuatro a la vez. */
function inventarioSector(s, pano, op) {
  const rem = pano.remontes.filter(r => r.sector === s.id).sort((a, b) => b.cima[2] - a.cima[2]);
  const vistas = new Set();
  const pistas = pano.pistas.filter(p => p.sector === s.id && p.nombre)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .filter(p => (vistas.has(p.nombre) ? false : (vistas.add(p.nombre), true)));
  const cotas = rem.flatMap(r => [r.base[2], r.cima[2]]);
  const porDif = ORDEN_DIF.map(d => [d, pistas.filter(p => p.dificultad === d).length])
    .filter(([, n]) => n);
  const total = porDif.reduce((a, [, n]) => a + n, 0) || 1;
  // Libro de marca, cap. 9: el estado nunca se codifica sólo con color.
  const estadoAp = pastilla(op.origen === 'demo' ? 'abierto' : 'sin_datos');
  return `<section class="mu-lista mu-lista--panel" aria-label="Pistas y remontes">
    <div class="mu-lista__cab">
      <h3>Pistas y remontes</h3>
      <span class="mu-lista__ap">Apertura ${estadoAp}</span>
    </div>
    <dl class="mu-lista__cifras">
      <div><dt>Remontes</dt><dd>${rem.length}</dd></div>
      <div><dt>Pistas</dt><dd>${pistas.length}</dd></div>
      <div><dt>Cotas</dt><dd>${cotas.length ? `${miles(Math.min(...cotas))}–${miles(Math.max(...cotas))} m` : '—'}</dd></div>
    </dl>
    <div class="mu-dif" role="img" aria-label="${esc(porDif.map(([d, n]) => difN(d, n)).join(', '))}">
      ${porDif.map(([d, n]) => `<span class="mu-dif__t mu-dif__t--${COLOR_DIF[d]}" style="flex:${n / total}"></span>`).join('')}
    </div>
    <ul class="mu-dif__ley">${porDif.map(([d, n]) =>
      `<li><i class="mu-dif__p mu-dif__t--${COLOR_DIF[d]}"></i>${esc(difN(d, n))}</li>`).join('')}</ul>
    <details class="mu-lista__mas">
      <summary>Ver remontes y pistas</summary>
      <div class="mu-dato__etq">Remontes, de más alto a más bajo</div>
      <ul>${rem.map(r => `<li><span>${esc(r.nombre)}</span>
        <span class="mu-cota__ref">${miles(r.base[2])}→${miles(r.cima[2])} m</span></li>`).join('')}</ul>
      <div class="mu-dato__etq" style="margin-top:12px">Pistas con nombre</div>
      <ul>${pistas.map(p => `<li><i class="mu-dif__p mu-dif__t--${COLOR_DIF[p.dificultad] || 'sin'}" aria-hidden="true"></i><span>${esc(p.nombre)}</span>
        <span class="mu-cota__ref">${esc(DIF[p.dificultad] || p.dificultad || '')}</span></li>`).join('')}</ul>
    </details>
    <p class="mu-cota__ref">Trazados y totales de OpenStreetMap y del MDT05. La apertura saldrá del parte oficial
      cuando Baqueira autorice a COTA a leerlo; hasta entonces, «sin datos».</p>
  </section>`;
}
