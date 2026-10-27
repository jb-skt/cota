/* COTA · arranque y estado de la aplicación.
 *
 * Un solo estado manda sobre todo: qué fuente (previsión real o escenario),
 * qué hora, qué sector y qué cota. Cada cambio recalcula el modelo y repinta
 * mapa, tarjeta, hoja y pantallas desde el mismo objeto.
 *
 * Tres vistas (Hoy · Mi plan · Previsión) con dirección propia (#/hoy,
 * #/plan, #/prevision); Travesía es otro modo, en su página. Sector, hora y
 * cota son de toda la aplicación: se conservan al cambiar de vista.
 */

import { cargar, recargaPrevision, indiceDeHora, instanteDe, escenarios, operativaReal, operativaDemo,
         documentoDemo, PRESETS, PERILLAS_DEFECTO } from './datos.js';
import { normaliza, luzDe } from './meteo.js';
import { construyeSVG, construyeZonas, Superficie } from './panorama.js';
import { Mundo } from './cielo.js';
import * as ui from './ui.js';
import { pintaDia, pintaPrevision, partes, sueloDelDia, nombreDia } from './prevision.js';
import { pintaSemana, tramosDeLaSemana, tiraSemana, botonTabla } from './semana.js';
import { iniciaAhora } from './ahora.js';
import { pintaRuta, precalculaRuta, ENTRADAS, NIVELES_ESQUI } from './ruta.js';
import { Vida, cedeAlTiempo } from './vida.js';
import { pintaTarjeta, pintaEtiquetas, pintaLista, pintaHojaSector, pintaComparar, leyendaHTML,
         NOMBRE_COTA } from './hoy.js';
import { pintaSelectorEstacion } from './estaciones.js';

const $ = id => document.getElementById(id);

// El laboratorio de escenarios (lab.html) usa este mismo código con datos
// inventados y nunca con la previsión real. En la portada no hay simulador:
// ?demo, la dirección de antes, lleva al laboratorio.
const LAB = document.body.classList.contains('mu-lab');
if (!LAB && new URLSearchParams(location.search).has('demo')) {
  const q = new URLSearchParams(location.search); q.delete('demo');
  location.replace(`lab.html${q.toString() ? `?${q}` : ''}`);
}
const ocultaEditor = () => { if ($('editor')) $('editor').hidden = true; };

const app = {
  pano: null, prevision: null, nieve: null, escenarios: [],
  fuente: 'real', offset: 0, mundo: null, sup: null,
  // Editor de escenarios: perillas por sector y hora. Mientras esté activo,
  // el documento se construye desde aquí en vez de leer un preset.
  editor: false, horaDemo: 12, perillas: null, edSector: 'todos',
  // Qué día resume «El día en la estación».
  dia: null,
  // Sector y cota de toda la aplicación (mapa, hoja, previsión, modelos), y
  // las opciones de la previsión. Sector y cota se recuerdan en el navegador
  // (también los lee modelos.html).
  prev: { sector: guardado('cota.vista.sector', 'baqueira'), nivel: guardado('cota.vista.cota', 'media'),
          // tabla: falso, sólo la tira de días; verdadero, la tabla entera.
          paso: 1, vista: 'tramos', tabla: false,
          // Día elegido en la tira (nivel 2); null: el primero con esquí.
          dia: null },
  // Mi plan: dónde aparca y qué nivel tiene. Se recuerda en el navegador,
  // porque es de la persona, no del día.
  ruta: { inicio: guardado('cota.ruta.inicio', 'baqueira'),
          nivel: guardado('cota.ruta.nivel', 'intermedio'), sel: 0,
          completo: false,
          // Alternativa (A: condiciones; B: kilómetros), hora de inicio y
          // duración (null: ahora y hasta el cierre) y preferencias.
          objetivo: 'A', desdeMin: null, durMin: null,
          ...prefsPlan() },
  pistasSol: null,
  // Vista abierta y, en Hoy, estado de la hoja, lista, leyenda y comparación.
  vista: 'hoy', hoja: 'intermedio', lista: false, leyenda: false, comparar: null,
};

function prefsPlan() {
  try {
    const p = JSON.parse(localStorage.getItem('cota.ruta.prefs') || '{}');
    return { sinNegras: !!p.sinNegras, zonas: Array.isArray(p.zonas) ? p.zonas : [] };
  } catch { return { sinNegras: false, zonas: [] }; }
}

function guardado(clave, defecto) {
  try { return localStorage.getItem(clave) || defecto; } catch { return defecto; }
}
function guarda(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* modo privado: sin memoria */ }
}

/* ------------------------------------------------------------------ reloj */

function reloj() {
  const f = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  });
  const pinta = () => { $('reloj').textContent = f.format(new Date()); };
  pinta();
  setInterval(pinta, 20000);
}

/** Horas desde que se generó la previsión. Se actualiza cada 6 h: con
 *  más de 9 h puede estar desactualizada; con más de 36 h no se recomienda
 *  nada a partir de ella. */
const edadHoras = doc => (Date.now() - new Date(doc.generado_en).getTime()) / 3600000;
const VIEJA_H = 9;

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

const esReal = () => app.fuente === 'real' && !app.editor && !!app.prevision;

function indiceActivo(doc) {
  if (!doc) return 0;
  if (app.editor || app.fuente !== 'real') return 0;
  const base = indiceDeHora(doc, new Date());
  return Math.max(0, Math.min(doc.horas.length - 1, base + app.offset));
}

function fechaDe(doc, i) {
  return doc ? instanteDe(doc.horas[i], doc.zona_horaria) : new Date();
}

const esMovil = () => innerWidth < 1000;

/* ---------------------------------------------------------------- vistas */

// Las direcciones de antes siguen valiendo: #hero, #mapa, #ahora y #hoy
// abren Hoy (las dos últimas, con su bloque a la vista); #ruta, Mi plan;
// #prevision, Previsión; #modelos, la comparación de modelos.
const VISTAS = { hoy: 'Hoy', plan: 'Mi plan', prevision: 'Previsión' };
const VIEJAS = { '': ['hoy'], hero: ['hoy'], mapa: ['hoy'], ahora: ['hoy', 'ahora'], hoy: ['hoy', 'dia'],
                 ruta: ['plan'], prevision: ['prevision'], modelos: ['prevision', 'modelos'] };

function rutaDeURL() {
  if (LAB) return { vista: 'hoy', sub: null };
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('/')) {
    const [v, sub] = h.slice(1).split('/');
    return v in VISTAS ? { vista: v, sub: sub || null } : { vista: 'hoy', sub: null };
  }
  const [vista, sub] = VIEJAS[h] || ['hoy'];
  return { vista, sub: sub || null, vieja: h !== '' };
}

/** Abre una vista. Lo que no se ve no se pinta (ni se anima el cielo):
 *  al abrirla se pinta su bloque, que se salta si nada cambió. */
function ponVista({ vista, sub, vieja }, { foco = true } = {}) {
  if (vieja) {
    // La dirección vieja se cambia por la nueva sin añadir un paso al historial.
    const nueva = `#/${vista}${sub === 'modelos' ? '/modelos' : ''}`;
    try { history.replaceState(history.state, '', `${location.pathname}${location.search}${nueva}`); } catch { /* igual */ }
  }
  const antes = app.vista;
  app.vista = vista;
  $('app').dataset.vista = vista;
  for (const v of document.querySelectorAll('.mu-vista')) v.hidden = v.dataset.vista !== vista;
  for (const a of $('nav').querySelectorAll('a[data-vista]')) {
    if (a.dataset.vista === vista && !LAB) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = LAB ? 'COTA · Laboratorio de escenarios' : `COTA · ${VISTAS[vista]} · Baqueira Beret`;
  if (app.mundo) {
    if (vista === 'hoy' && $('optAnim').checked && !document.hidden) app.mundo.arranca();
    else if (vista !== 'hoy') app.mundo.para();
  }
  if (!app.pano) return;
  if (vista === 'hoy') {
    // El mapa estaba oculto: el cielo y los palitos se miden de nuevo.
    if (antes !== 'hoy') dispatchEvent(new Event('resize'));
    repinta();
    if (sub === 'ahora' || sub === 'dia') {
      ponHoja('expandido');
      requestAnimationFrame(() => $(sub === 'ahora' ? 'ahora' : 'hoy').scrollIntoView({ block: 'start' }));
    }
  } else if (app.prevision) {
    repinta(vista === 'plan' ? 'ruta' : 'prevision');
  } else {
    $(vista === 'plan' ? 'ruta' : 'prevision').innerHTML =
      '<p class="mu-sindato">Sin previsión disponible: esta vista no tiene datos que enseñar.</p>';
  }
  if (vista === 'prevision') { if (sub === 'modelos') abreModelos(); else cierraModelos(); }
  if (foco && antes !== vista) $(`vista${vista[0].toUpperCase()}${vista.slice(1)}`).focus({ preventScroll: true });
}

const visible = bloque => (bloque === 'hoy' ? app.vista === 'hoy'
  : bloque === 'ruta' ? app.vista === 'plan' : app.vista === 'prevision');

/* ---------------------------------------------------------------- la hoja */

const ESTADOS_HOJA = ['cerrado', 'intermedio', 'expandido'];
const TXT_ASA = { cerrado: 'Abrir la hoja del sector', intermedio: 'Ver el detalle del sector', expandido: 'Reducir la hoja' };

/** Cerrada, intermedia o expandida. En el escritorio la hoja es el panel
 *  izquierdo y se ve siempre entera; el estado sólo cuenta en el teléfono. */
function ponHoja(estado) {
  app.hoja = estado;
  $('hoja').dataset.estado = estado;
  $('hojaAsa').setAttribute('aria-expanded', String(estado === 'expandido'));
  $('hojaAsaTxt').textContent = TXT_ASA[estado];
  $('hojaReducir').hidden = estado !== 'expandido';
  $('hojaCerrar').hidden = estado === 'cerrado';
  if (estado !== 'expandido') $('hojaScroll').scrollTop = 0;
  // El detalle se dejó sin pintar mientras la hoja no estaba expandida.
  else if ($('hojaSector').querySelector('.mu-hs__exp[data-pendiente]')) repinta();
}

const subeHoja = () => ponHoja(ESTADOS_HOJA[Math.min(2, ESTADOS_HOJA.indexOf(app.hoja) + 1)]);
const bajaHoja = () => ponHoja(ESTADOS_HOJA[Math.max(0, ESTADOS_HOJA.indexOf(app.hoja) - 1)]);

/** Deslizar el asa arriba o abajo cambia de estado; pulsarla, también. Los
 *  mismos cambios tienen botones: el gesto nunca es la única forma. */
function gestoHoja() {
  const cab = $('hoja').querySelector('.mu-hoja__cab');
  let y0 = null;
  cab.addEventListener('pointerdown', e => {
    if (e.target.closest('.mu-hoja__b')) return;
    y0 = e.clientY;
    // El dedo sale del asa al deslizar: sin capturarlo, el «pointerup» se perdía.
    cab.setPointerCapture?.(e.pointerId);
  }, { passive: true });
  cab.addEventListener('pointerup', e => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    y0 = null;
    if (dy < -30) subeHoja();
    else if (dy > 30) bajaHoja();
    else if (e.target.closest('#hojaAsa')) (app.hoja === 'expandido' ? bajaHoja : subeHoja)();
  });
  cab.addEventListener('pointercancel', () => { y0 = null; });
  // Con teclado, Intro sobre el asa (el clic de puntero lo atiende pointerup).
  $('hojaAsa').addEventListener('click', e => { if (e.detail === 0) (app.hoja === 'expandido' ? bajaHoja : subeHoja)(); });
  for (const b of $('hoja').querySelectorAll('.mu-hoja__b')) b.addEventListener('click', () => ponHoja(b.dataset.estado));
}

/* -------------------------------------------------------- estado en la URL */

// Lo que se está mirando va en la dirección, para poder compartirlo o
// volver a ello. Sólo se escribe lo que no es el valor por defecto, con
// replaceState (no llena el historial) y sin tocar el #ancla ni las claves
// de otros componentes (mod_* es de la comparación de modelos).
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
  // Lo guardado puede ser de otra versión: si no vale, el de por defecto.
  if (!sectores.includes(app.prev.sector)) app.prev.sector = PV_DEFECTO.sector;
  if (!COTAS_PREV.includes(app.prev.nivel)) app.prev.nivel = PV_DEFECTO.nivel;
  // ?sector= era el panel abierto: ahora elige el sector y abre su hoja.
  if (vale('sector', sectores)) { app.prev.sector = q.get('sector'); app.hoja = 'expandido'; }
  app.prev.sector = vale('prev_sector', sectores) ?? app.prev.sector;
  app.prev.nivel = vale('prev_cota', COTAS_PREV) ?? app.prev.nivel;
  app.prev.paso = Number(vale('prev_paso', ['1', '3']) ?? app.prev.paso);
  app.prev.vista = vale('prev_vista', ['tramos', 'horas']) ?? app.prev.vista;
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('prev_dia') || '')) app.prev.dia = q.get('prev_dia');
  // Un enlace a la vista horaria es un enlace a la tabla abierta.
  app.prev.tabla = q.get('prev_tabla') === '1' || app.prev.vista === 'horas' || app.prev.tabla;
  app.ruta.completo = q.get('plan') === 'completo' || q.has('etapa') || app.ruta.completo;
  // Un enlace compartido manda en esta visita, pero no pisa lo que la
  // persona tiene guardado como su aparcamiento y su nivel.
  app.ruta.inicio = vale('aparco', ENTRADAS.map(e => e.id)) ?? app.ruta.inicio;
  app.ruta.nivel = vale('nivel', NIVELES_ESQUI.map(n => n.id)) ?? app.ruta.nivel;
  if (q.get('plan_alt') === 'B') app.ruta.objetivo = 'B';
  const hm = /^(\d{2}):(\d{2})$/.exec(q.get('plan_desde') || '');
  if (hm) app.ruta.desdeMin = Number(hm[1]) * 60 + Number(hm[2]);
  if (['120', '180', '240', '300'].includes(q.get('plan_dur'))) app.ruta.durMin = Number(q.get('plan_dur'));
  if (q.get('plan_sin_negras') === '1') app.ruta.sinNegras = true;
  if (q.has('plan_zonas')) app.ruta.zonas = q.get('plan_zonas').split(',').filter(z => sectores.includes(z));
  const etapa = Number(q.get('etapa'));
  if (Number.isInteger(etapa) && (etapa > 0 || etapa === -1)) app.ruta.sel = etapa;  // -1: todos cerrados
}

function escribeURL() {
  if (!app.pano) return;
  const q = new URLSearchParams(location.search);
  const pon = (clave, valor, defecto) => {
    if (valor == null || valor === defecto) q.delete(clave); else q.set(clave, valor);
  };
  pon('hora', esReal() && app.offset !== 0 ? app.prevision.horas[indiceActivo(app.prevision)] : null);
  pon('dia', app.dia);
  q.delete('sector');
  pon('prev_sector', app.prev.sector, PV_DEFECTO.sector);
  pon('prev_cota', app.prev.nivel, PV_DEFECTO.nivel);
  pon('prev_paso', String(app.prev.paso), String(PV_DEFECTO.paso));
  pon('prev_vista', app.prev.vista, PV_DEFECTO.vista);
  pon('prev_tabla', app.prev.tabla && app.prev.vista !== 'horas' ? '1' : null);
  pon('prev_dia', app.prev.dia);
  pon('plan', app.ruta.completo ? 'completo' : null);
  pon('aparco', app.ruta.inicio, RUTA_DEFECTO.inicio);
  pon('nivel', app.ruta.nivel, RUTA_DEFECTO.nivel);
  pon('etapa', app.ruta.completo && app.ruta.sel ? String(app.ruta.sel) : null);
  pon('plan_alt', app.ruta.objetivo, 'A');
  pon('plan_desde', app.ruta.desdeMin == null ? null
    : `${String(Math.floor(app.ruta.desdeMin / 60)).padStart(2, '0')}:${String(app.ruta.desdeMin % 60).padStart(2, '0')}`);
  pon('plan_dur', app.ruta.durMin == null ? null : String(app.ruta.durMin));
  pon('plan_sin_negras', app.ruta.sinNegras ? '1' : null);
  pon('plan_zonas', app.ruta.zonas.length ? app.ruta.zonas.join(',') : null);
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
const REPINTADOS = ['ahora', 'hoy', 'ruta', 'prevision', 'hojaSector', 'resumenes', 'etiquetasMapa',
                    'decision', 'listaSectores', 'comparar', 'segCota'];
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
 *  lo que queda por encima puede crecer o encoger y el botón pulsado
 *  saltaba; se devuelve la vista a donde estaba ese botón. */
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

/** Repinta todo, o sólo los bloques nombrados ('hoy', 'ruta', 'prevision')
 *  cuando lo pulsado no afecta a más. */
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
  if (!doc) {
    // Sin previsión: el relieve sin tiempo y la tarjeta lo dice. Ni un valor
    // de sustitución.
    pintaTarjeta($('decision'), null, app.pano, normaliza, { error: app.errorMeteo });
    $('hojaSector').innerHTML = '<p class="mu-hs__nota">Sin previsión disponible: no hay datos del sector que enseñar.</p>';
    return;
  }
  const i = indiceActivo(doc);
  const estado = normaliza(doc, i);
  const fecha = fechaDe(doc, i);
  const luz = luzDe(estado, fecha);
  const operativa = doc.origen === 'demo'
    ? operativaDemo(app.pano)
    : operativaReal(app.pano, app.nieve, doc);
  const real = esReal();
  const iAhora = real ? indiceDeHora(doc, new Date()) : 0;
  const suelo = sueloDelDia(doc, partes(doc.horas[i]).fecha, iAhora, normaliza);
  const sector = app.prev.sector, nivel = app.prev.nivel;

  if (app.vista === 'hoy') {
    // La nieve acumulada medida decide si el viento puede levantar nieve en
    // las crestas; los escenarios no la traen y sólo cuenta lo que nieva.
    app.mundo.aplica(estado, luz, { nieveAcumuladaCm: doc.nieve_suelo?.cm ?? null });
    // Esquiadores del instante mirado y, encima, que el tiempo mande.
    const notaVida = app.vida.afluencia(fecha, doc.afluencia || null);
    cedeAlTiempo($('escena'), estado);
    // Sin parte oficial por remonte, los vehículos están quietos (libro §15).
    $('notaVida').textContent = `${notaVida} Remontes: sin parte oficial, vehículos quietos.`;
  }
  // Resúmenes sobre el cielo en el escritorio, etiquetas en el teléfono: la
  // otra pieza está oculta y pintarla costaba en cada cambio de hora.
  if (esMovil()) pintaEtiquetas($('etiquetasMapa'), app.pano, estado, nivel, sector, suelo);
  else ui.pintaResumenes($('resumenes'), app.pano, estado, luz, sector, nivel);
  if (app.lista) pintaLista($('listaSectores'), app.pano, estado, nivel, sector, suelo, luz);
  pintaHojaSector($('hojaSector'), { doc: real ? doc : null, pano: app.pano, estado, i: real ? i : -1, iAhora,
    sector, nivel, suelo, operativa, luz, normaliza, haceCuanto: haceCuanto(doc.generado_en), simulado: !real,
    // En el teléfono el detalle sólo se ve con la hoja expandida: hasta
    // entonces no se pinta.
    conDetalle: !esMovil() || app.hoja === 'expandido' });
  if (app.comparar) {
    pintaComparar($('comparar'), { pano: app.pano, estado, nivel, a: app.comparar.a, b: app.comparar.b, suelo, operativa });
  }
  pintaCota();
  pintaBloquesPrevision(real ? i : -1);

  const hora = new Intl.DateTimeFormat('es-ES', {
    weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  }).format(fecha);
  const esc = app.editor ? { titulo: doc.titulo, descripcion: doc.descripcion }
                         : app.escenarios.find(e => e.id === app.fuente);
  // El titular dice de qué momento es la montaña: «ahora» sólo si lo es.
  $('cuandoTit').textContent = esc ? 'simulada' : app.offset === 0 ? 'ahora' : etiquetaHora(doc, i);
  ui.pintaEstado($('estadoDatos'), doc,
    esc ? 'Datos del tiempo inventados' : `${hora} · modelo ${haceCuanto(doc.generado_en)}`);
  $('subtitulo').innerHTML = esc
    ? `${ui.sello('demo')} · <b>${esc.titulo}</b>. ${esc.descripcion}`
    : `${ui.sello('prevision')} · Modelo COTA: GFS, IFS e ICON-EU bajados a la altitud real de 12 puntos de la estación. No es observación.`;
  $('notaEscena').textContent = esc
    ? 'Escenario simulado sobre el relieve real. Los valores del tiempo son inventados.' : '';

  $('credito').innerHTML =
    `Relieve: <b>IGN · MDT05 (5 m)</b>, en proyección oblicua paralela con la altura exagerada ` +
    `${String(app.pano.proyeccion.exageracion_vertical).replace('.', ',')}×. Pistas y remontes: <b>OpenStreetMap</b> (ODbL). ` +
    `Meteorología: <b>${app.prevision ? 'motor COTA (GFS · IFS · ICON-EU)' : 'no disponible'}</b>. ` +
    `Sol y luna calculados para 42,70° N 0,96° E. ` +
    `La posición del astro sobre la panorámica es aproximada: en una proyección ` +
    `paralela no existe una posición exacta en pantalla.`;

  // El sector elegido, destacado en el mapa (filete y fondo, no sólo color:
  // la hoja y las etiquetas lo nombran).
  for (const z of $('zonas').children) {
    z.dataset.sel = z.dataset.sector === sector ? 'si' : 'no';
    z.setAttribute('aria-pressed', String(z.dataset.sector === sector));
  }
}

/** El día y la previsión leen siempre la previsión real: un escenario de
 *  demostración cambia la montaña, no el pronóstico. iSel es la hora que
 *  enseña ahora el mapa (-1 si es un escenario). */
function pintaBloquesPrevision(iSel) {
  const doc = app.prevision;
  const iAhora = doc ? indiceDeHora(doc, new Date()) : 0;
  pintaTarjeta($('decision'), doc, app.pano, normaliza,
    { iAhora, i: iSel >= 0 ? iSel : iAhora, simulado: LAB || (!!doc && iSel < 0), haceCuanto: doc ? haceCuanto(doc.generado_en) : '',
      viejo: doc ? edadHoras(doc) : 0 });
  if (!doc) return;
  const ctx = { doc, iAhora, iSel };
  // Sólo la vista abierta: las otras se pintan al abrirlas.
  if (visible('hoy')) pintaHoy(ctx);
  // El plan y los tramos no dependen del momento mirado: cambiar la hora
  // los repintaba enteros para dejarlos igual.
  if (visible('ruta') && !igualQueLoPintado('ruta', doc, firmaPlan(ctx))) pintaPlan(ctx);
  else if (!visible('ruta')) precalculaRuta(doc, app.pano, app.pistasSol,
    { ...app.ruta, fecha: app.dia, iAhora, afluencia: doc.afluencia || null });
  if (visible('prevision')) pintaPrev(ctx);
}

// Lo último que pintó cada bloque: el documento y una firma de sus opciones.
const pintado = {};
function igualQueLoPintado(bloque, doc, firma) {
  const u = pintado[bloque];
  return !!u && u.doc === doc && u.firma === firma && $(bloque).childElementCount > 0;
}
const firmaPlan = ({ iAhora }) => JSON.stringify([app.dia, iAhora, app.ruta, laminaDeMediodia()]);
const firmaTramos = ({ iAhora }) => JSON.stringify([iAhora, app.prev.sector, app.prev.nivel, app.prev.tabla, app.prev.dia]);

/** Lo mismo que calcula pintaTodo para estos bloques, para repintar uno solo. */
function contextoBloques() {
  const doc = app.prevision;
  const activo = documentoActivo();
  const iSel = activo && esReal() ? indiceActivo(activo) : -1;
  return { doc, iAhora: indiceDeHora(doc, new Date()), iSel };
}

// «El día» sólo depende del día elegido y de la hora actual; la hora mirada
// sólo cambia el resaltado de la rejilla.
const firmaHoy = ({ iAhora }) => JSON.stringify([app.dia, iAhora]);

function pintaHoy({ doc, iAhora, iSel }) {
  if (igualQueLoPintado('hoy', doc, firmaHoy({ iAhora }))) {
    for (const b of $('hoy').querySelectorAll('.pv-celda')) b.classList.toggle('is-sel', Number(b.dataset.i) === iSel);
    return;
  }
  pintado.hoy = { doc, firma: firmaHoy({ iAhora }) };
  pintaDia($('hoy'), doc, app.pano, normaliza, {
    fecha: app.dia, iAhora, iSel,
    alElegirDia: f => { app.dia = f; repinta('hoy'); },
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
      for (const k of ['objetivo', 'desdeMin', 'durMin', 'sinNegras', 'zonas']) if (k in v) app.ruta[k] = v[k];
      if ('sinNegras' in v || 'zonas' in v) guarda('cota.ruta.prefs', JSON.stringify({ sinNegras: app.ruta.sinNegras, zonas: app.ruta.zonas }));
      // «Recalcular» vale para este pintado, no es un estado.
      app.ruta.recalcula = !!v.recalcula;
      repinta('ruta');
      app.ruta.recalcula = false;
      if (v.completo) aparece($('ruta').querySelector('.rt-cuerpo'));
    },
    // El plan se calcula aparte (ruta_calculo.js): cuando llega, sólo él.
    alListo: () => repinta('ruta'),
    alVerHora: k => { verHora(k); location.hash = '#/hoy'; },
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
      if (v.nivel !== app.prev.nivel) ponCota(v.nivel, false);
      // La tabla aparece (se despliega, cambia de vista o salta a un día).
      const aparecida = v.tabla && (!app.prev.tabla || v.vista !== app.prev.vista || v.irA);
      Object.assign(app.prev, v);
      repinta('prevision');
      if (aparecida) aparece(cont.querySelector('.pv-tabla-wrap'));
    },
    alElegirHora: k => { verHora(k); location.hash = '#/hoy'; },
    // Nivel 3: los modelos, en este punto y ese día.
    alModelos: fecha => { app.modelosDia = fecha; location.hash = '#/prevision/modelos'; },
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

/** Lo que se despliega a petición entra con un fundido corto: sólo
 *  opacidad, con WAAPI. Mismos valores que --dur-panel y --ease-out del
 *  CSS. Con movimiento reducido, de golpe. */
const MOV_REDUCIDO = matchMedia('(prefers-reduced-motion: reduce)');
function aparece(el) {
  if (!el || MOV_REDUCIDO.matches) return;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
}

/** El sector elegido es el de toda la aplicación: lo cambian el mapa, la
 *  lista, la tarjeta, la hoja, la rejilla del día y la previsión. */
function ponSectorPrev(id) {
  app.prev.sector = id;
  guarda('cota.vista.sector', id);
}

/** La cota de toda la aplicación: mapa, hoja, lista, comparación y
 *  previsión. */
function ponCota(nivel, repintar = true) {
  app.prev.nivel = nivel;
  guarda('cota.vista.cota', nivel);
  if (repintar) repinta();
}

function pintaCota() {
  const s = app.pano.sectores.find(x => x.id === app.prev.sector);
  $('segCota').innerHTML = COTAS_PREV.map(n => `<button type="button" data-cota="${n}" aria-pressed="${n === app.prev.nivel}"
    title="Cota ${n}${s?.cotas?.[n]?.m ? `: ${s.cotas[n].m} m en ${s.nombre}` : ''}">${NOMBRE_COTA[n]}</button>`).join('');
}

/** La lámina del relieve a mediodía: fondo del mapa del plan. */
function laminaDeMediodia() {
  const l = app.laminas?.laminas?.filter(x => !x.noche) || [];
  if (!l.length) return null;
  const m = l.reduce((a, b) => (Math.abs(parseInt(b.hora) - 13) < Math.abs(parseInt(a.hora) - 13) ? b : a));
  return new URL(`../datos/relieve/${m.fichero}`, import.meta.url).href;
}

/** Lleva el mapa a una hora concreta de la previsión. En el teléfono, si la
 *  hoja tapaba la montaña, baja. */
function verHora(k) {
  app.fuente = 'real';
  app.editor = false; ocultaEditor();
  app.offset = k - indiceDeHora(app.prevision, new Date());
  pintaControles();
  repinta();
  if (esMovil() && app.hoja === 'expandido') ponHoja('intermedio');
}

function etiquetaHora(doc, i) {
  const p = partes(doc.horas[i]);
  const hoy = partes(doc.horas[indiceDeHora(doc, new Date())]).fecha;
  return `${p.fecha === hoy ? 'hoy' : p.corto} ${p.hora} h`;
}

/* -------------------------------------------------------------- controles */

/** Los saltos del selector temporal: Ahora, +1 h, +3 h y Tarde (las 15 h de
 *  hoy o, pasadas, las de mañana). Cualquier otra hora, en «Otra hora». */
function saltos() {
  const doc = app.prevision;
  const s = [{ id: 0, etq: 'Ahora' }, { id: 1, etq: '+1 h' }, { id: 3, etq: '+3 h' }];
  if (doc) {
    const iA = indiceDeHora(doc, new Date()), h = partes(doc.horas[iA]).hora;
    const id = h < 15 ? 15 - h : 24 - h + 15;
    if (iA + id < doc.horas.length) s.push({ id, etq: h < 15 ? 'Tarde' : 'Mañana tarde', titulo: '15 h' });
  }
  return s;
}

function segmentado(cont, opciones, activo, alPulsar) {
  cont.innerHTML = opciones.map(o =>
    `<button type="button" data-v="${o.id}" aria-pressed="${o.id === activo}"${o.titulo ? ` title="${o.titulo}"` : ''}>${o.etq}</button>`).join('');
  cont.onclick = e => {
    const b = e.target.closest('button');
    if (b) alPulsar(b.dataset.v);
  };
}

function controles() {
  segmentado($('segTiempo'), saltos(), app.offset, v => {
    app.offset = Number(v);
    app.editor = false; ocultaEditor();
    if (app.fuente !== 'real') app.fuente = 'real';
    pintaControles();
    repinta();
  });
  pintaOtraHora();
  $('selHora').onchange = e => { if (e.target.value !== '') verHora(Number(e.target.value)); };
  if (!LAB) return;
  // En el laboratorio no hay «datos reales»: sólo escenarios inventados.
  const ops = app.escenarios.map(e => ({ id: e.id, etq: e.titulo }));
  segmentado($('segEscenario'), ops, app.fuente, v => {
    app.fuente = v;
    app.editor = false; ocultaEditor();
    pintaControles();
    repinta();
  });
}

/** «Otra hora»: todas las horas de la previsión, agrupadas por día. */
function pintaOtraHora() {
  const doc = app.prevision, sel = $('selHora');
  if (!doc) { sel.innerHTML = '<option value="">Sin previsión</option>'; sel.disabled = true; return; }
  const iA = indiceDeHora(doc, new Date()), hoy = partes(doc.horas[iA]).fecha;
  const grupos = new Map();
  for (let k = iA; k < doc.horas.length; k++) {
    const p = partes(doc.horas[k]);
    if (!grupos.has(p.fecha)) grupos.set(p.fecha, []);
    grupos.get(p.fecha).push(`<option value="${k}">${String(p.hora).padStart(2, '0')}:00</option>`);
  }
  sel.innerHTML = '<option value="">Otra hora…</option>' + [...grupos].map(([f, o]) =>
    `<optgroup label="${nombreDia(f, hoy).corto}">${o.join('')}</optgroup>`).join('');
}

function pintaControles() {
  const real = app.fuente === 'real' && !app.editor;
  const fijos = saltos();
  for (const b of $('segTiempo').children) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.v) === app.offset && real));
    b.disabled = !real;
  }
  // Una hora que no es ningún salto fijo se ve elegida en «Otra hora».
  const sel = $('selHora');
  sel.disabled = !real || !app.prevision;
  sel.value = real && app.prevision && !fijos.some(s => s.id === app.offset)
    ? String(indiceActivo(app.prevision)) : '';
  if (!LAB) return;
  for (const b of $('segEscenario').children) {
    b.setAttribute('aria-pressed', String(b.dataset.v === app.fuente && !app.editor));
  }
  $('btnEditor').setAttribute('aria-expanded', String(app.editor));
  // Si hay un escenario puesto, el desplegable se queda abierto: es donde
  // está el botón para volver a los datos reales.
  $('demo').open = true;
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

/** Elige un sector: desde el mapa, sus etiquetas, la lista, la tarjeta o
 *  los resúmenes. La hoja se abre si estaba cerrada. */
function seleccion(id, { centra = false } = {}) {
  ponSectorPrev(id);
  if (app.hoja === 'cerrado') ponHoja('intermedio');
  repinta();
  if (centra) centraEn(id);
}

/** En el teléfono el mapa se recorre de lado: lleva a la vista el sector. */
function centraEn(id) {
  const w = $('escenaWrap');
  if (w.dataset.modo !== 'recorrer') return;
  const s = app.pano.sectores.find(x => x.id === id) || app.pano.sectores.find(x => x.id === 'baqueira');
  w.scrollTo({ left: (s.cx / app.pano.ancho) * w.scrollWidth - w.clientWidth / 2,
               behavior: MOV_REDUCIDO.matches ? 'instant' : 'smooth' });
}

function abreComparar() {
  const otro = app.pano.sectores.map(s => s.id).find(x => x !== app.prev.sector);
  app.comparar = { a: app.prev.sector, b: app.comparar?.b && app.comparar.b !== app.prev.sector ? app.comparar.b : otro };
  $('comparar').hidden = false;
  ponHoja('expandido');
  repinta();
  $('comparar').scrollIntoView({ block: 'start', behavior: MOV_REDUCIDO.matches ? 'instant' : 'smooth' });
  $('cmpTit')?.focus({ preventScroll: true });
}

function cierraComparar() {
  app.comparar = null;
  $('comparar').hidden = true;
  $('comparar').innerHTML = '';
}

function ponLista(on) {
  app.lista = on;
  $('btnLista').setAttribute('aria-pressed', String(on));
  $('btnLista').querySelector('span').textContent = on ? 'Mapa' : 'Lista';
  $('listaSectores').hidden = !on;
  if (on) repinta();
}

function ponLeyenda(on) {
  app.leyenda = on;
  $('btnLeyenda').setAttribute('aria-expanded', String(on));
  const l = $('leyendaMapa');
  if (on && !l.childElementCount) l.innerHTML = leyendaHTML();
  l.hidden = !on;
  if (on) l.querySelector('[data-accion="cerrar-leyenda"]').focus();
  else $('btnLeyenda').focus({ preventScroll: true });
}

/* --------------------------------------------- comparación de modelos */

// La comparación avanzada es el mismo componente de modelos.html, cargado
// sólo cuando se pide (nivel 3 de Previsión).
let modelosCargado = null;
function cargaModelos() {
  if (!modelosCargado) {
    modelosCargado = new Promise((ok, mal) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'modelos.css';
      document.head.append(css);
      const js = document.createElement('script');
      js.src = 'modelos.js'; js.onload = ok; js.onerror = mal;
      document.head.append(js);
    });
  }
  return modelosCargado;
}

async function abreModelos() {
  const cont = $('modelosAv');
  cont.hidden = false;
  if (!cont.childElementCount) cont.innerHTML = '<p class="mu-sindato" aria-busy="true">Cargando la comparación de modelos…</p>';
  try {
    await cargaModelos();
    // modelos.js es un script clásico: su «const» global no cuelga de window.
    // eslint-disable-next-line no-undef
    const M = typeof ModelosPantalla !== 'undefined' ? ModelosPantalla : window.ModelosPantalla;
    M.montarEn(cont, { cabecera: true });
    // El mismo punto y la misma hora que se miran en la aplicación.
    M.ponPunto?.(app.prev.sector, app.prev.nivel === 'baja' ? 'base' : app.prev.nivel);
    // La hora: las 12 del día elegido en Previsión, o la que enseña el mapa.
    const doc = app.prevision;
    if (doc) {
      const k = app.modelosDia ? doc.horas.indexOf(`${app.modelosDia}T12:00`) : indiceActivo(doc);
      if (k >= 0) M.ponInstante?.(doc.horas_utc?.[k]);
    }
    cont.scrollIntoView({ block: 'start', behavior: MOV_REDUCIDO.matches ? 'instant' : 'smooth' });
  } catch {
    cont.innerHTML = '<p class="mu-sindato" role="alert">No se ha podido cargar la comparación de modelos. Sigue disponible en <a href="modelos.html">modelos.html</a>.</p>';
  }
}

function cierraModelos() { $('modelosAv').hidden = true; }

/* --------------------------------------------------------------- arranque */

async function inicia() {
  reloj();
  pintaSelectorEstacion($('selEstacion'));
  // Lo observado no depende del relieve ni de la previsión: arranca ya.
  if (!LAB) iniciaAhora($('ahora'));
  let paquete;
  try {
    paquete = await cargar();
  } catch (e) {
    $('decision').innerHTML = `<p class="mu-tj__nada"><span class="mu-sindato">No se ha podido cargar el relieve: ${e.message}</span></p>`;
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
  // La proporción de la escena la manda el panorama, no el CSS.
  $('escenaWrap').style.setProperty('--prop', `${app.pano.ancho} / ${app.pano.alto}`);
  // Y en número, para que el CSS pueda encajar la escena en su área.
  document.documentElement.style.setProperty('--prop-n', String(app.pano.ancho / app.pano.alto));
  app.sup = await new Superficie(app.pano)
    .carga(new URL(`../datos/${app.pano.raster.fichero}?v=${version}`, import.meta.url).href);
  app.mundo = new Mundo($('escena'), app.pano, app.sup, paquete.laminas);
  window.__mundo = app.mundo;   // sonda para ver_mundo.js / perfilado

  construyeZonas(app.pano, $('zonas'), id => seleccion(id), id => {
    for (const z of $('zonas').children) {
      if (z.dataset.sel !== 'si') z.dataset.activo = z.dataset.sector === id ? 'si' : 'no';
    }
    for (const c of $('resumenes').children) {
      c.style.transform = c.dataset.sector === id
        ? 'translateX(-50%) translateY(-3px)' : 'translateX(-50%)';
    }
  });

  if (!app.prevision && !LAB) {
    // Se conserva el relieve y se dice que no hay meteorología. Nunca se
    // sustituye por un escenario: lo simulado vive en el laboratorio.
    app.errorMeteo = paquete.errorMeteo;
  }

  app.perillas = Object.fromEntries(app.pano.sectores.map(s => [s.id, { ...PERILLAS_DEFECTO }]));
  // Los escenarios de demostración son datos inventados: sólo con ?demo, o
  // sin previsión, cuando lo que se ve ya es un escenario y hay que poder
  // saber cuál.
  if (LAB) {
    // Nada real en el laboratorio: ni previsión ni observación.
    app.prevision = null;
    app.fuente = app.escenarios[0].id;
  }
  leeURL();
  controles();
  if (LAB) iniciaEditor();
  pintaControles();
  ponHoja(esMovil() ? app.hoja : 'expandido');
  gestoHoja();
  ponVista(rutaDeURL(), { foco: false });
  if (app.vista === 'hoy') app.mundo.arranca();

  // Vistas: las abre la dirección (pestañas, enlaces, «atrás»).
  addEventListener('hashchange', () => ponVista(rutaDeURL()));

  // Elegir sector: resúmenes del cielo, etiquetas del mapa, lista, tarjeta.
  for (const id of ['resumenes', 'etiquetasMapa']) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-sector]');
      if (b) seleccion(b.dataset.sector);
    });
  }
  $('listaSectores').addEventListener('click', e => {
    const b = e.target.closest('button[data-sector]');
    if (b) seleccion(b.dataset.sector);
  });
  $('segCota').addEventListener('click', e => {
    const b = e.target.closest('button[data-cota]');
    if (b) ponCota(b.dataset.cota);
  });
  $('decision').addEventListener('click', e => {
    if (e.target.closest('[data-accion="comparar"]')) abreComparar();
    const b = e.target.closest('button[data-sector]');
    if (b) seleccion(b.dataset.sector);
  });
  $('hojaSector').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.estado) ponHoja(b.dataset.estado);
    else if (b.dataset.accion === 'comparar') abreComparar();
    else if (b.dataset.i) verHora(Number(b.dataset.i));
  });
  $('comparar').addEventListener('click', e => {
    if (e.target.closest('[data-accion="cerrar-comparar"]')) cierraComparar();
  });
  $('comparar').addEventListener('change', e => {
    const s = e.target.closest('select[data-cmp]');
    if (!s) return;
    app.comparar[s.dataset.cmp] = s.value;
    repinta();
  });
  $('btnLista').addEventListener('click', () => ponLista(!app.lista));
  $('btnLeyenda').addEventListener('click', () => ponLeyenda(!app.leyenda));
  $('leyendaMapa').addEventListener('click', e => {
    if (e.target.closest('[data-accion="cerrar-leyenda"]')) ponLeyenda(false);
  });
  $('btnCentrar').addEventListener('click', () => centraEn(app.prev.sector));
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || app.vista !== 'hoy') return;
    if (app.leyenda) ponLeyenda(false);
    else if (app.comparar) cierraComparar();
    else if (esMovil() && app.hoja !== 'cerrado') bajaHoja();
  });
  ui.teclasDeGrupo(document);

  // Mensaje principal: hasta que se usa una de sus acciones o se cierra.
  // Se recuerda en el navegador: no se repite en cada visita.
  const bv = $('bienvenida');
  if (bv && guardado('cota.bienvenida', '') !== 'vista' && !LAB) {
    bv.hidden = false;
    bv.addEventListener('click', e => {
      const a = e.target.closest('[data-bv]');
      if (!a) return;
      bv.hidden = true;
      guarda('cota.bienvenida', 'vista');
      // «Ver condiciones de hoy» lleva a la tarjeta; el resto, a su vista.
      if (a.dataset.bv === 'hoy') requestAnimationFrame(() => $('decision').focus?.({ preventScroll: false }));
    });
  }

  // Capas
  $('btnAjustes').addEventListener('click', () => {
    const p = $('panelAjustes');
    p.hidden = !p.hidden;
    $('btnAjustes').setAttribute('aria-expanded', String(!p.hidden));
  });
  $('optAnim').addEventListener('change', e => {
    if (e.target.checked && app.vista === 'hoy') app.mundo.arranca(); else app.mundo.para();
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
    // Centrar sólo tiene sentido donde el mapa se recorre.
    $('btnCentrar').hidden = !estrecho;
    // La hoja: en el escritorio, panel siempre entero.
    if (estrecho !== (antes === 'recorrer')) ponHoja(estrecho ? 'intermedio' : 'expandido');
    // Sólo al pasar a recorrer: cada «resize» del teléfono devolvía la
    // vista a Baqueira.
    if (estrecho && antes !== 'recorrer') centraEn(app.prev.sector);
  };
  ajustaModo();
  ui.ponPalitos($('resumenes'), app.pano, 3, app.prev.nivel);   // el primer pintado fue antes de fijar el modo
  // Las etiquetas del mapa se separan según el ancho de la escena: se
  // recolocan cuando cambia (una vez por fotograma como mucho).
  let recoloca = 0;
  addEventListener('resize', () => {
    ajustaModo();
    ui.ponPalitos($('resumenes'), app.pano, 3, app.prev.nivel);
    cancelAnimationFrame(recoloca);
    recoloca = requestAnimationFrame(() => { if (app.vista === 'hoy') repinta(); });
  }, { passive: true });
  // El área del mapa cambia de tamaño sin que cambie la ventana (la hoja, la
  // tarjeta): el cielo (cielo.js) y los palitos sólo escuchan «resize».
  let anchoEscena = 0, altoEscena = 0;
  new ResizeObserver(() => {
    const w = $('escenaWrap').clientWidth, h = $('escenaWrap').clientHeight;
    if (w === anchoEscena && h === altoEscena) return;
    anchoEscena = w; altoEscena = h;
    dispatchEvent(new Event('resize'));
  }).observe($('escenaWrap'));

  // No gastar batería pintando una pestaña que nadie ve.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) app.mundo.para();
    else if ($('optAnim').checked && app.vista === 'hoy') app.mundo.arranca();
  });

  $('fuentes').innerHTML =
    'Relieve: Instituto Geográfico Nacional, MDT05 (5 m), CC BY 4.0. · ' +
    'Pistas y remontes: OpenStreetMap, ODbL. · ' +
    (app.prevision ? `Meteorología: ${app.prevision.atribucion}. ${app.prevision.metodo}` : '');

  // Refresco de la hora real cada 10 min (y de los saltos: «Tarde» cambia).
  setInterval(() => { if (app.fuente === 'real') { controles(); pintaControles(); repinta(); } }, 600000);

  // Y de los DATOS cada 30 min, o al volver a la pestaña si hace más de eso.
  // Sólo se repinta si ha llegado una previsión más nueva.
  let pedidaEn = Date.now();
  const refresca = async () => {
    pedidaEn = Date.now();
    try {
      const { prevision, nieve } = await recargaPrevision();
      if (prevision.generado_en === app.prevision?.generado_en) return;
      app.prevision = prevision;
      avisoConexion?.();
      if (nieve) app.nieve = nieve;
      controles(); pintaControles();
      repinta();
    } catch { /* sin red: se queda lo que había, que dice de qué hora es */ }
  };
  setInterval(refresca, 30 * 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - pedidaEn > 30 * 60000) refresca();
  });

  // Sin cobertura se avisa de qué hora es lo que se ve; al volver, se pide
  // lo nuevo enseguida.
  // Y con red, si la previsión es vieja (el workflow no ha publicado), se
  // dice de cuándo es: puede estar desactualizada.
  const avisoConexion = () => {
    const sin = !navigator.onLine;
    const vieja = app.prevision && edadHoras(app.prevision) > VIEJA_H;
    $('sinConexion').hidden = !sin && !vieja;
    if (sin) $('sinConexion').textContent = app.prevision
      ? `Sin conexión. Lo que ves es la última previsión guardada: modelo ${haceCuanto(app.prevision.generado_en)}.`
      : 'Sin conexión y sin previsión guardada.';
    else if (vieja) $('sinConexion').textContent =
      `La previsión es de ${haceCuanto(app.prevision.generado_en).replace('hace', 'hace')} (se publica cada 6 h): puede estar desactualizada.`;
  };
  setInterval(avisoConexion, 600000);
  addEventListener('offline', avisoConexion);
  addEventListener('online', () => { avisoConexion(); refresca(); });
  avisoConexion();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
  }
}

inicia();
