/* COTA · adquisición de datos.
 *
 * Todo lo que entra en la aplicación pasa por aquí y sale con la MISMA forma,
 * venga de la previsión real o de un escenario de demostración. El motor
 * visual es uno solo; lo que cambia es la fuente.
 *
 * Categorías de dato, nunca mezcladas (§7.2 del encargo):
 *   observado  · medido por una estación
 *   prevision  · salida de un modelo meteorológico
 *   estimado   · derivado por un algoritmo propio
 *   demo       · inventado para probar el producto
 */

import { cargaParte, parteDemo } from './parte.js';

// Las cuatro categorías del libro de marca, con sus colores de marca.
export const CATEGORIAS = {
  observado: { etiqueta: 'Observado', color: '#22C55E' },
  prevision: { etiqueta: 'Previsión', color: '#1B6EF3' },
  estimado: { etiqueta: 'Estimado', color: '#587083' },
  demo: { etiqueta: 'Demo', color: '#F59E0B' },
};

const base = p => new URL(p, import.meta.url).href;

async function json(ruta) {
  // La portada adelanta estas peticiones desde el HTML (index.html), antes de
  // que lleguen los módulos: si ya está pedida, se usa esa. Sólo vale una
  // vez; las recargas de después piden de nuevo.
  const url = base(ruta);
  const adelantada = globalThis.__cota?.[url];
  if (adelantada) { delete globalThis.__cota[url]; try { return await adelantada; } catch { /* se pide otra vez */ } }
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${ruta}: ${r.status}`);
  return r.json();
}

/* ---------------------------------------------------- rótulos de los datos */

// Los ficheros de datos nombran puntos y fuentes con «·» entre las partes
// («TQ Baciver · llegada», «ECMWF · IFS (CC BY 4.0)»). En pantalla no se usa
// ese separador (docs/GUIA_EDITORIAL.md): se da formato al cargar y los
// ficheros se quedan como están.
const PUNTO = /\s+·\s+/;
export const sinPunto = (s, sep = ', ') => (s == null ? s : String(s).split(PUNTO).join(sep));
/** «TQ Baciver · llegada» → «TQ Baciver (llegada)». */
export function refPunto(s) {
  if (s == null) return s;
  const p = String(s).split(PUNTO);
  return p.length < 2 ? p[0] : `${p.slice(0, -1).join(', ')} (${p.at(-1)})`;
}
/** Los rótulos de un panorama o de una previsión, ya sin «·». */
function rotulos(doc) {
  if (!doc) return doc;
  if (doc.atribucion) doc.atribucion = sinPunto(doc.atribucion);
  if (doc.fuentes?.relieve) doc.fuentes.relieve = sinPunto(doc.fuentes.relieve);
  for (const s of Object.values(doc.sectores || {})) {
    if (s.nombre) s.nombre = sinPunto(s.nombre, ' y ');
    for (const c of Object.values(s.cotas || {})) if (c?.ref) c.ref = refPunto(c.ref);
  }
  return doc;
}

/** La previsión, sólo con los sectores de la zona que se mira. La de
 *  Formigal trae cinco valles y uno es Panticosa, que ya no tiene zona en la
 *  web (2026-12-13): sin esto, «El día» hablaba de él. Travesía lee el
 *  fichero entero por su cuenta (sus cimas usan también ese punto). */
function soloZona(doc, est) {
  const propios = est.zonas[est.zona]?.sectores;
  if (!doc?.sectores || !propios) return doc;
  doc.sectores = Object.fromEntries(Object.entries(doc.sectores).filter(([id]) => id in propios));
  return doc;
}

/* ------------------------------------------------------------ estaciones */

/** Las estaciones de la web. Baqueira es la piloto: sin elegir otra, todo se
 *  carga de donde siempre. Formigal (segunda estación; el identificador
 *  sigue siendo formigal-panticosa) tiene un panorama («zonas») y una
 *  previsión con sus cinco valles. `tiene`: las secciones que hay para esa estación; el menú
 *  esconde las demás (estacion.js).
 *    nieve     estado de la nieve por zona (nieve_zonas.json)
 *    parte     parte.json de la estación (hoy, sólo el de Baqueira)
 *  `parteSimple`: tiene parte.json sencillo (abierta, remontes, espesor) leído
 *  de su web (Aramón). `parteAtudem`: el mismo parte sencillo, del resumen
 *  que publica ATUDEM (parte_atudem.json, pipeline/parte_atudem.py). Lo usan
 *  «La estación hoy» y el plan del día.
 *    plan, modelos, webcams, travesia: su página
 *  `pais` y `zonaGeo`: dónde sale en la pantalla de elección (eleccion.js),
 *  agrupada por zona y filtrada por país. `cotas`: la estación de remonte más
 *  baja y la más alta que usa el motor (cota/estaciones.py, IGN MDT05); las
 *  comprueba tests/test_cotas_web.py. */
export const PAISES = { es: 'España', ad: 'Andorra' };
/** Zonas geográficas, en el orden en que salen (Javier, 2026-12-14: el
 *  Pirineo catalán, antes que el aragonés). */
export const ZONAS_GEO = {
  'pirineo-catalan':  { nombre: 'Pirineo catalán', pais: 'es' },
  'pirineo-aragones': { nombre: 'Pirineo aragonés', pais: 'es' },
  'pirineo-andorra':  { nombre: 'Pirineo andorrano', pais: 'ad' },
  'penibetico':       { nombre: 'Sistema Penibético', pais: 'es' },
};
export const ESTACIONES = {
  'baqueira-beret': {
    nombre: 'Baqueira Beret', datos: '../datos/',
    pais: 'es', zonaGeo: 'pirineo-catalan', cotas: [1473, 2599],
    tiene: ['nieve', 'parte', 'plan', 'modelos', 'webcams', 'travesia'], parteAtudem: true,
    // Travesía y Planifica (mundo/travesia_zona.js): carpeta de sus datos,
    // relativa a web/ (construccion/travesia_zona.py), cima que se abre al
    // entrar, ejemplos del buscador y boletín de aludes.
    travesia: {
      nombre: "Val d'Aran", datos: 'datos/', cima: 'Montardo', boletin: 'icgc',
      ejemplos: 'Montardo, Restanca, Beret, Vielha',
    },
    // lat/lon: origen del panorama (construccion/escenario.py), donde se
    // calculan el sol y la luna. region, alias y sectores: lo que encuentra
    // el buscador de la cabecera (estacion.js).
    zonas: {
      baqueira: {
        nombre: 'Baqueira Beret', datos: '../datos/', lat: 42.70, lon: 0.96,
        region: "Val d'Aran, Lleida", alias: ['Baqueira', "Val d'Aran", 'Naut Aran'],
        sectores: { beret: 'Beret', baciver: 'Baciver', baqueira: 'Baqueira', bonaigua: 'Bonaigua' },
      },
    },
  },
  // Formigal. Panticosa tuvo zona y página propias hasta el 2026-12-13;
  // Javier las quitó («nadie entra»). Su sector sigue en el motor y en
  // prevision.json: da el tiempo de las cimas de ese lado en Travesía.
  'formigal-panticosa': {
    nombre: 'Formigal', datos: '../datos/formigal-panticosa/',
    tiene: ['nieve', 'plan', 'modelos', 'webcams', 'travesia'], parteSimple: true,
    pais: 'es', zonaGeo: 'pirineo-aragones', cotas: [1503, 2263],
    travesia: {
      nombre: 'Valle de Tena', datos: 'datos/formigal-panticosa/travesia/', cima: 'Pico de Anayet', boletin: 'aemet',
      ejemplos: 'Anayet, Balaitús, Respomuso, Sallent',
    },
    zonas: {
      formigal: {
        nombre: 'Formigal', datos: '../datos/formigal-panticosa/formigal/', lat: 42.775, lon: -0.405,
        pagina: 'formigal.html',
        region: 'Valle de Tena, Huesca', alias: ['Formigal-Panticosa', 'Aramón', 'Sallent de Gállego', 'Valle de Tena'],
        sectores: { sextas: 'Sextas y Tres Hombres', izas: 'Izas-Sarrios', anayet: 'Anayet', portalet: 'Portalet' },
      },
    },
  },
  // Tercera estación (2026-12-07). Sectores: las zonas de su parte oficial,
  // con Parador y Río juntas (construccion/estacion_sierra_nevada.py).
  'sierra-nevada': {
    nombre: 'Sierra Nevada', datos: '../datos/sierra-nevada/',
    tiene: ['nieve', 'plan', 'modelos', 'webcams', 'travesia'], parteAtudem: true,
    pais: 'es', zonaGeo: 'penibetico', cotas: [2138, 3301],
    // Sin boletín de aludes oficial para Sierra Nevada (travesia_zona.js).
    travesia: {
      nombre: 'Sierra Nevada', datos: 'datos/sierra-nevada/travesia/', cima: 'Pico del Veleta', boletin: 'ninguno',
      ejemplos: 'Veleta, Mulhacén, Caballo, Río Seco',
    },
    zonas: {
      'sierra-nevada': {
        nombre: 'Sierra Nevada', datos: '../datos/sierra-nevada/', lat: 37.075, lon: -3.390,
        pagina: 'sierra-nevada.html',
        region: 'Granada', alias: ['Pradollano', 'Monachil', 'Granada', 'Cetursa'],
        sectores: { parador: 'Parador y Río', veleta: 'Veleta', borreguiles: 'Borreguiles', dilar: 'Loma Dílar', laguna: 'Laguna' },
      },
    },
  },
  // Cuarta (2026-12-14). Sectores: los del parte de la estación, con Peretol
  // dentro de Soldeu (construccion/estacion_nueva.py).
  grandvalira: {
    nombre: 'Grandvalira', datos: '../datos/grandvalira/',
    pais: 'ad', zonaGeo: 'pirineo-andorra', cotas: [1321, 2625],
    tiene: ['nieve', 'plan', 'modelos', 'webcams', 'travesia'],
    travesia: {
      nombre: 'Andorra (Grandvalira)', datos: 'datos/grandvalira/travesia/', cima: 'Pessons', boletin: 'andorra',
      ejemplos: 'Pessons, Juclar, Grau Roig, Soldeu',
      // La ortofoto PNOA del IGN acaba en la frontera: en Andorra sale
      // borrosa. Se abre con el mapa base del IGN, que sí la dibuja.
      sinOrtofoto: 'Andorra',
    },
    zonas: {
      grandvalira: {
        nombre: 'Grandvalira', datos: '../datos/grandvalira/', lat: 42.550, lon: 1.660,
        pagina: 'grandvalira.html',
        region: 'Andorra', alias: ['Andorra', 'Soldeu', 'Pas de la Casa', 'Grau Roig', 'El Tarter', 'Canillo', 'Encamp', 'Peretol'],
        sectores: { pas: 'Pas de la Casa', 'grau-roig': 'Grau Roig', soldeu: 'Soldeu y Peretol', encamp: 'Encamp', tarter: 'El Tarter', canillo: 'Canillo' },
      },
    },
  },
  // Completa desde el 2026-12-14 (entró básica ese mismo día).
  cerler: {
    nombre: 'Cerler', datos: '../datos/cerler/',
    tiene: ['nieve', 'plan', 'modelos', 'webcams', 'travesia'], parteSimple: true,
    pais: 'es', zonaGeo: 'pirineo-aragones', cotas: [1503, 2619],
    travesia: {
      nombre: 'Valle de Benasque', datos: 'datos/cerler/travesia/', cima: 'Pico de Castanesa', boletin: 'aemet',
      ejemplos: 'Aneto, Posets, Castanesa, Benasque',
    },
    zonas: {
      cerler: {
        nombre: 'Cerler', datos: '../datos/cerler/', lat: 42.570, lon: 0.555,
        pagina: 'cerler.html',
        region: 'Valle de Benasque, Huesca', alias: ['Benasque', 'Ampriu', 'Castanesa', 'Aramón'],
        sectores: { ampriu: 'Ampriu y Castanesa', gallinero: 'Cogulla y Gallinero', cerler: 'Cerler' },
      },
    },
  },
  // Astún y Candanchú, una estación en COTA (forfait común y autobús
  // lanzadera; ningún remonte las une). Completa desde el 2026-12-14.
  'astun-candanchu': {
    nombre: 'Astún-Candanchú', datos: '../datos/astun-candanchu/',
    tiene: ['nieve', 'plan', 'modelos', 'webcams', 'travesia'], parteAtudem: true,
    pais: 'es', zonaGeo: 'pirineo-aragones', cotas: [1516, 2274],
    travesia: {
      nombre: 'Valle del Aragón', datos: 'datos/astun-candanchu/travesia/', cima: 'Tuca Blanca', boletin: 'aemet',
      ejemplos: 'Collarada, Aspe, Lizara, Canfranc',
    },
    zonas: {
      'astun-candanchu': {
        nombre: 'Astún-Candanchú', datos: '../datos/astun-candanchu/', lat: 42.792, lon: -0.520,
        pagina: 'astun-candanchu.html',
        region: 'Valle del Aragón, Huesca', alias: ['Astún', 'Candanchú', 'Canfranc', 'Jaca'],
        sectores: { sarrios: 'Astún Sarrios y Truchas', raca: 'Astún La Raca', tobazo: 'Candanchú El Tobazo', tuca: 'Candanchú La Tuca' },
      },
    },
  },
};
export const PILOTO = 'baqueira-beret';

/* Tu estación (2026-12-14, lo pidió Javier): la primera vez se elige en la
 * pantalla de elección (eleccion.js) y se guarda en este navegador; las
 * siguientes, la portada abre en ella (el <script> del <head> de index.html
 * se adelanta). Sólo la guarda una elección expresa: la pantalla o el botón
 * de la cabecera. Entrar por un enlace a formigal.html no la cambia. Así no
 * vuelve lo que se quitó el 2026-11-14 (quien buscaba Formigal una vez se
 * quedaba en Formigal para siempre). */
export const MI_ESTACION = 'cota.mi-estacion';

/** `{ id, zona, pagina }` de tu estación, o null si no hay o no es válida. */
export function miEstacion() {
  try {
    const m = JSON.parse(localStorage.getItem(MI_ESTACION));
    return m && ESTACIONES[m.id] ? m : null;
  } catch { return null; }
}

/** Guarda tu estación. `pagina` va también: el <head> de index.html la lee
 *  antes de que haya módulos. Devuelve false si el navegador no deja guardar. */
export function guardaMiEstacion(id, zona = null) {
  const zonas = ESTACIONES[id].zonas;
  const z = zonas[zona] ? zona : Object.keys(zonas)[0];
  try {
    localStorage.setItem(MI_ESTACION, JSON.stringify({ id, zona: z, pagina: zonas[z].pagina || '' }));
    return true;
  } catch { return false; }
}

// Lo guardado antes del 2026-11-14 (sin elegirlo nadie) se borra.
try {
  for (const k of Object.keys(localStorage)) if (k === 'cota.estacion' || k.startsWith('cota.zona.')) localStorage.removeItem(k);
} catch { /* sin almacenamiento */ }

/** ¿Abre la página esta estación sin `?estacion=`? Sin él, abre tu estación
 *  si tiene esa sección; si no, Baqueira. Los enlaces internos llevan
 *  `?estacion=` sólo cuando hace falta. */
export function vaSinParametro(id, seccion = null) {
  const mia = miEstacion()?.id;
  const porDefecto = mia && (!seccion || ESTACIONES[mia].tiene.includes(seccion)) ? mia : PILOTO;
  return id === porDefecto;
}

/** La estación y la zona que lleva fijas la página en sus `<meta name="cota:…">`.
 *  Sólo las tienen las páginas propias de cada zona (formigal.html,
 *  sierra-nevada.html), que genera `pipeline/paginas_estacion.mjs` a partir de
 *  index.html para que el buscador tenga una dirección por estación. */
export function estacionDePagina() {
  try {
    const lee = n => document.querySelector(`meta[name="cota:${n}"]`)?.content || null;
    const id = lee('estacion');
    return id ? { id, zona: lee('zona') } : null;
  } catch { return null; }        // en Node (pruebas) no hay documento
}

/** Estación y zona que se están mirando: la que lleva fija la página; si no,
 *  la de la URL (`?estacion=…&zona=…`) o tu estación. Sin ninguna, Baqueira.
 *  Con `forzada` se pide una concreta. */
export function estacionActual(forzada = null) {
  const q = new URLSearchParams(location.search);
  const fija = forzada ? null : estacionDePagina();
  const mia = miEstacion();
  let id = forzada || fija?.id || q.get('estacion') || mia?.id || PILOTO;
  if (!ESTACIONES[id]) id = PILOTO;
  const est = ESTACIONES[id];
  let zona = fija?.zona || q.get('zona') || (mia?.id === id ? mia.zona : null);
  if (!est.zonas[zona]) zona = Object.keys(est.zonas)[0];
  const z = est.zonas[zona];
  return { id, zona, ...est, dirZona: z.datos, lat: z.lat, lon: z.lon };
}

/** La estación de esta visita si tiene esa sección; si no, Baqueira. La usan
 *  las páginas que no existen para todas (plan, webcams, modelos). */
export function estacionCon(seccion) {
  const est = estacionActual();
  return est.tiene.includes(seccion) ? est : estacionActual(PILOTO);
}

/** Ruta, relativa a este módulo, de un fichero del panorama de la zona
 *  actual (ráster de superficie, láminas de relieve). */
export const rutaZona = fichero => `${estacionActual().dirZona}${fichero}`;

/** Vuelve a pedir la previsión y la nieve. La previsión se regenera sola
 *  cuatro veces al día (actualiza.sh en GitHub Actions): una pestaña abierta
 *  desde por la mañana no debe seguir enseñando la pasada de la noche. */
export async function recargaPrevision(forzada = null) {
  const est = estacionActual(forzada);
  const [prevision, nieve] = await Promise.all([
    json(`${est.datos}prevision.json`).then(d => soloZona(rotulos(d), est)),
    est.tiene.includes('nieve') ? json(`${est.datos}nieve_zonas.json`).catch(() => null) : null,
  ]);
  return { prevision, nieve };
}

/** Carga el paquete completo: geometría, previsión, nieve modelada y
 *  operativa. Si falla la meteorología se conserva el relieve y se dice que
 *  no hay datos, nunca se sustituye en silencio por demo. */
export async function cargar(forzada = null, { pistas = true } = {}) {
  const est = estacionActual(forzada);
  const demoParte = new URLSearchParams(location.search).get('demo') === 'parte';
  const conParte = est.tiene.includes('parte');
  // Todo a la vez: antes cada fichero esperaba al anterior y la montaña
  // tardaba un segundo largo más en salir (medido en producción: seis
  // peticiones seguidas, de 2,65 a 3,7 s).
  const [panorama, prevision, nieve, laminas, pistasSol, parte, estadoParte] = await Promise.all([
    json(`${est.dirZona}panorama.json`),
    // La previsión sale del motor COTA (export_prevision.py), no de terceros.
    json(`${est.datos}prevision.json`).then(d => ({ d }), e => ({ error: e.message })),
    est.tiene.includes('nieve') ? json(`${est.datos}nieve_zonas.json`).catch(() => null) : null,
    // Láminas de relieve: una misma montaña con N estados de luz.
    json(`${est.dirZona}relieve/laminas.json`),
    // Ladera y horizonte de cada pista (rutas_sol.py): la base del plan del
    // día. La portada no las usa (130 KB): sólo las pide el plan, o el parte
    // de demostración, que se inventa sobre ellas.
    // Va con el panorama: en Formigal, en la carpeta de su zona.
    est.tiene.includes('plan') && (pistas || demoParte) ? json(`${est.dirZona}pistas_sol.json`).catch(() => null) : null,
    // El parte de Baqueira (pipeline/parte.py). Hoy dice «pendiente de
    // autorización»; con ?demo=parte se pinta uno inventado (parte.js). Las
    // demás estaciones no tienen parte: null, y la web dice «sin parte».
    conParte && !demoParte ? cargaParte(base(`${est.datos}parte.json`)) : null,
    // El parte sencillo (abierta, remontes, espesor) de las que lo tienen
    // leído: Formigal y Cerler (Aramón); Baqueira, Astún-Candanchú y Sierra
    // Nevada (ATUDEM). Lo usan «La estación hoy» y el plan. Pesa 1 KB. Con
    // ?demo=parte no: el real no se mezcla con el inventado.
    est.parteSimple ? json(`${est.datos}parte.json`).catch(() => null)
      : est.parteAtudem && !demoParte ? json(`${est.datos}parte_atudem.json`).catch(() => null) : null,
  ]);
  const resultado = { panorama: rotulos(panorama), prevision: null, nieve, laminas, errorMeteo: null };
  // Si falla la meteorología se conserva el relieve y se dice que no hay datos.
  if (prevision.error) resultado.errorMeteo = prevision.error;
  else resultado.prevision = soloZona(rotulos(prevision.d), est);
  if (pistasSol) resultado.pistasSol = pistasSol;
  if (estadoParte) resultado.estadoParte = estadoParte;
  resultado.parte = conParte && demoParte ? parteDemo(resultado.panorama, pistasSol) : parte;
  return resultado;
}

/** Índice de la hora más próxima a `fecha` dentro del documento. */
/* Las horas de prevision.json son de reloj de pared en `zona_horaria`
 * ("2026-10-15T14:00", hora de Madrid) y no llevan zona. new Date() las lee
 * en la zona del NAVEGADOR: desde Canarias o Londres «ahora» caía una hora
 * desplazado y el sol salía donde no era. Se convierten aquí, una vez. */

const ZONA = 'Europe/Madrid';

/** Reloj de pared de un instante en una zona, como milisegundos «UTC
 *  ingenuos». Sirve para restar horas sin que intervenga la zona local. */
// Crear un Intl.DateTimeFormat es caro (milisegundos): uno por zona y ya.
const FORMATOS = new Map();
function paredMs(instante, zona) {
  if (!FORMATOS.has(zona)) {
    FORMATOS.set(zona, new Intl.DateTimeFormat('en-US', {
      timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  const p = Object.fromEntries(FORMATOS.get(zona).formatToParts(instante).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}

function localMs(iso) {
  const [f, h = '00:00'] = iso.split('T');
  const [y, m, d] = f.split('-').map(Number);
  const [hh, mm] = h.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm || 0);
}

/** Instante real de una hora local del documento. Dos pasadas para que el
 *  cambio de hora de octubre y marzo no se equivoque. */
export function instanteDe(iso, zona = ZONA) {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(iso)) return new Date(iso);
  const objetivo = localMs(iso);
  let t = objetivo;
  for (let k = 0; k < 2; k++) t = objetivo - (paredMs(new Date(t), zona) - t);
  return new Date(t);
}

/** Índice de la hora del documento más cercana a un instante. */
export function indiceDeHora(doc, fecha) {
  if (!doc?.horas?.length) return 0;
  const objetivo = paredMs(fecha, doc.zona_horaria || ZONA);
  let mejor = 0, dmin = Infinity;
  for (let i = 0; i < doc.horas.length; i++) {
    const d = Math.abs(localMs(doc.horas[i]) - objetivo);
    if (d < dmin) { dmin = d; mejor = i; }
  }
  return mejor;
}

/* ------------------------------------------------------------- operativa */

/** Estado de remontes y pistas.
 *
 * Los TOTALES son reales: salen de la geometría de OpenStreetMap proyectada
 * en panorama.py. Lo ABIERTO sale del parte de Baqueira (parte.js), que no se
 * lee hasta que la estación lo autorice (D-05): mientras tanto el adaptador
 * declara que no hay dato en vez de inventarlo.
 */
export function operativaReal(panorama, nieve, doc = null) {
  const salida = {};
  for (const s of panorama.sectores) {
    salida[s.id] = {
      remontesAbiertos: null, remontesTotal: s.remontes,
      pistasAbiertas: null, pistasTotal: s.pistas,
      espesorCm: null, estadoNieve: null,
      origen: 'no_disponible',
      nota: 'Totales de OpenStreetMap. Apertura: sin fuente oficial conectada.',
    };
  }
  // Nieve acumulada MEDIDA (prevision.json → nieve_suelo): el único sensor
  // de nieve de la XEMA dentro de la estación, en Bonaigua. Es el mismo
  // número para los cuatro sectores, así que la cifra no se copia en cada
  // ficha (sale una vez, en «El día en la estación»): el espesor por sector
  // sólo lo daría el parte. Sin nieve medida, el modelo de nieve no tiene
  // qué estimar, y la ficha dice «sin nieve».
  const suelo = doc?.nieve_suelo;
  if (suelo?.cm != null && suelo.estado === 'sin_nieve') {
    for (const s of panorama.sectores) {
      Object.assign(salida[s.id], { estadoNieve: 'sin nieve', estadoNieveOrigen: 'observado',
                                    estadoNieveNota: suelo.metodo });
    }
  }
  // El estado de nieve sí lo estimamos con modelo propio (nieve.py), y se
  // etiqueta como estimación, no como parte oficial.
  if (nieve?.zonas) {
    const porSector = {};
    for (const lugar of panorama.lugares) porSector[lugar.nombre] = lugar.sector;
    for (const z of nieve.zonas) {
      const sec = porSector[z.nombre];
      if (sec && salida[sec] && !salida[sec].estadoNieve) {
        salida[sec].estadoNieve = z.estado;
        salida[sec].estadoNieveOrigen = 'estimado';
        salida[sec].estadoNieveNota = nieve.modelo;
      }
    }
  }
  return salida;
}

/* --------------------------------------------------- escenarios de prueba */

const LAPSO = 0.0062;        // °C por metro, gradiente de montaña

/** Una cota con sus series de una sola hora, en el mismo formato exacto que
 *  prevision.json. Así el escenario pasa por el mismo motor que la previsión. */
function cota(m, o) {
  const rocio = o.rocio != null ? o.rocio : o.t - (o.spread ?? 4);
  return {
    temperatura: [o.t], rocio: [Math.round(rocio * 10) / 10],
    viento: [o.viento ?? 12],
    rachas: [o.racha ?? Math.round((o.viento ?? 12) * 1.8)],
    direccion: [o.dir ?? 310],
    precipitacion: [o.precip ?? 0], nieve: [o.nieve ?? 0],
    nubosidad: [o.nub ?? 0], nubosidadBaja: [o.nubBaja ?? 0],
    nubosidadMedia: [o.nubMedia ?? 0], nubosidadAlta: [o.nubAlta ?? 0],
    visibilidad: [o.vis ?? 40000],
    congelacion: [o.congelacion ?? 2100],
  };
}

/* Vocabulario del cielo: de una palabra a reparto de nubosidad por niveles. */
const CIELOS = {
  despejado:  { nub: 4,  baja: 0,  media: 0,  alta: 4 },
  poco:       { nub: 24, baja: 8,  media: 6,  alta: 18 },
  intervalos: { nub: 52, baja: 22, media: 34, alta: 26 },
  nuboso:     { nub: 82, baja: 46, media: 62, alta: 30 },
  cubierto:   { nub: 99, baja: 86, media: 88, alta: 40 },
};

/** Condiciones por defecto de un sector. El editor de escenarios mueve estas
 *  mismas perillas: no hay un camino distinto para los presets y para lo que
 *  el usuario combina a mano. */
export const PERILLAS_DEFECTO = {
  cielo: 'despejado',
  niebla: 0,            // 0..1  cuánta niebla hay en la base
  baseNube: 2400,       // m     altura a la que empieza la nube baja
  precip: 0,            // 0..1  intensidad
  tipo: 'auto',         // auto | nieve | lluvia
  viento: 12,           // km/h a cota media
  tBase: -2,            // °C en la cota baja
  congelacion: 2100,    // m     nivel de congelación
  visibilidad: null,    // m     null = se deriva
};

/** Construye las tres cotas de un sector a partir de las perillas.
 *
 *  Nada de esto es un dato: son valores inventados, pero COHERENTES entre sí,
 *  que es lo que hace falta para probar el motor. La temperatura cae con la
 *  altura, la niebla vive abajo, la precipitación es nieve por encima de la
 *  cota de nieve y lluvia por debajo. */
function seriesDeSector(refs, perillas) {
  const o = { ...PERILLAS_DEFECTO, ...perillas };
  const c = CIELOS[o.cielo] || CIELOS.despejado;
  const cotaNieve = o.congelacion - 200;
  const mBase = refs.baja[0];

  return ['alta', 'media', 'baja'].map((nivel, k) => {
    const m = refs[nivel][0];
    const t = o.tBase - (m - mBase) * LAPSO;
    // La niebla es un fenómeno de la base: se desvanece con la altura y
    // desaparece por encima del techo de la capa.
    const techoNiebla = o.baseNube + 180 + o.niebla * 320;
    const dentro = o.niebla > 0.05 && m <= techoNiebla && m >= o.baseNube - 420;
    const fuerza = dentro ? o.niebla * (1 - Math.max(0, (m - o.baseNube) / 700)) : 0;

    const spread = dentro ? Math.max(0.15, 2.2 * (1 - fuerza)) : 3.5 + k * 1.8;
    let nub = c.nub;
    let baja = c.baja;
    if (fuerza > 0.1) { nub = Math.max(nub, 70 + fuerza * 29); baja = Math.max(baja, 55 + fuerza * 44); }
    if (o.precip > 0.05) { nub = Math.max(nub, 78 + o.precip * 21); baja = Math.max(baja, 60); }

    let vis = o.visibilidad;
    if (vis == null) {
      vis = 45000 * (1 - c.nub / 160);
      if (fuerza > 0.05) vis = Math.min(vis, 1400 * (1 - fuerza) + 90);
      if (o.precip > 0.05) vis = Math.min(vis, 9000 * (1 - o.precip) + 250);
    }

    const esNieve = o.tipo === 'nieve' ? true
                  : o.tipo === 'lluvia' ? false
                  : m >= cotaNieve;
    const mm = o.precip * 2.6;

    return cota(m, {
      t: Math.round(t * 10) / 10, spread,
      nub: Math.round(nub), nubBaja: Math.round(baja),
      nubMedia: Math.round(c.media), nubAlta: Math.round(c.alta),
      vis: Math.round(vis),
      precip: Math.round(mm * 100) / 100,
      nieve: esNieve ? Math.round(mm * 1.1 * 100) / 100 : 0,
      viento: Math.round(o.viento * (0.8 + k * 0.2)),
      racha: Math.round(o.viento * (0.8 + k * 0.2) * 1.6),
      congelacion: o.congelacion,
      radiacion: Math.max(0, 480 * (1 - c.nub / 110)),
    });
  });
}

/* ---- los diez escenarios del encargo, más combinaciones libres --------- */

const TODOS = p => ({ beret: p, baciver: p, baqueira: p, bonaigua: p });

export const PRESETS = [
  { id: 'despejado', titulo: 'Despejado', hora: 11,
    descripcion: 'Cielo abierto, sol directo y visibilidad alta.',
    sectores: TODOS({ cielo: 'despejado', tBase: -3, viento: 10 }) },

  { id: 'intervalos', titulo: 'Intervalos', hora: 12,
    descripcion: 'Nubes dispersas: unas zonas al sol y otras a la sombra.',
    sectores: { beret: { cielo: 'poco', tBase: -2 }, baciver: { cielo: 'intervalos', tBase: -3 },
                baqueira: { cielo: 'poco', tBase: -2 }, bonaigua: { cielo: 'intervalos', tBase: -3 } } },

  { id: 'cubierto', titulo: 'Cubierto', hora: 13,
    descripcion: 'Luz difusa, sin sombras solares definidas.',
    sectores: TODOS({ cielo: 'cubierto', tBase: -1, viento: 20, baseNube: 2600 }) },

  { id: 'nieblaBaja', titulo: 'Niebla baja', hora: 9,
    descripcion: 'Nubes acumuladas en los valles con las cimas visibles por encima.',
    sectores: { beret: { cielo: 'poco', tBase: -6, niebla: 0.25, baseNube: 1900 },
                baciver: { cielo: 'poco', tBase: -5, niebla: 0.7, baseNube: 1900 },
                baqueira: { cielo: 'despejado', tBase: -7, niebla: 0.9, baseNube: 1600 },
                bonaigua: { cielo: 'intervalos', tBase: -6, niebla: 0.8, baseNube: 1950 } } },

  { id: 'nieblaDensa', titulo: 'Niebla densa', hora: 8,
    descripcion: 'Visibilidad reducida en casi toda la estación; el relieve se adivina.',
    sectores: TODOS({ cielo: 'cubierto', tBase: -4, niebla: 1, baseNube: 1600, viento: 8 }) },

  { id: 'lluvia', titulo: 'Lluvia', hora: 14,
    descripcion: 'Precipitación líquida con la cota de nieve por encima de la estación.',
    sectores: TODOS({ cielo: 'cubierto', tBase: 5, precip: 0.55, congelacion: 3000,
                      tipo: 'lluvia', viento: 26, niebla: 0.3, baseNube: 1800 }) },

  { id: 'nevada', titulo: 'Nevada', hora: 11,
    descripcion: 'Nieva en Baciver y Beret sigue despejado: la precipitación no pasa al resto de la estación.',
    sectores: { beret: { cielo: 'despejado', tBase: -5 },
                baciver: { cielo: 'cubierto', tBase: -7, precip: 0.8, tipo: 'nieve', viento: 28, baseNube: 1900 },
                baqueira: { cielo: 'intervalos', tBase: -4 },
                bonaigua: { cielo: 'nuboso', tBase: -5, viento: 24 } } },

  { id: 'temporal', titulo: 'Temporal', hora: 15,
    descripcion: 'Nieve y viento fuerte en los cuatro sectores. Visibilidad mínima.',
    sectores: TODOS({ cielo: 'cubierto', tBase: -8, precip: 1, tipo: 'nieve',
                      viento: 62, niebla: 0.85, baseNube: 1600, congelacion: 1500 }) },

  { id: 'atardecer', titulo: 'Atardecer', hora: 18,
    descripcion: 'Sol bajo, luz cálida en las laderas iluminadas y sombras largas.',
    sectores: { beret: { cielo: 'poco', tBase: -4 }, baciver: { cielo: 'poco', tBase: -5 },
                baqueira: { cielo: 'despejado', tBase: -4 },
                bonaigua: { cielo: 'intervalos', tBase: -5, niebla: 0.3, baseNube: 2000 } } },

  { id: 'noche', titulo: 'Noche despejada', hora: 22,
    descripcion: 'Cielo nocturno. La luna sale sólo si de verdad está sobre el horizonte a esa hora.',
    sectores: TODOS({ cielo: 'despejado', tBase: -9, viento: 8 }) },

  { id: 'nocheNubosa', titulo: 'Noche nubosa', hora: 23,
    descripcion: 'Nubosidad cerrada de noche: la luna no se ve y el relieve se lee por luz ambiental.',
    sectores: TODOS({ cielo: 'cubierto', tBase: -6, viento: 22, baseNube: 2400 }) },

  { id: 'nocheNieve', titulo: 'Noche con nieve', hora: 23,
    descripcion: 'Nieve de noche, sin ninguna luz diurna.',
    sectores: TODOS({ cielo: 'cubierto', tBase: -9, precip: 0.6, tipo: 'nieve',
                      viento: 30, congelacion: 1500 }) },

  { id: 'lluviaNieve', titulo: 'Lluvia abajo / nieve arriba', hora: 12,
    descripcion: 'La cota de nieve parte la estación: llueve en la base y nieva en las cotas altas.',
    sectores: TODOS({ cielo: 'cubierto', tBase: 2, precip: 0.6, tipo: 'auto',
                      congelacion: 2200, viento: 30, niebla: 0.35, baseNube: 1700 }) },

  { id: 'solNiebla', titulo: 'Sol en cima / niebla abajo', hora: 10,
    descripcion: 'El caso que más confunde al esquiador: desde el pueblo no se ve nada y arriba hace sol.',
    sectores: TODOS({ cielo: 'despejado', tBase: -7, niebla: 1, baseNube: 1550 }) },
];

/** Devuelve las referencias reales (altitud y punto) de cada sector. */
function referencias(panorama) {
  const refs = {};
  for (const s of panorama.sectores) {
    refs[s.id] = Object.fromEntries(['alta', 'media', 'baja'].map(n => {
      const c = s.cotas[n];
      return [n, [c.m, c.ref, c.ll[1], c.ll[0]]];
    }));
  }
  return refs;
}

/** Documento de demostración a partir de perillas arbitrarias por sector.
 *  Es el MISMO formato que la previsión real, así que pasa por el mismo
 *  motor: no hay dos visualizadores. */
export function documentoDemo(panorama, hora, porSector, meta = {}) {
  const refs = referencias(panorama);
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  // Hora LOCAL, sin pasar por UTC: con toISOString el escenario de las 9:00
  // acababa siendo las 7:00, antes del amanecer, y salía de noche.
  const marca = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hora)}:00`;
  const sectores = {};
  for (const s of panorama.sectores) {
    const series = seriesDeSector(refs[s.id], porSector[s.id] || {});
    sectores[s.id] = {
      nombre: s.nombre,
      cotas: Object.fromEntries(['alta', 'media', 'baja'].map((n, k) => {
        const r = refs[s.id][n];
        return [n, { m: r[0], ref: r[1], lat: r[2], lon: r[3], series: series[k] }];
      })),
    };
  }
  return {
    generado_en: new Date().toISOString(),
    origen: 'demo',
    horas: [marca],
    atribucion: 'Escenario de demostración con valores inventados',
    metodo: 'Datos simulados para probar el motor visual. La geografía y las cotas son reales.',
    sectores,
    ...meta,
  };
}

/** Los presets, ya construidos. Usan las cotas REALES de la estación; lo
 *  simulado son los valores del tiempo. */
export function escenarios(panorama) {
  return PRESETS.map(p => documentoDemo(panorama, p.hora, p.sectores,
    { id: p.id, titulo: p.titulo, descripcion: p.descripcion, perillas: p.sectores, hora: p.hora }));
}

/** Operativa simulada, sólo para los escenarios. Nunca se mezcla con la real. */
export function operativaDemo(panorama, semilla = 1) {
  const salida = {};
  let s = semilla * 9301;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const estados = ['polvo', 'dura', 'primavera', 'polvo / dura'];
  for (const sec of panorama.sectores) {
    const ra = 0.55 + r() * 0.45;
    const rp = 0.5 + r() * 0.5;
    salida[sec.id] = {
      remontesAbiertos: Math.round(sec.remontes * ra),
      remontesTotal: sec.remontes,
      pistasAbiertas: Math.round(sec.pistas * rp),
      pistasTotal: sec.pistas,
      espesorCm: Math.round(55 + r() * 70),
      estadoNieve: estados[Math.floor(r() * estados.length)],
      origen: 'demo',
      nota: 'Apertura y espesor simulados.',
    };
  }
  return salida;
}
