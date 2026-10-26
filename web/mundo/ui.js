/* COTA · interfaz.
 *
 * Sólo pinta. Todo lo que muestra viene ya derivado de meteo.js, de modo que
 * una ficha nunca puede contradecir al mapa: leen el mismo objeto.
 */

import { CATEGORIAS } from './datos.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mayus = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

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

export function icono(id, tam = 24) {
  return `<svg width="${tam}" height="${tam}" viewBox="0 0 24 24" aria-hidden="true">${
    FORMAS[id] || NUBE('#C6D5E0')}</svg>`;
}

/** Icono que corresponde a una cota: manda lo que tapa la vista. */
export function iconoCota(c, esNoche) {
  if (c.tipoPrecip === 'nieve') return 'nieve';
  if (c.tipoPrecip === 'lluvia' || c.tipoPrecip === 'aguanieve') return 'lluvia';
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
      return v.nivel >= 4 ? 'sol y gran visibilidad' : 'sol, despejado';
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
export function pintaResumenes(cont, pano, estado, luz, sel) {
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
    return `<div class="mu-res" data-sector="${s.id}" data-sel="${sel === s.id ? 'si' : 'no'}"
      style="left:${xs[s.id].toFixed(2)}%">
      <div class="mu-res__caja">
        <div class="mu-res__cab"><span class="mu-res__nom" translate="no">${esc(s.nombre)}</span>${natur}</div>
        <div class="mu-res__met">${iconoLineal(iconoSector(sec, luz.esNoche), 22)}
          <b>${temp}</b><span>${a.m.toLocaleString('es-ES')} m</span></div>
        <div class="mu-res__cond">${esc(sec.titular)}</div>
        <div class="mu-res__det">${esc(a.viento_cat.texto)} · visib. ${esc(a.visibilidadCat.texto.toLowerCase())}</div>
      </div>
      <i class="mu-res__palito" aria-hidden="true" hidden></i>
    </div>`;
  }).join('');
  ponPalitos(cont, pano);
}

/** En pantalla estrecha los resúmenes no caben sobre el cielo sin pisarse:
 *  van debajo de la montaña, en una rejilla de dos por dos. Mismo dato
 *  (cota alta) y mismo comportamiento que el mapa: pulsar abre el sector. */
export function pintaChipsSector(cont, pano, estado, luz, sel) {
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

/* ---------------------------------------------------------------- fichas */

const IC_REMONTE = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5l18 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9 7.4v3.2M16 9v3.2" stroke="currentColor" stroke-width="1.5"/><rect x="6.4" y="10.4" width="5.2" height="5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="13.4" y="12" width="5.2" height="5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const IC_PISTA = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l9-15M9 20l10-6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="17.5" cy="5.5" r="1.8" fill="currentColor"/></svg>';
const IC_NIEVE = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></g></svg>';
const IC_VIENTO = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><g stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"><path d="M3 9h11a2.6 2.6 0 1 0-2.6-2.6"/><path d="M3 14h7.5a2.4 2.4 0 1 1-2.4 2.4"/></g></svg>';

// «Sin datos» no es cero ni es cerrado: es que no hay parte. El libro de
// marca lo separa expresamente de abierto, cerrado y en espera.
const par = (a, total) => a == null
  ? `<span class="mu-sindato">—</span><small> / ${total}</small>`
  : `${a}<small> / ${total}</small>`;

export function pintaFichas(cont, pano, estado, operativa, luz, sel) {
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id];
    if (!sec) return '';
    const op = operativa[s.id] || {};
    const cotita = (nivel, etq) => {
      const c = sec.cotas[nivel];
      return `<div class="mu-cotita">
        <div class="mu-cotita__n">${etq}</div>
        <div class="mu-cotita__m">${c.m.toLocaleString('es-ES')} m</div>
        ${icono(iconoCota(c, luz.esNoche), 22)}
        <div class="mu-cotita__t">${c.temperatura == null ? '—' : Math.round(c.temperatura) + '°C'}</div>
        ${c.sensacion != null && c.temperatura - c.sensacion >= 1
          ? `<div class="mu-cotita__s" title="Sensación térmica por el viento (fórmula, no medida)">sensación ${Math.round(c.sensacion)}°</div>` : ''}
        <div class="mu-cotita__v">Visib. ${esc(c.visibilidadCat.texto.toLowerCase())}</div>
      </div>`;
    };
    return `<button class="mu-ficha" type="button" data-sector="${s.id}" data-sel="${sel === s.id ? 'si' : 'no'}"
      aria-expanded="${sel === s.id}" aria-controls="panelSector">
      <div class="mu-ficha__cab">
        ${icono(iconoSector(sec, luz.esNoche), 30)}
        <span class="mu-ficha__nom" translate="no">${esc(s.nombre)}</span>
        <span class="mu-ficha__tit">${esc(sec.titular)}</span>
      </div>
      <div class="mu-ficha__abre">
        <div class="mu-abre">${IC_REMONTE}<div>
          <div class="mu-dato__val">${par(op.remontesAbiertos, op.remontesTotal)}</div>
          <div class="mu-dato__etq">Remontes abiertos</div></div></div>
        <div class="mu-abre">${IC_PISTA}<div>
          <div class="mu-dato__val">${par(op.pistasAbiertas, op.pistasTotal)}</div>
          <div class="mu-dato__etq">Pistas abiertas</div></div></div>
      </div>
      <div class="mu-ficha__nieve">
        <div class="mu-abre">${IC_NIEVE}<div>
          <div class="mu-dato__etq" style="margin:0 0 2px">Nieve</div>
          <div style="font-size:12.5px;font-weight:700">${
            // El espesor por sector sólo lo daría el parte (o un escenario de
            // demostración); la nieve acumulada medida sale en «El día».
            op.espesorCm != null ? `${op.espesorCm} cm <span class="mu-natur mu-natur--obs">Observado</span>`
              : op.estadoNieveOrigen === 'observado' ? `${esc(mayus(op.estadoNieve))} <span class="mu-natur mu-natur--obs">Observado</span>`
              : op.estadoNieve ? `${esc(mayus(op.estadoNieve))} <span class="mu-natur mu-natur--est">Estimado</span>`
              : '<span class="mu-sindato">Sin dato</span>'}</div>
          ${op.espesorCm != null && op.estadoNieve ? `<div style="font-size:11px;color:var(--acero)">${esc(op.estadoNieve)}</div>` : ''}</div></div>
        <div class="mu-abre">${IC_VIENTO}<div>
          <div class="mu-dato__etq" style="margin:0 0 2px">Viento a cota media</div>
          <div style="font-size:12.5px;font-weight:700">${esc(sec.cotas.media.viento_cat.texto)}</div>
          <div style="font-size:11px;color:var(--acero)">${
            Math.round(sec.cotas.media.viento ?? 0)} km/h · rachas ${
            Math.round(sec.cotas.media.rachas ?? 0)}</div></div></div>
      </div>
      <div class="mu-ficha__cotas">
        ${cotita('alta', 'Cota alta')}${cotita('media', 'Cota media')}${cotita('baja', 'Base')}
      </div>
    </button>`;
  }).join('');
}

/* ----------------------------------------------------------------- panel */

export function pintaPanel(panel, sec, pano, operativa, luz) {
  const s = pano.sectores.find(x => x.id === sec.id);
  const op = operativa[sec.id] || {};
  const fila = (nivel, etq) => {
    const c = sec.cotas[nivel];
    const t = [fraseCota(c, luz.esNoche),
               `visibilidad ${c.visibilidadCat.texto.toLowerCase()}`,
               `${c.viento_cat.texto.toLowerCase()} · ${Math.round(c.viento ?? 0)} km/h (rachas ${Math.round(c.rachas ?? 0)})`];
    if (c.sensacion != null && c.temperatura - c.sensacion >= 1) t.push(`sensación térmica ${Math.round(c.sensacion)}° por el viento`);
    return `<div class="mu-cota">
      <div><div class="mu-cota__n">${etq}</div><div class="mu-cota__m">${c.m} m</div></div>
      <div><div class="mu-cota__d">${esc(t.join(' · '))}</div>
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
      <span>${icono(iconoSector(sec, luz.esNoche), 32)}</span>
      <button class="mu-cerrar" type="button" id="cerrarPanel" aria-label="Cerrar">×</button>
    </div>
    ${fila('alta', 'Alta')}${fila('media', 'Media')}${fila('baja', 'Baja')}
    <div class="mu-cota" style="grid-template-columns:1fr">
      <div class="mu-cota__d">
        ${sec.inversion ? '<b>Inversión térmica:</b> hace más frío abajo que arriba. ' : ''}
        ${sec.capaBaja ? `Capa de nube baja estimada entre <b>${sec.capaBaja.base} m</b> y <b>${sec.capaBaja.techo} m</b>. ` : 'Sin capa de nube baja. '}
        ${sec.cotaNieve != null ? `Cota de nieve estimada en <b>${sec.cotaNieve} m</b> (isocero ${Math.round(sec.congelacion)} m).` : ''}
      </div>
    </div>
    ${inventarioSector(s, pano, op)}`;
  panel.hidden = false;
}

/* --------------------------------------------------------------- detalle */

const DIF = { novice: 'Debutantes', easy: 'Fácil', intermediate: 'Media',
              advanced: 'Difícil', expert: 'Muy difícil', freeride: 'Itinerario' };

const DIF_N = { novice: ['debutantes', 'debutantes'], easy: ['fácil', 'fáciles'],
                intermediate: ['media', 'medias'], advanced: ['difícil', 'difíciles'],
                expert: ['muy difícil', 'muy difíciles'], freeride: ['itinerario', 'itinerarios'] };
const difN = (d, n) => `${n} ${(DIF_N[d] || [d, d])[n === 1 ? 0 : 1]}`;

const ORDEN_DIF = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'];
const COLOR_DIF = { novice: 'verde', easy: 'verde', intermediate: 'azul',
                    advanced: 'roja', expert: 'negra', freeride: 'itinerario' };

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
  const pastilla = op.origen === 'demo'
    ? '<span class="mu-pastilla mu-pastilla--si"><i>●</i>Abierto</span>'
    : '<span class="mu-pastilla mu-pastilla--sindatos"><i>—</i>Sin datos</span>';
  return `<section class="mu-lista mu-lista--panel" aria-label="Pistas y remontes">
    <div class="mu-lista__cab">
      <h3>Pistas y remontes</h3>
      <span class="mu-lista__ap">Apertura ${pastilla}</span>
    </div>
    <dl class="mu-lista__cifras">
      <div><dt>Remontes</dt><dd>${rem.length}</dd></div>
      <div><dt>Pistas</dt><dd>${pistas.length}</dd></div>
      <div><dt>Cotas</dt><dd>${cotas.length ? `${Math.min(...cotas).toLocaleString('es-ES')}–${Math.max(...cotas).toLocaleString('es-ES')} m` : '—'}</dd></div>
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
        <span class="mu-cota__ref">${r.base[2]}→${r.cima[2]} m</span></li>`).join('')}</ul>
      <div class="mu-dato__etq" style="margin-top:12px">Pistas con nombre</div>
      <ul>${pistas.map(p => `<li><i class="mu-dif__p mu-dif__t--${COLOR_DIF[p.dificultad] || 'sin'}" aria-hidden="true"></i><span>${esc(p.nombre)}</span>
        <span class="mu-cota__ref">${esc(DIF[p.dificultad] || p.dificultad || '')}</span></li>`).join('')}</ul>
    </details>
    <p class="mu-cota__ref">Trazados y totales de OpenStreetMap y del MDT05. Qué está abierto necesita el
      parte oficial de la estación, que todavía no está conectado: por eso pone «sin datos» y no «abierto».</p>
  </section>`;
}
