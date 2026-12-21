/* COTA · arranque y estado de la aplicación.
 *
 * Un solo estado manda sobre todo: qué fuente (previsión real o escenario),
 * qué hora y qué sector está seleccionado. Cada cambio recalcula el modelo y
 * repinta mapa y resúmenes desde el mismo objeto.
 */

import { cargar, recargaPrevision, indiceDeHora, instanteDe, escenarios, operativaReal, operativaDemo,
  rutaZona, estacionActual, estacionDePagina,
         documentoDemo, PRESETS, PERILLAS_DEFECTO } from './datos.js';

// El plan del día vive en su propia página: los enlaces viejos a la
// sección (#ruta, ?plan=…, ?aparco=…, ?etapa=…) van allí con su estado.
{
  const q = new URLSearchParams(location.search);
  if (location.hash === '#ruta' || ['plan', 'aparco', 'etapa', 'nivel'].some(k => q.has(k))) {
    location.replace(`plan.html${location.search}`);
  } else if (!estacionDePagina()) {
    // Formigal y Sierra Nevada tienen su página (formigal.html, sierra-nevada.html):
    // la portada con `?estacion=…` (enlaces viejos) o con una de ellas como
    // tu estación lleva allí, para que cada estación tenga una sola
    // dirección. Con tu estación ya lo hace antes el <head> de index.html.
    const est = estacionActual();
    const pagina = est.zonas[est.zona].pagina;
    if (pagina) {
      q.delete('estacion'); q.delete('zona');
      const s = q.toString();
      location.replace(`${pagina}${s ? `?${s}` : ''}${location.hash}`);
    }
  }
}
import { normaliza, luzDe } from './meteo.js';
import { construyeSVG, Superficie } from './panorama.js';
import { Mundo } from './cielo.js';
import { activaZoom } from './zoom.js';
import * as ui from './ui.js';
import { pintaDia, pintaPrevision, partes, marcaHoraPegas, valoraSector, factor } from './prevision.js';
import { pintaSemana } from './semana.js';
import { Vida, cedeAlTiempo } from './vida.js';
import { vigencia, porSector, remontesAbiertos, resumenEstacion, resumenSimple, cargaParte, parteAlDia, PARTE_DIRECTO } from './parte.js';

const $ = id => document.getElementById(id);

const app = {
  pano: null, prevision: null, nieve: null, escenarios: [],
  fuente: 'real', offset: 0, sector: null, mundo: null, sup: null,
  // Editor de escenarios: perillas por sector y hora. Mientras esté activo,
  // el documento se construye desde aquí en vez de leer un preset.
  editor: false, horaDemo: 12, perillas: null, edSector: 'todos',
  // Qué día resume «El día en la estación».
  dia: null,
  // La previsión: una sección, dos vistas («Por tramos» y «Hora a hora») y
  // un solo sector y cota, que también cambian el mapa y los resúmenes. Sector
  // y cota se recuerdan en el navegador (también los lee modelos.html).
  prev: { sector: guardado('cota.vista.sector', 'baqueira'), nivel: guardado('cota.vista.cota', 'media'),
          // La tabla se ve siempre entera, sin botón para desplegarla.
          paso: 1, vista: 'tramos' },
  pistasSol: null,
};

function guardado(clave, defecto) {
  try { return localStorage.getItem(clave) || defecto; } catch { return defecto; }
}
function guarda(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* modo privado: sin memoria */ }
}

const SALTOS = [
  { id: 0, etq: 'Ahora' }, { id: 1, etq: '+1 h' }, { id: 3, etq: '+3 h' },
  { id: 6, etq: '+6 h' }, { id: 12, etq: '+12 h' }, { id: 24, etq: 'Mañana' },
];

/* ------------------------------------------------------------------ reloj */

function reloj() {
  const f = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  });
  const pinta = () => { $('reloj').textContent = f.format(new Date()); };
  pinta();
  setInterval(pinta, 20000);
}

function haceCuanto(iso) {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'hace un momento';
  if (min < 90) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 36) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

/* ---------------------------------------------------------------- estado */

function documentoActivo() {
  if (app.editor) {
    return documentoDemo(app.pano, app.horaDemo, app.perillas, {
      id: 'editor', titulo: 'Escenario a medida',
      descripcion: 'Condiciones combinadas a mano en el editor.',
    });
  }
  if (app.fuente === 'real') return app.prevision;
  return app.escenarios.find(e => e.id === app.fuente) || null;
}

function indiceActivo(doc) {
  if (!doc) return 0;
  if (app.editor || app.fuente !== 'real') return 0;
  const base = indiceDeHora(doc, new Date());
  return Math.max(0, Math.min(doc.horas.length - 1, base + app.offset));
}

function fechaDe(doc, i) {
  return doc ? instanteDe(doc.horas[i], doc.zona_horaria) : new Date();
}

/* -------------------------------------------------------- estado en la URL */

// Lo que se está mirando va en la dirección, para poder compartirlo o
// volver a ello. Sólo se escribe lo que no es el valor por defecto, con
// replaceState (no llena el historial) y sin tocar el #ancla ni las claves
// de otros componentes (mod_* es de la sección «Modelos»).
// El corazón de cada estación; en las demás, el sector central del panorama.
const CENTRO = ['baqueira', 'borreguiles', 'soldeu', 'gallinero', 'raca'];
const PV_DEFECTO = { sector: 'baqueira', nivel: 'media', paso: 1, vista: 'tramos' };
const COTAS_PREV = ['alta', 'media', 'baja'];

function leeURL() {
  const q = new URLSearchParams(location.search);
  const sectores = app.pano.sectores.map(s => s.id);
  const vale = (clave, lista) => (lista.includes(q.get(clave)) ? q.get(clave) : null);
  const doc = app.prevision;
  if (doc && q.has('hora')) {
    const k = doc.horas.indexOf(q.get('hora'));
    if (k >= 0) app.offset = k - indiceDeHora(doc, new Date());
  }
  if (q.has('dia') && /^\d{4}-\d{2}-\d{2}$/.test(q.get('dia'))) app.dia = q.get('dia');
  app.sector = vale('sector', sectores) ?? app.sector;
  // Lo guardado puede ser de otra versión: si no vale, el de por defecto.
  // En Sierra Nevada es Borreguiles; en las demás, el primero del panorama.
  if (!sectores.includes(PV_DEFECTO.sector)) PV_DEFECTO.sector = CENTRO.find(c => sectores.includes(c)) ?? sectores[0];
  if (!sectores.includes(app.prev.sector)) app.prev.sector = PV_DEFECTO.sector;
  if (!COTAS_PREV.includes(app.prev.nivel)) app.prev.nivel = PV_DEFECTO.nivel;
  app.prev.sector = vale('prev_sector', sectores) ?? app.prev.sector;
  app.prev.nivel = vale('prev_cota', COTAS_PREV) ?? app.prev.nivel;
  app.prev.paso = Number(vale('prev_paso', ['1', '3']) ?? app.prev.paso);
  app.prev.vista = vale('prev_vista', ['tramos', 'horas']) ?? app.prev.vista;
}

function escribeURL() {
  if (!app.pano) return;
  const q = new URLSearchParams(location.search);
  const pon = (clave, valor, defecto) => {
    if (valor == null || valor === defecto) q.delete(clave); else q.set(clave, valor);
  };
  const real = app.fuente === 'real' && !app.editor && app.prevision;
  pon('hora', real && app.offset !== 0 ? app.prevision.horas[indiceActivo(app.prevision)] : null);
  pon('dia', app.dia);
  pon('sector', app.sector);
  pon('prev_sector', app.prev.sector, PV_DEFECTO.sector);
  pon('prev_cota', app.prev.nivel, PV_DEFECTO.nivel);
  pon('prev_paso', String(app.prev.paso), String(PV_DEFECTO.paso));
  pon('prev_vista', app.prev.vista, PV_DEFECTO.vista);
  // prev_tabla es de cuando la tabla se plegaba: se quita de los enlaces viejos.
  pon('prev_tabla', null);
  const qs = q.toString() ? `?${q}` : '';
  if (qs === location.search) return;   // Safari limita las llamadas a replaceState
  try {
    history.replaceState(history.state, '', `${location.pathname}${qs}${location.hash}`);
  } catch { /* sin historial disponible: la página funciona igual */ }
}

/* ------------------------------------------------------------------ foco */

// Bloques que se repintan enteros con innerHTML. Si el foco estaba dentro,
// el botón pulsado desaparece y quien usa teclado vuelve al principio de la
// página; por eso se anota antes de repintar y se devuelve después.
const REPINTADOS = ['hoy', 'prevision', 'panelSector', 'resumenes', 'chipsSector'];
// Atributos que describen el estado, no la identidad del control.
const ATR_ESTADO = new Set(['data-sel']);

function anotaFoco(a = document.activeElement) {
  if (!a || a === document.body) return null;
  const cont = REPINTADOS.map($).find(c => c && c !== a && c.contains(a));
  if (!cont) return null;
  const etq = a.tagName.toLowerCase();
  const sel = a.id ? `#${CSS.escape(a.id)}` : etq + [...a.attributes]
    .filter(x => x.name.startsWith('data-') && !ATR_ESTADO.has(x.name))
    .map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
  return { cont, sel, etq, pos: [...cont.querySelectorAll(etq)].indexOf(a) };
}

function devuelveFoco(f) {
  if (!f || (document.activeElement && document.activeElement !== document.body
             && document.activeElement.isConnected)) return;
  const el = f.cont.querySelector(f.sel) || f.cont.querySelectorAll(f.etq)[f.pos];
  if (el && !el.closest('[hidden]')) el.focus({ preventScroll: true });
}

// Último control pulsado con ratón o dedo. Safari no enfoca un botón al
// pulsarlo, y sin él no habría a qué anclar la vista.
let pulsado = null;
document.addEventListener('pointerdown', e => { pulsado = e.target.closest?.('button, [role="tab"]') || null; }, true);

/** El control que se acaba de usar, y dónde está en pantalla. Al repintar,
 *  lo que queda por encima puede crecer o encoger (otro tramo del plan que
 *  se cierra, un día con menos texto) y el botón pulsado saltaba; se
 *  devuelve la página a donde estaba ese botón. */
function anclaVista() {
  const a = document.activeElement && document.activeElement !== document.body
    ? document.activeElement : pulsado;
  const f = a?.isConnected ? anotaFoco(a) : null;
  return f && { ...f, top: a.getBoundingClientRect().top };
}

function devuelveVista(v) {
  if (!v) return;
  const el = v.cont.querySelector(v.sel) || v.cont.querySelectorAll(v.etq)[v.pos];
  if (!el || el.closest('[hidden]')) return;
  const d = el.getBoundingClientRect().top - v.top;
  if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' });
}

const PINTORES = { hoy: () => pintaHoy(contextoBloques()),
                   prevision: () => pintaPrev(contextoBloques()) };

/** Repinta la página, o sólo los bloques nombrados ('hoy',
 *  'prevision') cuando lo pulsado no afecta a más: repintarlo todo en cada
 *  clic costaba cientos de milisegundos y se notaba. */
function repinta(...bloques) {
  const foco = anotaFoco();
  const vista = anclaVista();
  if (bloques.length && app.prevision) bloques.forEach(b => PINTORES[b]());
  else pintaTodo();
  devuelveFoco(foco);
  devuelveVista(vista);
  escribeURL();
}

/** Sin previsión: la montaña con la luz del sol de ahora, que es astronomía,
 *  y ni una nube ni una cifra. Antes se pintaba un escenario inventado; con
 *  su sello o sin él, quien abre la portada lo lee como el tiempo que hace.
 *  Los escenarios siguen en ?demo, para quien los pide. */
function pintaSinPrevision() {
  const ahora = new Date();
  const est = estacionActual();
  const vacio = { sectores: {} };
  app.mundo?.aplica(vacio, luzDe(vacio, ahora, est.lat, est.lon));
  $('resumenes').replaceChildren();
  $('chipsSector').replaceChildren();
  pintaBloquesPrevision(-1);
  $('cuandoTit').textContent = 'sin previsión';
  ui.pintaEstado($('estadoDatos'), null, 'No se ha podido cargar');
  $('subtitulo').innerHTML = '<span class="mu-sindato">No se ha podido cargar la previsión. ' +
    'La página lo vuelve a intentar cada dos minutos.</span>';
  $('notaVida').textContent = '';
  $('notaEscena').textContent = '';
  $('panelSector').hidden = true;
}

function pintaTodo() {
  const doc = documentoActivo();
  // «Momento» no elige nada si no hay horas que elegir.
  $('segTiempo').parentElement.hidden = !app.prevision;
  if (!doc) { pintaSinPrevision(); return; }
  const i = indiceActivo(doc);
  const estado = normaliza(doc, i);
  const fecha = fechaDe(doc, i);
  const est = estacionActual();
  const luz = luzDe(estado, fecha, est.lat, est.lon);
  const operativa = doc.origen === 'demo'
    ? operativaDemo(app.pano)
    : operativaReal(app.pano, app.nieve, doc);
  // El parte de Baqueira (parte.js): hoy, «pendiente»; con él, la apertura de
  // cada sector, su nieve y los remontes que se mueven.
  const vig = vigencia(app.parte);
  const ps = porSector(app.pano, app.parte, vig);
  if (ps) for (const id of Object.keys(operativa)) operativa[id].parte = ps[id] || null;
  const abiertos = remontesAbiertos(app.parte, vig);
  const firmaVeh = [...abiertos].sort().join('|');
  if (firmaVeh !== app.firmaVeh) { app.firmaVeh = firmaVeh; app.vida.vehiculos(abiertos); }

  // La nieve acumulada medida decide si el viento puede levantar nieve en
  // las crestas; los escenarios no la traen y sólo cuenta lo que nieva.
  app.mundo?.aplica(estado, luz, { nieveAcumuladaCm: doc.nieve_suelo?.cm ?? null });
  // Donde manda el tiempo, la infraestructura se apaga.
  cedeAlTiempo($('escena'), estado);
  // Lo que condiciona el esquí en cada sector a la hora mirada (el mismo
  // condicionante de «El día»), para la tarjeta.
  const pegas = Object.fromEntries(Object.values(estado.sectores).map(x => [x.id, factor(valoraSector(x))]));
  ui.pintaResumenes($('resumenes'), app.pano, estado, luz, app.sector, ps, pegas);
  ui.pintaChipsSector($('chipsSector'), app.pano, estado, luz, app.sector, ps, pegas);
  pintaBloquesPrevision(app.fuente === 'real' && !app.editor ? i : -1);

  // subtítulo: qué se está mirando y de dónde sale
  const hora = new Intl.DateTimeFormat('es-ES', {
    weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  }).format(fecha);
  const esc = app.editor ? { titulo: doc.titulo, descripcion: doc.descripcion }
                         : app.escenarios.find(e => e.id === app.fuente);
  // El titular dice de qué momento es la montaña: «ahora» sólo si lo es.
  $('cuandoTit').textContent = esc ? 'simulada' : app.offset === 0 ? 'ahora' : etiquetaHora(doc, i);
  // La previsión se rehace cuatro veces al día: si lleva más de 13 h sin
  // cambiar (dos pasadas perdidas, o el teléfono sin cobertura), se avisa con
  // palabras, no sólo con el punto.
  const vieja = !esc && doc.generado_en && Date.now() - new Date(doc.generado_en).getTime() > 13 * 3600000;
  ui.pintaEstado($('estadoDatos'), doc,
    esc ? 'Datos del tiempo inventados'
      : vieja ? `Datos de ${haceCuanto(doc.generado_en)}` : `Actualizada ${haceCuanto(doc.generado_en)}`, vieja);
  // Portada limpia (Javier, 2026-11-15): cómo se hace la previsión está en
  // Modelos. Aquí sólo se explica lo que no es previsión (un escenario).
  $('subtitulo').innerHTML = esc ? `${ui.sello('demo')} <b>${esc.titulo}</b>. ${esc.descripcion}` : '';

  // Sin parte oficial por remonte, los vehículos están quietos (libro §15).
  $('notaVida').textContent = vig.apertura
    ? `Remontes abiertos según ${vig.demo ? 'el parte de demostración' : `el parte de las ${vig.hora}`}.`
    : '';
  $('notaEscena').textContent = esc
    ? 'Escenario simulado sobre el relieve real. Los valores del tiempo son inventados.' : '';

  if (app.sector) ui.pintaPanel($('panelSector'), estado.sectores[app.sector],
                                app.pano, operativa, luz);
  else $('panelSector').hidden = true;
}

/** El día y la previsión horaria leen siempre la previsión real: un
 *  escenario de demostración cambia la montaña, no el pronóstico. iSel es la
 *  hora que enseña ahora el panorama (-1 si es un escenario). */
function pintaBloquesPrevision(iSel) {
  const doc = app.prevision;
  const vacio = !doc;
  $('hoy').hidden = vacio;
  $('prevision').hidden = vacio;
  if (vacio) return;
  const ctx = { doc, iAhora: indiceDeHora(doc, new Date()), iSel };
  pintaHoy(ctx);
  pintaPrev(ctx);
}

// Lo último que pintó cada bloque: el documento y una firma de sus opciones.
const pintado = {};
function igualQueLoPintado(bloque, doc, firma) {
  const u = pintado[bloque];
  return !!u && u.doc === doc && u.firma === firma && $(bloque).childElementCount > 0;
}
const firmaTramos = ({ iAhora }) => JSON.stringify([iAhora, app.prev.sector, app.prev.nivel]);

/** Lo mismo que calcula pintaTodo para estos bloques, para repintar uno solo. */
function contextoBloques() {
  const doc = app.prevision;
  const activo = documentoActivo();
  const iSel = activo && app.fuente === 'real' && !app.editor ? indiceActivo(activo) : -1;
  return { doc, iAhora: indiceDeHora(doc, new Date()), iSel };
}

// «El día» sólo depende del día elegido y de la hora actual; la hora mirada
// sólo cambia la hora marcada en «Dónde y cuándo hay pegas». Rehacerlo en cada cambio de
// «Momento» costaba maquetarlo entero.
const firmaHoy = ({ iAhora }) => JSON.stringify([app.dia, iAhora, app.parte?.actualizado_fuente ?? null, vigencia(app.parte).apertura,
  app.estadoParte?.emitido ?? null]);

function pintaHoy({ doc, iAhora, iSel }) {
  if (igualQueLoPintado('hoy', doc, firmaHoy({ iAhora }))) {
    marcaHoraPegas($('hoy'), iSel);
    return;
  }
  pintado.hoy = { doc, firma: firmaHoy({ iAhora }) };
  pintaDia($('hoy'), doc, app.pano, normaliza, {
    fecha: app.dia, iAhora, iSel,
    // El parte completo de Baqueira manda; sin él, el sencillo (Aramón o ATUDEM).
    parte: { resumen: resumenEstacion(app.parte, vigencia(app.parte)) || resumenSimple(app.estadoParte) },
    // Al cambiar de día, las cifras entran con el mismo fundido que la tabla.
    alElegirDia: f => { app.dia = f; repinta('hoy'); aparece($('hoy-panel')); aparece($('hoy').querySelector('.mu-cap__tit')); },
    alElegirHora: (k, sector) => { if (sector) ponSectorPrev(sector); verHora(k); },
  });
}

/** «Previsión»: la vista elegida. «Por tramos» no depende del momento
 *  mirado y se salta si no ha cambiado nada; «Hora a hora» sólo mueve el
 *  resaltado (prevision.js). */
function pintaPrev({ doc, iAhora, iSel }) {
  const cont = $('prevision');
  const op = {
    ...app.prev, iAhora, iSel,
    alCambiar: v => {
      if (v.sector !== app.prev.sector) ponSectorPrev(v.sector);
      if (v.nivel !== app.prev.nivel) guarda('cota.vista.cota', v.nivel);
      // Al cambiar de vista, de sector o de cota la tabla entra con un fundido.
      const aparecida = v.vista !== app.prev.vista || v.sector !== app.prev.sector || v.nivel !== app.prev.nivel;
      Object.assign(app.prev, v);
      repinta('prevision');
      if (aparecida) aparece(cont.querySelector('.pv-tabla-wrap'));
    },
    alElegirHora: verHora,
  };
  if (app.prev.vista === 'horas') {
    pintaPrevision(cont, doc, app.pano, normaliza, op);
    return;
  }
  if (cont.dataset.vista === 'tramos' && igualQueLoPintado('prevision', doc, firmaTramos({ iAhora }))) return;
  pintado.prevision = { doc, firma: firmaTramos({ iAhora }) };
  pintaSemana(cont, doc, app.pano, normaliza, op);
}

/** Lo que se despliega a petición (la tabla, el plan completo) entra con un
 *  fundido corto: sólo opacidad, que no maqueta ni repinta, y con WAAPI, que
 *  corre fuera del hilo principal. Mismos valores que --dur-panel y
 *  --ease-out del CSS. Con movimiento reducido, de golpe. */
const MOV_REDUCIDO = matchMedia('(prefers-reduced-motion: reduce)');
function aparece(el) {
  if (!el || MOV_REDUCIDO.matches) return;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
}

/** El sector de la previsión es el de toda la página: lo cambian la tabla,
 *  la rejilla del día, el mapa, los resúmenes del hero y la rejilla del
 *  teléfono. */
function ponSectorPrev(id) {
  app.prev.sector = id;
  guarda('cota.vista.sector', id);
}

/** Lleva el panorama a una hora concreta de la previsión y, si la montaña
 *  ha quedado fuera de la pantalla, sube hasta ella. */
function verHora(k) {
  app.fuente = 'real';
  cierraEditor();
  app.offset = k - indiceDeHora(app.prevision, new Date());
  pintaControles();
  repinta();
  const r = $('hero').getBoundingClientRect();
  if (r.bottom < 120) $('hero').scrollIntoView({ block: 'start' });
}

function etiquetaHora(doc, i) {
  const p = partes(doc.horas[i]);
  const hoy = partes(doc.horas[indiceDeHora(doc, new Date())]).fecha;
  return `${p.fecha === hoy ? 'hoy' : p.corto} ${p.hora} h`;
}

/* -------------------------------------------------------------- controles */

function segmentado(cont, opciones, activo, alPulsar) {
  cont.innerHTML = opciones.map(o =>
    `<button type="button" data-v="${o.id}" aria-pressed="${o.id === activo}">${o.etq}</button>`).join('');
  cont.onclick = e => {
    const b = e.target.closest('button');
    if (b) alPulsar(b.dataset.v);
  };
}

function controles() {
  segmentado($('segTiempo'), SALTOS, app.offset, v => {
    app.offset = Number(v);
    cierraEditor();
    if (app.fuente !== 'real') app.fuente = 'real';
    pintaControles();
    repinta();
  });
  const ops = [{ id: 'real', etq: 'Datos reales' },
               ...app.escenarios.map(e => ({ id: e.id, etq: e.titulo }))];
  if ($('segEscenario')) segmentado($('segEscenario'), ops, app.fuente, v => {
    app.fuente = v;
    cierraEditor();
    pintaControles();
    repinta();
  });
}

function pintaControles() {
  const real = app.fuente === 'real' && !app.editor;
  // Una hora elegida en la previsión que no es ninguno de los saltos fijos
  // aparece como un botón más, ya pulsado, para que se sepa qué se ve.
  $('segTiempo').querySelector('[data-extra]')?.remove();
  if (real && app.prevision && !SALTOS.some(s => s.id === app.offset)) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.v = app.offset; b.dataset.extra = '';
    b.textContent = etiquetaHora(app.prevision, indiceActivo(app.prevision));
    $('segTiempo').append(b);
  }
  for (const b of $('segTiempo').children) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.v) === app.offset && real));
    b.disabled = !real;
  }
  if (!$('demo')) return;
  for (const b of $('segEscenario').children) {
    b.setAttribute('aria-pressed', String(b.dataset.v === app.fuente && !app.editor));
  }
  $('btnEditor').setAttribute('aria-expanded', String(app.editor));
  // Si hay un escenario puesto, el desplegable se queda abierto: es donde
  // está el botón para volver a los datos reales.
  if (!real) $('demo').open = true;
}

/* ------------------------------------------------ editor de escenarios */

const CAMPOS_EDITOR = [
  ['edCielo', 'cielo', v => v, v => v],
  ['edNiebla', 'niebla', v => Number(v) / 100, v => Math.round(v * 100),
   v => `${Math.round(v * 100)} %`],
  ['edBase', 'baseNube', Number, v => v, v => `${v} m`],
  ['edPrecip', 'precip', v => Number(v) / 100, v => Math.round(v * 100),
   v => `${Math.round(v * 100)} %`],
  ['edTipo', 'tipo', v => v, v => v],
  ['edViento', 'viento', Number, v => v, v => `${v} km/h`],
  ['edTemp', 'tBase', Number, v => v, v => `${v} °C`],
  ['edCong', 'congelacion', Number, v => v, v => `${v} m`],
];

/** Perillas del sector que se está editando. "todos" lee las de Beret y
 *  escribe en los cuatro: es lo que permite montar una nevada sólo en
 *  Baciver o poner niebla sólo en la base de Baqueira. */
function perillasVisibles() {
  const id = app.edSector === 'todos' ? app.pano.sectores[0].id : app.edSector;
  return app.perillas[id];
}

function vuelcaEditor() {
  const p = perillasVisibles();
  for (const [id, clave, , aControl, formato] of CAMPOS_EDITOR) {
    const el = $(id);
    el.value = aControl ? aControl(p[clave]) : p[clave];
    const salida = $(id + 'V');
    if (salida) salida.textContent = formato ? formato(p[clave]) : p[clave];
  }
  $('edHora').value = app.horaDemo;
  $('edHoraV').textContent = `${String(app.horaDemo).padStart(2, '0')}:00`;
}

function leeEditor() {
  const destinos = app.edSector === 'todos'
    ? app.pano.sectores.map(s => s.id) : [app.edSector];
  for (const [id, clave, deControl] of CAMPOS_EDITOR) {
    const v = deControl($(id).value);
    for (const d of destinos) app.perillas[d][clave] = v;
  }
  app.horaDemo = Number($('edHora').value);
  vuelcaEditor();
  repinta();
}

/** Las herramientas de demostración (`#demo`, `#editor`) sólo existen con
 *  ?demo (index.html las guarda en <template>): sin ellas, lo
 *  que las toca no hace nada. */
function ponDemo() {
  for (const id of ['plantillaDemo', 'plantillaEditor']) {
    const t = $(id);
    if (t) t.replaceWith(t.content.cloneNode(true));
  }
}

function cierraEditor() {
  app.editor = false;
  if ($('editor')) $('editor').hidden = true;
}

function iniciaEditor() {
  if (!$('editor')) return;
  $('edSector').innerHTML = '<option value="todos">Todos los sectores</option>' +
    app.pano.sectores.map(s => `<option value="${s.id}">${s.nombre}</option>`).join('');
  $('edSector').addEventListener('change', e => {
    app.edSector = e.target.value;
    vuelcaEditor();
  });
  for (const [id] of CAMPOS_EDITOR) {
    $(id).addEventListener('input', leeEditor);
  }
  $('edHora').addEventListener('input', leeEditor);
  $('edReset').addEventListener('click', () => {
    cierraEditor();
    pintaControles();
    repinta();
  });
  $('btnEditor').addEventListener('click', () => {
    app.editor = !app.editor;
    $('editor').hidden = !app.editor;
    if (app.editor) {
      // arranca desde el preset que esté puesto, para no perder el contexto
      const base = PRESETS.find(p => p.id === app.fuente);
      app.perillas = Object.fromEntries(app.pano.sectores.map(s =>
        [s.id, { ...PERILLAS_DEFECTO, ...(base?.sectores?.[s.id] || {}) }]));
      app.horaDemo = base?.hora ?? 12;
      vuelcaEditor();
    }
    pintaControles();
    repinta();
  });
}

/** Elige un sector: se marca su tarjeta (la montaña no se ilumina), se
 *  pinta su sección y la página baja hasta ella. Pulsar otra vez la misma
 *  tarjeta vuelve a bajar. El foco entra en la sección para el teclado y el
 *  lector de pantalla; al cerrarla vuelve a la tarjeta. */
function seleccion(id) {
  const a = document.activeElement;
  // Desde las tarjetas del hero o, en el teléfono, la rejilla de debajo.
  const desde = a?.closest?.('#resumenes, #chipsSector');
  app.abridor = desde ? `#${desde.id} button[data-sector="${id}"]` : null;
  if (app.sector !== id) {
    app.sector = id;
    ponSectorPrev(id);
    repinta();
  }
  $('panelSector').focus({ preventScroll: true });
  bajaA($('panelSector'));
}

/** Desplazamiento suave hasta una sección, con la curva del movimiento de la
 *  interfaz (aceleración y frenada suaves, entre 0,45 y 0,9 s según la
 *  distancia). Se hace a mano porque el desplazamiento nativo cambia de ritmo
 *  según el navegador. Se para si la persona mueve la página; sin movimiento
 *  si lo pide el sistema (libro §15). */
function bajaA(el) {
  cancelAnimationFrame(app.bajando ?? 0);
  const margen = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  const desde = scrollY;
  const destino = Math.min(document.documentElement.scrollHeight - innerHeight,
                           Math.max(0, el.getBoundingClientRect().top + scrollY - margen));
  const d = destino - desde;
  if (Math.abs(d) < 2) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { scrollTo({ top: destino, behavior: 'instant' }); return; }
  const dur = Math.min(900, 450 + Math.abs(d) * 0.3);
  const curva = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  let parado = false;
  const para = () => { parado = true; };
  for (const ev of ['wheel', 'touchstart', 'keydown']) addEventListener(ev, para, { once: true, passive: true });
  const t0 = performance.now();
  const paso = ahora => {
    if (parado) return;
    const t = Math.min(1, (ahora - t0) / dur);
    scrollTo({ top: desde + d * curva(t), behavior: 'instant' });
    if (t < 1) app.bajando = requestAnimationFrame(paso);
    else for (const ev of ['wheel', 'touchstart', 'keydown']) removeEventListener(ev, para);
  };
  app.bajando = requestAnimationFrame(paso);
}

function cierraPanel() {
  const a = document.activeElement;
  const volver = !a || a === document.body || $('panelSector').contains(a)
    || a.closest?.('#resumenes, #chipsSector');
  app.sector = null;
  repinta();
  // Cerrar devuelve a las tarjetas, con el mismo movimiento que al bajar.
  const tarjeta = app.abridor && document.querySelector(app.abridor);
  if (tarjeta) bajaA(tarjeta.closest('#chipsSector') || $('hero'));
  if (volver && tarjeta) tarjeta.focus({ preventScroll: true });
}

/* ------------------------------------------------------------- estación */

/** Lo que cambia de una estación a otra fuera de los datos: el nombre (el del
 *  panorama de la zona). La estación se elige en la cabecera, que
 *  también ajusta el menú a lo que hay para ella (estacion.js). */
function pintaEstacion(est) {
  const nombre = est.zonas[est.zona].nombre;
  document.title = `COTA: el tiempo en ${nombre} a 14 días, por sector y cota`;
  // Con un index.html viejo en la caché del navegador no existe.
  if ($('nombreEstacion')) $('nombreEstacion').textContent = nombre;
}

/* --------------------------------------------------------------- arranque */

/** Un enlace a una sección desde otra página (`/#hoy`, `/#prevision`): el
 *  navegador salta al ancla antes de que se pinte nada, y luego el relieve y
 *  las secciones la empujan hasta el final de la página. Se vuelve a ella
 *  cuando la página ya tiene su altura, salvo que la persona ya se haya
 *  movido por su cuenta. */
function vuelveAlAncla() {
  const id = decodeURIComponent(location.hash.slice(1)) || (app.sector ? 'panelSector' : '');
  const el = id && id !== 'hero' ? document.getElementById(id) : null;
  if (!el) return;
  let movido = false;
  const quieto = () => { movido = true; };
  for (const ev of ['wheel', 'touchstart', 'keydown']) addEventListener(ev, quieto, { once: true, passive: true });
  const ir = () => { if (!movido) el.scrollIntoView({ block: 'start', behavior: 'instant' }); };
  requestAnimationFrame(() => requestAnimationFrame(ir));
  if (document.readyState !== 'complete') addEventListener('load', ir, { once: true });
  // Las láminas del relieve llegan después del «load» en conexiones lentas.
  setTimeout(ir, 1200);
}

function pintaFuentes() {
  $('fuentes').innerHTML =
    'Relieve: Instituto Geográfico Nacional, MDT05 (5 m), CC BY 4.0. ' +
    'Pistas y remontes: OpenStreetMap, ODbL. ' +
    (app.prevision ? `Meteorología: ${app.prevision.atribucion}.` : '');
}

async function inicia() {
  reloj();
  let paquete;
  try {
    paquete = await cargar(null, { pistas: false });   // las pistas con su sol son del plan
  } catch (e) {
    $('subtitulo').innerHTML = `<span class="mu-sindato">No se ha podido cargar el relieve: ${e.message}</span>`;
    return;
  }
  app.pano = paquete.panorama;
  pintaEstacion(estacionActual());
  app.prevision = paquete.prevision;
  app.nieve = paquete.nieve;
  app.pistasSol = paquete.pistasSol;
  app.parte = paquete.parte;
  app.estadoParte = paquete.estadoParte || null;
  app.laminas = paquete.laminas;
  app.escenarios = escenarios(app.pano);

  construyeSVG(app.pano, $('muSVG'));
  // El norte, donde cae en el dibujo: ninguna cámara mira al norte (la de
  // Baqueira mira al este) y la flecha apuntaba siempre hacia arriba.
  const { azimut_pantalla_derecha: der, acortamiento_profundidad: fondo } = app.pano.proyeccion;
  const derRad = der * Math.PI / 180;
  const giro = Math.atan2(Math.cos(derRad), fondo * Math.sin(derRad)) * 180 / Math.PI;
  document.querySelector('.mu-norte span').style.transform = `rotate(${giro.toFixed(0)}deg)`;
  app.vida = new Vida($('muVida'), app.pano);
  // La versión en la URL evita que el navegador sirva un ráster viejo de otro
  // tamaño cuando se regenera el panorama.
  const version = encodeURIComponent(app.pano.generado_en || '1');
  // La proporción de la escena la manda el panorama, no el CSS. Estaba fijada
  // a mano (1760/829); al cambiar el encuadre de cámara la imagen pasó a otra
  // proporción y, con object-fit: fill, las láminas se aplastaban.
  $('escenaWrap').style.setProperty('--prop', `${app.pano.ancho} / ${app.pano.alto}`);
  // El ráster del relieve pesa 500 KB y sólo lo necesita el cielo (niebla a
  // su altura, sombras, precipitación). No se espera por él: las tarjetas,
  // «El día» y la previsión se pintan ya, y la montaña entra cuando llega.
  const llegaRelieve = new Superficie(app.pano)
    .carga(new URL(`${rutaZona(app.pano.raster.fichero)}?v=${version}`, import.meta.url).href);


  // Si falta la previsión se conserva el relieve y se dice (pintaSinPrevision).
  // Nunca se sustituye por datos de demostración.
  if (!app.prevision) console.warn(`Sin previsión: ${paquete.errorMeteo}`);

  app.perillas = Object.fromEntries(app.pano.sectores.map(s => [s.id, { ...PERILLAS_DEFECTO }]));
  // Los escenarios de demostración son datos inventados: fuera de la
  // portada. Salen sólo con ?demo.
  // ?demo=parte es otra demostración (el parte inventado, parte.js): no abre
  // los escenarios del tiempo.
  const qDemo = new URLSearchParams(location.search).get('demo');
  if (qDemo !== null && qDemo !== 'parte') {
    ponDemo();
    $('demo').hidden = false;
  }
  leeURL();
  controles();
  iniciaEditor();
  pintaControles();
  repinta();
  vuelveAlAncla();
  llegaRelieve.then(sup => {
    app.sup = sup;
    app.mundo = new Mundo($('escena'), app.pano, app.sup, paquete.laminas);
    window.__mundo = app.mundo;   // sonda para ver_mundo.js / perfilado
    repinta();
    if (!document.hidden) app.mundo.arranca();
  }).catch(e => {
    $('subtitulo').innerHTML = `<span class="mu-sindato">No se ha podido cargar el relieve: ${e.message}</span>`;
  });

  // Interacción de los resúmenes y el panel
  for (const id of ['resumenes', 'chipsSector']) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-sector]');
      if (b) seleccion(b.dataset.sector);
    });
  }
  $('panelSector').addEventListener('click', e => {
    if (e.target.closest('#cerrarPanel')) cierraPanel();
  });
  // Escape cierra el sector sólo si el foco está dentro: ya no es una ventana.
  $('panelSector').addEventListener('keydown', e => {
    if (e.key === 'Escape' && app.sector) cierraPanel();
  });
  ui.teclasDeGrupo(document);

  // Sin ajustes desde el 2026-11-15 (Javier): el cielo siempre animado, las
  // curvas de nivel a la vista y las pistas en gris, como pide el libro.

  // En pantalla estrecha la estación no cabe legible: se recorre con el dedo
  // y se amplía con dos (zoom.js), que es mejor que encogerla hasta no leerse.
  const zoom = activaZoom($('escenaWrap'), $('escena'), $('muZoom'), () => {
    // Al fijar un zoom cambia el tamaño de la escena: los lienzos del cielo
    // se rehacen a la medida nueva (las láminas y el SVG escalan solos).
    app.mundo?._redimensiona();
    app.mundo?._pinta(performance.now());
  });
  const ajustaModo = () => {
    const estrecho = innerWidth < 1000;
    const w = $('escenaWrap');
    const antes = w.dataset.modo;
    w.dataset.modo = estrecho ? 'recorrer' : 'ajustar';
    if (!estrecho) zoom.reinicia();
    // Arranca centrado en Baqueira, el corazón de la estación (o en el sector
    // central si la estación es otra), sólo al entrar en este modo. Antes se
    // recentraba en cada «resize», y el teléfono lanza uno cada vez que
    // esconde la barra del navegador al desplazar la página: devolvía la
    // montaña al centro mientras se recorría.
    if (estrecho && antes !== 'recorrer') {
      const bq = app.pano.sectores.find(s => CENTRO.includes(s.id))
        ?? app.pano.sectores[Math.floor(app.pano.sectores.length / 2)];
      if (bq) w.scrollLeft = (bq.cx / app.pano.ancho) * w.scrollWidth - w.clientWidth / 2;
    }
  };
  ajustaModo();
  addEventListener('resize', ajustaModo, { passive: true });

  // No gastar batería pintando una pestaña que nadie ve.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) app.mundo?.para();
    else app.mundo?.arranca();
  });

  pintaFuentes();

  // refresco de la hora real cada 10 min
  setInterval(() => { if (app.fuente === 'real') repinta(); }, 600000);

  // Y de los DATOS cada 30 min, o al volver a la pestaña si hace más de eso.
  // Sólo se repinta si ha llegado una previsión más nueva.
  let pedidaEn = Date.now();
  const refresca = async () => {
    pedidaEn = Date.now();
    try {
      const { prevision, nieve } = await recargaPrevision();
      if (prevision.generado_en === app.prevision?.generado_en) return;
      app.prevision = prevision;
      if (nieve) app.nieve = nieve;
      pintaFuentes();
      repinta();
    } catch { /* sin red: se queda lo que había, que dice de qué hora es */ }
  };
  setInterval(refresca, 30 * 60000);
  // Si no llegó al abrir, más a menudo: no hay nada que enseñar hasta que llegue.
  setInterval(() => { if (!app.prevision && !document.hidden) refresca(); }, 2 * 60000);
  addEventListener('online', () => { if (!app.prevision) refresca(); });
  // El parte, más a menudo: es un fichero pequeño y la apertura cambia en el
  // día. Con lectura en directo (PARTE_DIRECTO), cada 5 min. La demostración
  // no se recarga.
  // Sólo Baqueira tiene parte (las demás estaciones arrancan con null).
  if (estacionActual().tiene.includes('parte') && new URLSearchParams(location.search).get('demo') !== 'parte') {
    setInterval(async () => {
      const nuevo = await cargaParte(new URL('../datos/parte.json', import.meta.url).href);
      if (nuevo && JSON.stringify(nuevo) !== JSON.stringify(app.parte)) { app.parte = nuevo; repinta(); }
    }, (PARTE_DIRECTO ? 5 : 10) * 60000);
  }
  // El resumen de ATUDEM (Baqueira, Astún-Candanchú, Sierra Nevada), leído al
  // momento: al abrir, cada 10 min y al volver a la pestaña. El del fichero
  // sale primero, así que la portada no espera por él.
  if (estacionActual().parteAtudem && new URLSearchParams(location.search).get('demo') !== 'parte') {
    let leidoEn = 0;
    const alDia = async () => {
      if (document.hidden || Date.now() - leidoEn < 5 * 60000) return;
      leidoEn = Date.now();
      const nuevo = await parteAlDia(app.estadoParte, estacionActual().id);
      if (nuevo !== app.estadoParte) { app.estadoParte = nuevo; repinta(); }
    };
    alDia();
    setInterval(alDia, 10 * 60000);
    document.addEventListener('visibilitychange', alDia);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!app.prevision || Date.now() - pedidaEn > 30 * 60000)) refresca();
  });
}

inicia();
