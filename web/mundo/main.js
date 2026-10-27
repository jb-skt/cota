/* COTA · arranque y estado de la aplicación.
 *
 * Un solo estado manda sobre todo: qué fuente (previsión real o escenario),
 * qué hora y qué sector está seleccionado. Cada cambio recalcula el modelo y
 * repinta mapa y resúmenes desde el mismo objeto.
 */

import { cargar, recargaPrevision, indiceDeHora, instanteDe, escenarios, operativaReal, operativaDemo,
         documentoDemo, PRESETS, PERILLAS_DEFECTO } from './datos.js';
import { normaliza, luzDe } from './meteo.js';
import { construyeSVG, construyeZonas, Superficie } from './panorama.js';
import { Mundo } from './cielo.js';
import * as ui from './ui.js';
import { pintaDia, pintaPrevision, pintaDecision, partes } from './prevision.js';
import { pintaSemana, tramosDeLaSemana, tiraSemana, botonTabla } from './semana.js';
import { iniciaAhora } from './ahora.js';
import { pintaRuta, precalculaRuta, ENTRADAS, NIVELES_ESQUI } from './ruta.js';
import { Vida, cedeAlTiempo } from './vida.js';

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
          // tabla: falso, sólo la tira de días; verdadero, la tabla entera.
          paso: 1, vista: 'tramos', tabla: false },
  // Ruta del día: dónde aparca y qué nivel tiene. Se recuerda en el
  // navegador, porque es de la persona, no del día.
  ruta: { inicio: guardado('cota.ruta.inicio', 'baqueira'),
          nivel: guardado('cota.ruta.nivel', 'intermedio'), sel: 0,
          // En la portada el plan va resumido; «completo» lo despliega.
          completo: false },
  pistasSol: null,
  // La pantalla abierta junto al mapa: 'mapa' (ninguna), 'ahora', 'hoy',
  // 'ruta' o 'prevision'. La manda el #ancla de la dirección.
  pantalla: 'mapa',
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

/* ------------------------------------------------------------ pantallas */

// Cada pantalla es una dirección: #ahora, #hoy, #ruta, #prevision. Son las
// anclas de siempre, así que los enlaces viejos (y los de modelos.html y
// travesia.html) abren la misma información. #hero y #mapa, o nada: el mapa.
const PANTALLAS = { ahora: 'Ahora mismo', hoy: 'El día', ruta: 'Plan del día', prevision: 'Previsión' };
const pantallaDeURL = () => {
  const h = decodeURIComponent(location.hash.slice(1));
  return h in PANTALLAS ? h : 'mapa';
};
const esMovil = () => innerWidth < 1000;

/** Abre una pantalla (o ninguna) junto al mapa. Lo que no se ve no se
 *  pinta: al abrirla se pinta su bloque, que se salta si nada cambió. */
function ponPantalla(id, { foco = true } = {}) {
  const antes = app.pantalla;
  app.pantalla = id;
  $('app').dataset.pantalla = id;
  const hoja = $('hoja');
  hoja.hidden = id === 'mapa';
  for (const sec of hoja.querySelectorAll('.mu-pantalla')) sec.hidden = sec.dataset.pantalla !== id;
  for (const a of $('nav').querySelectorAll('a[data-pantalla]')) {
    if (a.dataset.pantalla === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (id === 'mapa') { if (antes !== 'mapa') $('mapaCol').focus({ preventScroll: true }); return; }
  $('hojaTit').textContent = PANTALLAS[id];
  if (antes !== id) {
    hoja.dataset.tam = 'media';
    $('hojaAsa').setAttribute('aria-expanded', 'false');
    $('hojaScroll').scrollTop = 0;
  }
  if (app.pano && id in PINTORES) {
    if (app.prevision) repinta(id);
    else $(id).innerHTML = '<p class="mu-sindato">Sin previsión disponible: esta pantalla no tiene datos que enseñar.</p>';
  }
  if (foco && antes !== id) $('hojaTit').focus({ preventScroll: true });
  // En el teléfono el panel del sector taparía la hoja recién abierta.
  if (esMovil() && app.sector) { app.sector = null; $('panelSector').hidden = true; repinta(); }
}

/* -------------------------------------------------------- estado en la URL */

// Lo que se está mirando va en la dirección, para poder compartirlo o
// volver a ello. Sólo se escribe lo que no es el valor por defecto, con
// replaceState (no llena el historial) y sin tocar el #ancla ni las claves
// de otros componentes (mod_* es de la sección «Modelos»).
const PV_DEFECTO = { sector: 'baqueira', nivel: 'media', paso: 1, vista: 'tramos' };
const COTAS_PREV = ['alta', 'media', 'baja'];
const RUTA_DEFECTO = { inicio: 'baqueira', nivel: 'intermedio' };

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
  if (!sectores.includes(app.prev.sector)) app.prev.sector = PV_DEFECTO.sector;
  if (!COTAS_PREV.includes(app.prev.nivel)) app.prev.nivel = PV_DEFECTO.nivel;
  app.prev.sector = vale('prev_sector', sectores) ?? app.prev.sector;
  app.prev.nivel = vale('prev_cota', COTAS_PREV) ?? app.prev.nivel;
  app.prev.paso = Number(vale('prev_paso', ['1', '3']) ?? app.prev.paso);
  app.prev.vista = vale('prev_vista', ['tramos', 'horas']) ?? app.prev.vista;
  // Un enlace a la vista horaria es un enlace a la tabla abierta.
  app.prev.tabla = q.get('prev_tabla') === '1' || app.prev.vista === 'horas' || app.prev.tabla;
  app.ruta.completo = q.get('plan') === 'completo' || q.has('etapa') || app.ruta.completo;
  // Un enlace compartido manda en esta visita, pero no pisa lo que la
  // persona tiene guardado como su aparcamiento y su nivel.
  app.ruta.inicio = vale('aparco', ENTRADAS.map(e => e.id)) ?? app.ruta.inicio;
  app.ruta.nivel = vale('nivel', NIVELES_ESQUI.map(n => n.id)) ?? app.ruta.nivel;
  const etapa = Number(q.get('etapa'));
  if (Number.isInteger(etapa) && (etapa > 0 || etapa === -1)) app.ruta.sel = etapa;  // -1: todos cerrados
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
  pon('prev_tabla', app.prev.tabla && app.prev.vista !== 'horas' ? '1' : null);
  pon('plan', app.ruta.completo ? 'completo' : null);
  pon('aparco', app.ruta.inicio, RUTA_DEFECTO.inicio);
  pon('nivel', app.ruta.nivel, RUTA_DEFECTO.nivel);
  pon('etapa', app.ruta.completo && app.ruta.sel ? String(app.ruta.sel) : null);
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
const REPINTADOS = ['ahora', 'hoy', 'ruta', 'prevision', 'panelSector', 'resumenes', 'chipsSector', 'decision'];
// Atributos que describen el estado, no la identidad del control.
const ATR_ESTADO = new Set(['data-sel', 'data-activo']);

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
  if (Math.abs(d) >= 1) ui.desplaza(el, d);
}

const PINTORES = { hoy: () => pintaHoy(contextoBloques()), ruta: () => pintaPlan(contextoBloques()),
                   prevision: () => pintaPrev(contextoBloques()) };

/** Repinta la página, o sólo los bloques nombrados ('hoy', 'ruta',
 *  'prevision') cuando lo pulsado no afecta a más: repintarlo todo en cada
 *  clic costaba cientos de milisegundos y se notaba. */
function repinta(...bloques) {
  const foco = anotaFoco();
  const vista = anclaVista();
  if (bloques.length && app.prevision) bloques.filter(visible).forEach(b => PINTORES[b]());
  else pintaTodo();
  devuelveFoco(foco);
  devuelveVista(vista);
  escribeURL();
}

function pintaTodo() {
  const doc = documentoActivo();
  if (!doc) return;
  const i = indiceActivo(doc);
  const estado = normaliza(doc, i);
  const fecha = fechaDe(doc, i);
  const luz = luzDe(estado, fecha);
  const operativa = doc.origen === 'demo'
    ? operativaDemo(app.pano)
    : operativaReal(app.pano, app.nieve, doc);

  // La nieve acumulada medida decide si el viento puede levantar nieve en
  // las crestas; los escenarios no la traen y sólo cuenta lo que nieva.
  app.mundo.aplica(estado, luz, { nieveAcumuladaCm: doc.nieve_suelo?.cm ?? null });
  // Esquiadores del instante mirado y, encima, que el tiempo mande.
  const notaVida = app.vida.afluencia(fecha, doc.afluencia || null);
  cedeAlTiempo($('escena'), estado);
  ui.pintaResumenes($('resumenes'), app.pano, estado, luz, app.sector);
  ui.pintaChipsSector($('chipsSector'), app.pano, estado, luz, app.sector);
  pintaBloquesPrevision(app.fuente === 'real' && !app.editor ? i : -1);

  // subtítulo: qué se está mirando y de dónde sale
  const hora = new Intl.DateTimeFormat('es-ES', {
    weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  }).format(fecha);
  const esc = app.editor ? { titulo: doc.titulo, descripcion: doc.descripcion }
                         : app.escenarios.find(e => e.id === app.fuente);
  // El titular dice de qué momento es la montaña: «ahora» sólo si lo es.
  $('cuandoTit').textContent = esc ? 'simulada' : app.offset === 0 ? 'ahora' : etiquetaHora(doc, i);
  // La hoja recuerda qué momento enseña el mapa que tiene al lado.
  $('hojaMapa').textContent = `En el mapa: ${esc ? 'escenario simulado' : app.offset === 0 ? 'ahora' : etiquetaHora(doc, i)}`;
  ui.pintaEstado($('estadoDatos'), doc,
    esc ? 'Datos del tiempo inventados' : `${hora} · modelo ${haceCuanto(doc.generado_en)}`);
  $('subtitulo').innerHTML = esc
    ? `${ui.sello('demo')} · <b>${esc.titulo}</b>. ${esc.descripcion}`
    : `${ui.sello('prevision')} · Modelo COTA: GFS, IFS e ICON-EU bajados a la altitud real de 12 puntos de la estación. No es observación.`;

  // Sin parte oficial por remonte, los vehículos están quietos (libro §15).
  $('notaVida').textContent = `${notaVida} Remontes: sin parte oficial, vehículos quietos.`;
  $('notaEscena').textContent = esc
    ? 'Escenario simulado sobre el relieve real. Los valores del tiempo son inventados.' : '';

  $('credito').innerHTML =
    `Relieve: <b>IGN · MDT05 (5 m)</b>, en proyección oblicua paralela con la altura exagerada ` +
    `${String(app.pano.proyeccion.exageracion_vertical).replace('.', ',')}×. Pistas y remontes: <b>OpenStreetMap</b> (ODbL). ` +
    `Meteorología: <b>${app.prevision ? 'motor COTA (GFS · IFS · ICON-EU)' : 'no disponible'}</b>. ` +
    `Sol y luna calculados para 42,70° N 0,96° E. ` +
    `La posición del astro sobre la panorámica es aproximada: en una proyección ` +
    `paralela no existe una posición exacta en pantalla.`;

  for (const z of $('zonas').children) {
    z.dataset.sel = z.dataset.sector === app.sector ? 'si' : 'no';
    z.setAttribute('aria-expanded', String(z.dataset.sector === app.sector));
  }
  if (app.sector) ui.pintaPanel($('panelSector'), estado.sectores[app.sector],
                                app.pano, operativa, luz);
  else $('panelSector').hidden = true;
}

/** El día y la previsión horaria leen siempre la previsión real: un
 *  escenario de demostración cambia la montaña, no el pronóstico. iSel es la
 *  hora que enseña ahora el panorama (-1 si es un escenario). */
function pintaBloquesPrevision(iSel) {
  const doc = app.prevision;
  const iAhora = doc ? indiceDeHora(doc, new Date()) : 0;
  pintaDecision($('decision'), doc, app.pano, normaliza, { iAhora, iSel, simulado: !!doc && iSel < 0 });
  if (!doc) return;
  const ctx = { doc, iAhora, iSel };
  // Sólo la pantalla abierta: las otras se pintan al abrirlas.
  if (visible('hoy')) pintaHoy(ctx);
  // El plan y los tramos no dependen del momento mirado: cambiar «Momento»
  // los repintaba enteros (cientos de nodos y una maquetación de toda la
  // página) para dejarlos igual, y la página iba a trompicones.
  if (visible('ruta') && !igualQueLoPintado('ruta', doc, firmaPlan(ctx))) pintaPlan(ctx);
  else if (!visible('ruta')) precalculaRuta(doc, app.pano, app.pistasSol,
    { fecha: app.dia, iAhora, nivel: app.ruta.nivel, inicio: app.ruta.inicio, afluencia: doc.afluencia || null });
  if (visible('prevision')) pintaPrev(ctx);
}

/** ¿Está a la vista la pantalla de este bloque? */
const visible = bloque => app.pantalla === bloque;

// Lo último que pintó cada bloque: el documento y una firma de sus opciones.
const pintado = {};
function igualQueLoPintado(bloque, doc, firma) {
  const u = pintado[bloque];
  return !!u && u.doc === doc && u.firma === firma && $(bloque).childElementCount > 0;
}
const firmaPlan = ({ iAhora }) => JSON.stringify([app.dia, iAhora, app.ruta, laminaDeMediodia()]);
const firmaTramos = ({ iAhora }) => JSON.stringify([iAhora, app.prev.sector, app.prev.nivel, app.prev.tabla]);

/** Lo mismo que calcula pintaTodo para estos bloques, para repintar uno solo. */
function contextoBloques() {
  const doc = app.prevision;
  const activo = documentoActivo();
  const iSel = activo && app.fuente === 'real' && !app.editor ? indiceActivo(activo) : -1;
  return { doc, iAhora: indiceDeHora(doc, new Date()), iSel };
}

// «El día» sólo depende del día elegido y de la hora actual; la hora mirada
// sólo cambia el resaltado de la rejilla. Rehacerlo en cada cambio de
// «Momento» costaba maquetarlo entero.
const firmaHoy = ({ iAhora }) => JSON.stringify([app.dia, iAhora]);

function pintaHoy({ doc, iAhora, iSel }) {
  if (igualQueLoPintado('hoy', doc, firmaHoy({ iAhora }))) {
    for (const b of $('hoy').querySelectorAll('.pv-celda')) b.classList.toggle('is-sel', Number(b.dataset.i) === iSel);
    return;
  }
  pintado.hoy = { doc, firma: firmaHoy({ iAhora }) };
  pintaDia($('hoy'), doc, app.pano, normaliza, {
    fecha: app.dia, iAhora, iSel,
    alElegirDia: f => { app.dia = f; repinta('hoy', 'ruta'); },
    alElegirHora: (k, sector) => { if (sector) ponSectorPrev(sector); verHora(k); },
  });
}

function pintaPlan({ doc, iAhora }) {
  pintado.ruta = { doc, firma: firmaPlan({ iAhora }) };
  pintaRuta($('ruta'), doc, app.pano, app.pistasSol, normaliza, {
    fecha: app.dia, iAhora, ...app.ruta, lamina: laminaDeMediodia(),
    afluencia: doc.afluencia || null,   // colas medidas, cuando las haya
    alCambiar: v => {
      if (v.fecha) app.dia = v.fecha;
      if (v.inicio) { app.ruta.inicio = v.inicio; guarda('cota.ruta.inicio', v.inicio); }
      if (v.nivel) { app.ruta.nivel = v.nivel; guarda('cota.ruta.nivel', v.nivel); }
      if (v.sel != null) app.ruta.sel = v.sel;
      if (v.completo != null) app.ruta.completo = v.completo;
      if (v.fecha) repinta('hoy', 'ruta'); else repinta('ruta');
      if (v.completo) aparece($('ruta').querySelector('.rt-cuerpo'));
    },
    // El plan se calcula aparte (ruta_calculo.js): cuando llega, sólo él.
    alListo: () => repinta('ruta'),
    alVerHora: verHora,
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
      // La tabla aparece (se despliega, cambia de vista o salta a un día).
      const aparecida = v.tabla && (!app.prev.tabla || v.vista !== app.prev.vista || v.irA);
      Object.assign(app.prev, v);
      repinta('prevision');
      if (aparecida) aparece(cont.querySelector('.pv-tabla-wrap'));
    },
    alElegirHora: verHora,
  };
  if (app.prev.tabla && app.prev.vista === 'horas') {
    op.arriba = tiraDe(doc, iAhora) + botonTabla(true);
    pintaPrevision(cont, doc, app.pano, normaliza, op);
    return;
  }
  if (cont.dataset.vista === 'tramos' && !app.prev.irA && igualQueLoPintado('prevision', doc, firmaTramos({ iAhora }))) return;
  pintado.prevision = { doc, firma: firmaTramos({ iAhora }) };
  pintaSemana(cont, doc, app.pano, normaliza, op);
  app.prev.irA = null;   // ir a un día es una vez, no un estado
}

/** La tira de días para la vista horaria (la de tramos la pinta semana.js).
 *  Se guarda la última: cambiar de hora no la cambia. */
let tiraHecha = null;
function tiraDe(doc, iAhora) {
  const clave = JSON.stringify([iAhora, app.prev.sector, app.prev.nivel]);
  if (tiraHecha?.doc !== doc || tiraHecha.clave !== clave) {
    const cols = tramosDeLaSemana(doc, iAhora, app.prev.sector, app.prev.nivel, normaliza);
    tiraHecha = { doc, clave, html: tiraSemana(cols, partes(doc.horas[iAhora]).fecha) };
  }
  return tiraHecha.html;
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

/** La lámina del relieve a mediodía: fondo del mapa de la ruta. */
function laminaDeMediodia() {
  const l = app.laminas?.laminas?.filter(x => !x.noche) || [];
  if (!l.length) return null;
  const m = l.reduce((a, b) => (Math.abs(parseInt(b.hora) - 13) < Math.abs(parseInt(a.hora) - 13) ? b : a));
  return new URL(`../datos/relieve/${m.fichero}`, import.meta.url).href;
}

/** Lleva el panorama a una hora concreta de la previsión y, si la montaña
 *  ha quedado fuera de la pantalla, sube hasta ella. */
function verHora(k) {
  app.fuente = 'real';
  app.editor = false; $('editor').hidden = true;
  app.offset = k - indiceDeHora(app.prevision, new Date());
  pintaControles();
  repinta();
  // La montaña tiene que verse: en el teléfono la hoja baja a media altura
  // y la columna del mapa vuelve arriba si se había desplazado.
  if (esMovil() && $('hoja').dataset.tam === 'completa') ponTamHoja('media');
  if ($('hero').getBoundingClientRect().bottom < 120 || (esMovil() && app.pantalla !== 'mapa')) {
    $('mapaCol').scrollTo({ top: 0, behavior: MOV_REDUCIDO.matches ? 'instant' : 'smooth' });
  }
}

/** Hoja a media altura (se ve la montaña) o entera. Sólo en el teléfono. */
function ponTamHoja(tam) {
  $('hoja').dataset.tam = tam;
  $('hojaAsa').setAttribute('aria-expanded', String(tam === 'completa'));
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
    app.editor = false; $('editor').hidden = true;
    if (app.fuente !== 'real') app.fuente = 'real';
    pintaControles();
    repinta();
  });
  const ops = [{ id: 'real', etq: 'Datos reales' },
               ...app.escenarios.map(e => ({ id: e.id, etq: e.titulo }))];
  segmentado($('segEscenario'), ops, app.fuente, v => {
    app.fuente = v;
    app.editor = false; $('editor').hidden = true;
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

function iniciaEditor() {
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
    app.editor = false;
    $('editor').hidden = true;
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

/** Abre o cierra el panel de un sector. Al abrirlo el foco entra en el
 *  panel, para que el teclado y el lector de pantalla lleguen a él; al
 *  cerrarlo vuelve al control que lo abrió. */
function seleccion(id) {
  if (app.sector === id) { cierraPanel(); return; }
  const a = document.activeElement;
  // Se abre desde la montaña, los resúmenes del hero o, en el teléfono, la
  // rejilla de debajo: al cerrar, el foco vuelve al mismo sitio.
  const desde = a?.closest?.('#zonas, #resumenes, #chipsSector, #decision');
  app.abridor = desde ? `#${desde.id} button[data-sector="${id}"]` : null;
  app.sector = id;
  ponSectorPrev(id);
  repinta();
  $('panelSector').focus({ preventScroll: true });
}

function cierraPanel() {
  const a = document.activeElement;
  const volver = !a || a === document.body || $('panelSector').contains(a)
    || a.closest?.('#zonas, #resumenes, #chipsSector, #decision');
  app.sector = null;
  repinta();
  if (volver && app.abridor) document.querySelector(app.abridor)?.focus({ preventScroll: true });
}

/* --------------------------------------------------------------- arranque */

async function inicia() {
  reloj();
  // Lo observado no depende del relieve ni de la previsión: arranca ya.
  iniciaAhora($('ahora'));
  let paquete;
  try {
    paquete = await cargar();
  } catch (e) {
    $('subtitulo').innerHTML = `<span class="mu-sindato">No se ha podido cargar el relieve: ${e.message}</span>`;
    return;
  }
  app.pano = paquete.panorama;
  app.prevision = paquete.prevision;
  app.nieve = paquete.nieve;
  app.pistasSol = paquete.pistasSol;
  app.laminas = paquete.laminas;
  app.escenarios = escenarios(app.pano);

  construyeSVG(app.pano, $('muSVG'));
  app.vida = new Vida($('muVida'), app.pano);
  // La versión en la URL evita que el navegador sirva un ráster viejo de otro
  // tamaño cuando se regenera el panorama.
  const version = encodeURIComponent(app.pano.generado_en || '1');
  // La proporción de la escena la manda el panorama, no el CSS. Estaba fijada
  // a mano (1760/829); al cambiar el encuadre de cámara la imagen pasó a otra
  // proporción y, con object-fit: fill, las láminas se aplastaban.
  $('escenaWrap').style.setProperty('--prop', `${app.pano.ancho} / ${app.pano.alto}`);
  // Y en número, para que el CSS pueda limitar el ancho por el alto.
  document.documentElement.style.setProperty('--prop-n', String(app.pano.ancho / app.pano.alto));
  app.sup = await new Superficie(app.pano)
    .carga(new URL(`../datos/${app.pano.raster.fichero}?v=${version}`, import.meta.url).href);
  app.mundo = new Mundo($('escena'), app.pano, app.sup, paquete.laminas);
  window.__mundo = app.mundo;   // sonda para ver_mundo.js / perfilado

  construyeZonas(app.pano, $('zonas'), seleccion, id => {
    for (const z of $('zonas').children) {
      if (z.dataset.sel !== 'si') z.dataset.activo = z.dataset.sector === id ? 'si' : 'no';
    }
    for (const c of $('resumenes').children) {
      c.style.transform = c.dataset.sector === id
        ? 'translateX(-50%) translateY(-3px)' : 'translateX(-50%)';
    }
  });

  if (!app.prevision) {
    // Se conserva el relieve y se dice que no hay meteorología. Nunca se
    // sustituye en silencio por datos de demostración.
    app.fuente = app.escenarios[0].id;
    $('subtitulo').innerHTML =
      `${ui.sello('demo')} Sin previsión disponible (${paquete.errorMeteo}). ` +
      `Se muestra un escenario simulado.`;
  }

  app.perillas = Object.fromEntries(app.pano.sectores.map(s => [s.id, { ...PERILLAS_DEFECTO }]));
  // Los escenarios de demostración son datos inventados: fuera de la
  // portada. Salen con ?demo, o sin previsión, cuando lo que se ve ya es un
  // escenario y hay que poder saber cuál.
  $('demo').hidden = !new URLSearchParams(location.search).has('demo') && !!app.prevision;
  leeURL();
  controles();
  iniciaEditor();
  pintaControles();
  ponPantalla(pantallaDeURL(), { foco: false });
  repinta();
  app.mundo.arranca();

  // Pantallas: las abre la dirección (pestañas, enlaces, «atrás»).
  addEventListener('hashchange', () => ponPantalla(pantallaDeURL()));
  $('hojaAsa').addEventListener('click', () =>
    ponTamHoja($('hoja').dataset.tam === 'completa' ? 'media' : 'completa'));
  // Los botones de sector de la tarjeta «¿Se esquía?» abren su panel.
  $('decision').addEventListener('click', e => {
    const b = e.target.closest('button[data-sector]');
    if (b) seleccion(b.dataset.sector);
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
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (app.sector) cierraPanel();
    else if (app.pantalla !== 'mapa') location.hash = 'mapa';
  });
  ui.teclasDeGrupo(document);

  // Ajustes
  $('btnAjustes').addEventListener('click', () => {
    const p = $('panelAjustes');
    p.hidden = !p.hidden;
    $('btnAjustes').setAttribute('aria-expanded', String(!p.hidden));
  });
  $('optAnim').addEventListener('change', e => {
    if (e.target.checked) app.mundo.arranca(); else app.mundo.para();
  });
  $('optCurvas').addEventListener('change', e => {
    $('escena').dataset.curvas = e.target.checked ? 'si' : 'no';
  });
  // La capa «Pistas» no enciende y apaga el trazado: cambia el gris de bajo
  // contraste por el color de dificultad, como pide el libro de marca.
  $('optPistas').addEventListener('change', e => {
    $('escena').dataset.pistas = e.target.checked ? 'color' : 'gris';
  });
  // Alto contraste para leer a pleno sol: texto más oscuro, sin velos
  // translúcidos. Es de la persona, no del día: se recuerda.
  const contraste = on => {
    document.documentElement.dataset.contraste = on ? 'alto' : '';
    $('optContraste').checked = on;
  };
  contraste(guardado('cota.contraste', '') === 'alto');
  $('optContraste').addEventListener('change', e => {
    contraste(e.target.checked);
    guarda('cota.contraste', e.target.checked ? 'alto' : 'normal');
  });

  // En pantalla estrecha la estación no cabe legible: se recorre en
  // horizontal, que es mejor que encogerla hasta no leerse.
  const ajustaModo = () => {
    const estrecho = esMovil();
    const antes = $('escenaWrap').dataset.modo;
    $('escenaWrap').dataset.modo = estrecho ? 'recorrer' : 'ajustar';
    // Sólo al pasar a recorrer: cada «resize» del teléfono (la barra del
    // navegador que aparece) devolvía la vista a Baqueira.
    if (estrecho && antes !== 'recorrer') {
      // arranca centrado en Baqueira, que es el corazón de la estación
      const w = $('escenaWrap');
      const bq = app.pano.sectores.find(s => s.id === 'baqueira');
      if (bq) w.scrollLeft = (bq.cx / app.pano.ancho) * w.scrollWidth - w.clientWidth / 2;
    }
  };
  ajustaModo();
  ui.ponPalitos($('resumenes'), app.pano);   // el primer pintado fue antes de fijar el modo
  addEventListener('resize', () => {
    ajustaModo();
    ui.ponPalitos($('resumenes'), app.pano);
  }, { passive: true });
  // En el escritorio la hoja estrecha el mapa sin que cambie la ventana: el
  // cielo (cielo.js) y los palitos sólo escuchan «resize».
  let anchoEscena = $('escenaWrap').clientWidth;
  new ResizeObserver(() => {
    const w = $('escenaWrap').clientWidth;
    if (w === anchoEscena) return;
    anchoEscena = w;
    dispatchEvent(new Event('resize'));
  }).observe($('escenaWrap'));

  // No gastar batería pintando una pestaña que nadie ve.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) app.mundo.para();
    else if ($('optAnim').checked) app.mundo.arranca();
  });

  $('fuentes').innerHTML =
    'Relieve: Instituto Geográfico Nacional, MDT05 (5 m), CC BY 4.0. · ' +
    'Pistas y remontes: OpenStreetMap, ODbL. · ' +
    (app.prevision ? `Meteorología: ${app.prevision.atribucion}. ${app.prevision.metodo}` : '');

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
      repinta();
    } catch { /* sin red: se queda lo que había, que dice de qué hora es */ }
  };
  setInterval(refresca, 30 * 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - pedidaEn > 30 * 60000) refresca();
  });

  // Sin cobertura se avisa de qué hora es lo que se ve; al volver, se pide
  // lo nuevo enseguida.
  const avisoConexion = () => {
    const sin = !navigator.onLine;
    $('sinConexion').hidden = !sin;
    if (sin) $('sinConexion').textContent = app.prevision
      ? `Sin conexión. Lo que ves es la última previsión guardada: modelo ${haceCuanto(app.prevision.generado_en)}.`
      : 'Sin conexión y sin previsión guardada.';
  };
  addEventListener('offline', avisoConexion);
  addEventListener('online', () => { avisoConexion(); refresca(); });
  avisoConexion();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
  }
}

inicia();
