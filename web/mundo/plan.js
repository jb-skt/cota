/* COTA · el plan del día, en su propia página (plan.html).
 *
 * Antes era una sección de la portada; ahora es una página aparte, como
 * Travesía. El cálculo y el pintado son los de siempre (ruta.js); aquí sólo
 * se cargan los datos, se guarda lo que elige la persona y se repinta.
 *
 * Lo que es de la persona (aparcamiento, nivel, preferencias) se recuerda en
 * el navegador; lo que es de esta consulta (día, alternativa, horario,
 * etapa abierta) va en la dirección, para poder compartirla.
 */

import { cargar, indiceDeHora, estacionCon, vaSinParametro, PILOTO } from './datos.js';
import { urlEstacion } from './estacion.js';
import { normaliza } from './meteo.js';
import { pintaRuta, usaEstacion, quierePisadas, ENTRADAS, NIVELES_ESQUI, ORDEN, ABRE, CIERRA, estadoPorParte } from './ruta.js';
import * as ui from './ui.js';
import { vigencia, paraRuta, masReciente, vigilaParte } from './parte.js';

const $ = id => document.getElementById(id);

function guardado(clave, defecto) {
  try { return localStorage.getItem(clave) || defecto; } catch { return defecto; }
}
function guarda(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* modo privado: sin memoria */ }
}

// La estación de la visita, si tiene plan; si no, Baqueira. Se fija antes de
// leer nada: ENTRADAS y ORDEN (ruta.js) son los de esa estación.
const EST = estacionCon('plan');
usaEstacion(EST.id);
const ES_PILOTO = EST.id === PILOTO;
// El aparcamiento y las zonas son de cada estación; el nivel, de la persona.
const CLAVE_INICIO = ES_PILOTO ? 'cota.ruta.inicio' : `cota.ruta.inicio.${EST.id}`;

const DEFECTO = { inicio: ENTRADAS[0].id, nivel: 'intermedio', objetivo: 'A' };
const prefs = (() => { try { return JSON.parse(guardado('cota.ruta.prefs', '{}')) || {}; } catch { return {}; } })();

const plan = {
  dia: null,
  inicio: guardado(CLAVE_INICIO, DEFECTO.inicio),
  nivel: guardado('cota.ruta.nivel', DEFECTO.nivel),
  sel: 0,
  objetivo: DEFECTO.objetivo,
  desdeMin: null,      // null: la hora de apertura (o ahora, si es hoy)
  durMin: null,        // null: hasta el cierre
  sinNegras: !!prefs.sinNegras,
  sinComida: !!prefs.sinComida,
  // null: lo de cada nivel (sí para el principiante); true o false, lo elegido.
  soloPisadas: typeof prefs.soloPisadas === 'boolean' ? prefs.soloPisadas : null,
  zonas: Array.isArray(prefs.zonas) ? prefs.zonas.filter(z => ORDEN.includes(z)) : [],
};

const aMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const aHora = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function leeURL() {
  const q = new URLSearchParams(location.search);
  const vale = (clave, lista) => (lista.includes(q.get(clave)) ? q.get(clave) : null);
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('dia') || '')) plan.dia = q.get('dia');
  // Un enlace compartido manda en esta visita, pero no pisa lo guardado.
  plan.inicio = vale('aparco', ENTRADAS.map(e => e.id)) ?? plan.inicio;
  plan.nivel = vale('nivel', NIVELES_ESQUI.map(n => n.id)) ?? plan.nivel;
  plan.objetivo = vale('plan_alt', ['A', 'B', 'C']) ?? plan.objetivo;
  // Una hora fuera del horario de la estación no vale: se ignora.
  const desde = aMin(q.get('plan_desde'));
  if (desde != null && desde >= ABRE && desde < CIERRA) plan.desdeMin = desde;
  const dur = Number(q.get('plan_dur'));
  if (Number.isInteger(dur) && dur >= 30 && dur <= 8 * 60) plan.durMin = dur;
  if (q.has('plan_sin_negras')) plan.sinNegras = q.get('plan_sin_negras') === '1';
  if (q.has('plan_sin_comer')) plan.sinComida = q.get('plan_sin_comer') === '1';
  if (q.has('plan_pisadas')) plan.soloPisadas = q.get('plan_pisadas') === '1';
  if (q.has('plan_zonas')) plan.zonas = q.get('plan_zonas').split(',').filter(z => ORDEN.includes(z));
  const etapa = Number(q.get('etapa'));
  if (Number.isInteger(etapa) && (etapa > 0 || etapa === -1)) plan.sel = etapa;   // -1: todos cerrados
}

function escribeURL() {
  const q = new URLSearchParams();
  const pon = (clave, valor, defecto) => { if (valor != null && valor !== defecto) q.set(clave, valor); };
  pon('estacion', vaSinParametro(EST.id, 'plan') ? null : EST.id);
  pon('dia', plan.dia);
  pon('aparco', plan.inicio, DEFECTO.inicio);
  pon('nivel', plan.nivel, DEFECTO.nivel);
  pon('plan_alt', plan.objetivo, DEFECTO.objetivo);
  pon('plan_desde', plan.desdeMin == null ? null : aHora(plan.desdeMin));
  pon('plan_dur', plan.durMin == null ? null : String(plan.durMin));
  pon('plan_sin_negras', plan.sinNegras ? '1' : null);
  pon('plan_sin_comer', plan.sinComida ? '1' : null);
  pon('plan_pisadas', plan.soloPisadas == null ? null : plan.soloPisadas ? '1' : '0');
  pon('plan_zonas', plan.zonas.length ? plan.zonas.join(',') : null);
  pon('etapa', plan.sel ? String(plan.sel) : null);
  // La demostración del parte (?demo=parte) se conserva al cambiar opciones.
  pon('demo', new URLSearchParams(location.search).get('demo'));
  const qs = q.toString() ? `?${q}` : '';
  if (qs === location.search) return;
  try { history.replaceState(history.state, '', `${location.pathname}${qs}`); } catch { /* igual */ }
}

/** El enlace para compartir lo dice todo. El de la barra de direcciones calla
 *  lo que coincide con lo habitual, y quien lo abría con otro nivel u otro
 *  aparcamiento guardados veía un plan distinto del que le habían enviado. */
function enlaceCompleto(fecha, desdeMin) {
  const q = new URLSearchParams({
    dia: fecha, aparco: plan.inicio, nivel: plan.nivel, plan_alt: plan.objetivo, plan_desde: aHora(desdeMin),
    plan_sin_negras: plan.sinNegras ? '1' : '0', plan_sin_comer: plan.sinComida ? '1' : '0', plan_zonas: plan.zonas.join(','),
  });
  if (!vaSinParametro(EST.id, 'plan')) q.set('estacion', EST.id);
  if (plan.durMin != null) q.set('plan_dur', String(plan.durMin));
  q.set('plan_pisadas', quierePisadas(plan) ? '1' : '0');
  return `${location.origin}${location.pathname}?${q}`;
}

async function comparte({ fecha, desdeMin, aviso }) {
  const url = enlaceCompleto(fecha, desdeMin);
  if (navigator.share) {
    try { await navigator.share({ title: document.title, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; /* si no, se copia */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    aviso('Enlace copiado.');
  } catch {
    window.prompt('Copia el enlace del plan:', url);
  }
}

/** La lámina del relieve a mediodía: fondo del mapa del recorrido. */
function laminaDeMediodia(laminas) {
  const l = laminas?.laminas?.filter(x => !x.noche) || [];
  if (!l.length) return null;
  const m = l.reduce((a, b) => (Math.abs(parseInt(b.hora) - 13) < Math.abs(parseInt(a.hora) - 13) ? b : a));
  return new URL(`${EST.dirZona}relieve/${m.fichero}`, import.meta.url).href;
}

async function inicia() {
  const cont = $('ruta');
  let paquete;
  if (!ES_PILOTO) {
    document.title = `COTA: Plan del día en ${EST.nombre}`;
    $('planEntrada').textContent = `Recorrido por las pistas y remontes de ${EST.nombre} según tu nivel, tu horario y la previsión`;
  }
  try {
    paquete = await cargar(EST.id);
  } catch (e) {
    cont.innerHTML = `<p class="pv-nota">No se han podido cargar las pistas y la previsión (${e.message}).</p>`;
    return;
  }
  let doc = paquete.prevision;
  if (!doc) {
    cont.innerHTML = '<p class="mu-sindato">Sin previsión disponible: no hay plan que calcular.</p>';
    return;
  }
  leeURL();
  const lamina = laminaDeMediodia(paquete.laminas);
  let recalcula = false;
  // Para lectores de pantalla se anuncia sólo el titular del plan: con la
  // sección entera en directo se leía el plan completo en cada cambio.
  const estado = $('rutaEstado');
  const anuncia = () => {
    const t = cont.querySelector('.rt-res .mu-cap__tit')?.textContent.trim() || '';
    if (estado && estado.textContent !== t) estado.textContent = t;
  };

  const pinta = () => {
    pintaRuta(cont, doc, paquete.panorama, paquete.pistasSol, normaliza, {
      fecha: plan.dia, iAhora: indiceDeHora(doc, new Date()), ...plan, lamina, recalcula,
      afluencia: doc.afluencia || null,   // colas medidas, cuando las haya
      // Cierres del parte de Baqueira, sólo para su día (hoy, sin parte).
      parte: paraRuta(paquete.parte, vigencia(paquete.parte), paquete.pistasSol),
      // Abierta o cerrada según el parte de la estación (Aramón; los demás,
      // cuando se autoricen): manda sobre las fechas de temporada.
      estadoParte: paquete.estadoParte,
      alCambiar: v => {
        if (v.fecha) plan.dia = v.fecha;
        if (v.inicio) { plan.inicio = v.inicio; guarda(CLAVE_INICIO, v.inicio); }
        if (v.nivel) { plan.nivel = v.nivel; guarda('cota.ruta.nivel', v.nivel); }
        if (v.sel != null) plan.sel = v.sel;
        for (const k of ['objetivo', 'desdeMin', 'durMin', 'sinNegras', 'sinComida', 'soloPisadas', 'zonas']) if (k in v) plan[k] = v[k];
        if ('sinNegras' in v || 'sinComida' in v || 'soloPisadas' in v || 'zonas' in v) {
          guarda('cota.ruta.prefs', JSON.stringify({ sinNegras: plan.sinNegras, sinComida: plan.sinComida, zonas: plan.zonas,
            ...(plan.soloPisadas != null ? { soloPisadas: plan.soloPisadas } : {}) }));
        }
        recalcula = !!v.recalcula;
        escribeURL();
        pinta();
        recalcula = false;
      },
      // El plan se calcula aparte (ruta_calculo.js): cuando llega, se pinta.
      alListo: pinta,
      alCompartir: comparte,
      // «Ver en la montaña»: la portada a esa hora.
      alVerHora: i => {
        const u = new URL(urlEstacion(EST.id), location.href);
        u.searchParams.set('hora', doc.horas[i]); u.hash = 'hero';
        location.href = u.href;
      },
    });
    anuncia();
  };
  pinta();
  escribeURL();
  ui.teclasDeGrupo(document);

  // Abierta o cerrada, según el parte leído al momento (parte.js). Sólo se
  // vuelve a pintar si cambia lo que el plan dice por él.
  const dicho = ep => JSON.stringify([...new Set(doc.horas.map(h => h.slice(0, 10)))].map(f => estadoPorParte(ep, f)));
  vigilaParte(EST, () => paquete.estadoParte, nuevo => {
    const antes = dicho(paquete.estadoParte);
    paquete.estadoParte = nuevo;
    if (dicho(nuevo) !== antes) pinta();
  });

  // Al volver a la pestaña (el teléfono en el bolsillo, la página abierta
  // desde ayer) la hora ha cambiado y puede haber previsión nueva: se vuelve
  // a pintar y, pasada media hora, se piden los datos otra vez.
  const CADUCA_MS = 30 * 60 * 1000;
  let cargado = Date.now(), recargando = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || recargando) return;
    if (Date.now() - cargado > CADUCA_MS) {
      recargando = true;
      try {
        const nuevo = await cargar(EST.id);
        // El parte leído al momento es más reciente que el del fichero.
        nuevo.estadoParte = masReciente(nuevo.estadoParte, paquete.estadoParte);
        if (nuevo.prevision) { paquete = nuevo; doc = nuevo.prevision; cargado = Date.now(); }
      } catch { /* sin conexión: se queda la que había */ }
      recargando = false;
    }
    pinta();
  });
}

inicia();
