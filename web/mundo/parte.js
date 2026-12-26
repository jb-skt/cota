/* COTA · el parte de Baqueira en la web.
 *
 * Lee `datos/parte.json` (pipeline/parte.py) y lo traduce a lo que pinta cada
 * sitio: los resúmenes de sector, el panel, «El día», el plan y los
 * vehículos de los remontes. Hoy el parte dice «pendiente de autorización» y
 * todo sigue como estaba: «sin datos» (D-05, docs/PARTE.md).
 *
 * Dos reglas que no se tocan:
 *   · Estados del libro de marca (cap. 9): abierto, cerrado, en espera y sin
 *     datos, siempre con su símbolo además del color. Lo que la estación no
 *     dice de forma reconocible es «sin datos»: no se infiere.
 *   · La apertura caduca. Un parte de hace más de VIGENCIA_MIN minutos ya no
 *     dice qué está abierto ahora: se enseña «sin datos · último parte HH:MM».
 *     La nieve del parte vale para el mismo día.
 *
 * Con `?demo=parte` se pinta un parte INVENTADO sobre el inventario real de
 * OSM, rotulado como demostración, para ver el diseño antes de tener datos.
 */

export const VIGENCIA_MIN = 90;

// Base de las respuestas crudas de la estación para leerlas EN DIRECTO desde
// el navegador, como «Ahora» con la XEMA. Sólo si la autorización lo permite
// y la estación abre CORS para nuestro dominio; hasta entonces, null. Con
// null, la apertura sale de parte.json (4 actualizaciones al día: casi
// siempre caducada en horario de remontes).
export const PARTE_DIRECTO = null;
const ZONAS_DIRECTO = { Baqueira: 'baqueira', Beret: 'beret', Baciver: 'baciver', Bonaigua: 'bonaigua' };

export const ETQ = { abierto: 'Abierto', cerrado: 'Cerrado', espera: 'En espera', sin_datos: 'Sin datos' };
const CLASE = { abierto: 'si', cerrado: 'no', espera: 'espera', sin_datos: 'sindatos' };
// Iconos de estado del libro de marca (§09, i-status-*), copiados tal cual.
const ICONO = {
  abierto: '<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',
  cerrado: '<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8M16 8l-8 8"/>',
  espera: '<circle cx="12" cy="12" r="9"/><path d="M12 6v7m0 3v.5"/>',
  sin_datos: '<circle cx="12" cy="12" r="9"/><path d="M10 9a2.5 2.5 0 1 1 4 2c-2 1-2 2-2 3m0 3v.1"/>',
};

export function iconoEstado(estado, tam = 14) {
  return `<svg class="ico" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONO[estado] || ICONO.sin_datos}</svg>`;
}

/** Pastilla de estado: símbolo + palabra (+ cifra), nunca sólo color. */
export function pastilla(estado, extra = '') {
  const e = ICONO[estado] ? estado : 'sin_datos';
  return `<span class="mu-pastilla mu-pastilla--${CLASE[e]}">${iconoEstado(e)}${ETQ[e]}${extra ? ` <b>${extra}</b>` : ''}</span>`;
}

/* ---------------------------------------------------------- reloj */

const FMT = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit',
                                                day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function madrid(fecha) {
  const p = Object.fromEntries(FMT.formatToParts(fecha).map(x => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** Qué hora se enseña de un parte sencillo. La del parte si la fuente la da
 *  (Aramón, «Emitido a las…»). ATUDEM no: la suya es la de rehacer su página
 *  varias veces al día (`hora_propia: false`, cota/parte_atudem.py), así que se
 *  enseña la de la consulta y se dice que es eso. */
export function horaDelParte(ep) {
  if (ep.hora_propia !== false) return { propia: true, fecha: ep.emitido.slice(0, 10), hora: ep.emitido.slice(11, 16) };
  return { propia: false, ...madrid(new Date(ep.consultado_en)) };
}

/** Lo mismo en una frase, detrás de «el parte de la estación»: «del 26 de
 *  noviembre a las 13:32» o «en ATUDEM (consultado el 21 de diciembre a las
 *  19:44)». */
export function cuandoParte(ep) {
  if (!ep?.emitido) return '';
  const { propia, fecha, hora } = horaDelParte(ep);
  const dia = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${fecha}T12:00:00Z`));
  return propia ? `del ${dia} a las ${hora}` : `en ATUDEM (consultado el ${dia} a las ${hora})`;
}

/* ------------------------------------------------------- carga */

/** parte.json y, si está configurado, la apertura en directo encima. Sin
 *  fichero o con error se devuelve null: la web dice «sin datos». */
export async function cargaParte(url) {
  let parte = null;
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (r.ok) parte = await r.json();
  } catch { /* sin parte */ }
  if (parte?.estado === 'ok' && PARTE_DIRECTO) {
    try { parte = await enDirecto(parte, PARTE_DIRECTO); } catch { /* se queda el de parte.json */ }
  }
  return parte;
}

/** Cada cuánto pregunta la web por el parte con la página a la vista. Con lo
 *  que guarda Vercel (api/parte-atudem.mjs → GUARDA_S), lo que se ve nunca
 *  tiene más de 5 minutos mientras la fuente conteste. */
export const CADA_MS = 60000;

/** De dos lecturas del mismo parte, la última que se hizo. Manda la hora de
 *  la consulta y no la del parte: lo último leído es lo que la estación dice
 *  ahora. Si el fichero dice que la fuente está pendiente, manda él. */
export function masReciente(actual, nuevo) {
  if (actual?.estado === 'pendiente_autorizacion' || nuevo?.estado !== 'ok' || !nuevo.emitido) return actual;
  return actual?.estado !== 'ok' || nuevo.consultado_en > (actual.consultado_en || '') ? nuevo : actual;
}

/** El parte sencillo leído al momento, si es más reciente que `actual`; si no,
 *  `actual`. `est` es la estación de datos.js: las de Aramón (`parteSimple`)
 *  salen de api/parte-aramon.mjs y las de ATUDEM (`parteAtudem`), de
 *  api/parte-atudem.mjs. El fichero se escribe con la previsión y por la tarde
 *  se quedaba en las cifras del mediodía. Con la fuente pendiente
 *  (cota/registro.py) no se pide nada. */
export async function parteAlDia(actual, est) {
  const api = est.parteSimple ? 'parte-aramon' : est.parteAtudem ? 'parte-atudem' : null;
  if (!api || actual?.estado === 'pendiente_autorizacion') return actual;
  try {
    const r = await fetch(new URL(`../api/${api}`, import.meta.url), { cache: 'no-cache' });
    return r.ok ? masReciente(actual, (await r.json()).estaciones?.[est.id]) : actual;
  } catch { return actual; }
}

/** Mantiene al día el parte sencillo: al abrir, cada CADA_MS con la página a
 *  la vista y al volver a ella. `lee()` da el que hay y `pon(nuevo)` recibe
 *  uno más reciente. La demostración no se toca. */
export function vigilaParte(est, lee, pon) {
  if (!(est.parteSimple || est.parteAtudem) || new URLSearchParams(location.search).get('demo') === 'parte') return;
  let ocupado = false;
  const mira = async () => {
    if (document.hidden || ocupado) return;
    ocupado = true;
    try {
      const nuevo = await parteAlDia(lee(), est);
      if (nuevo !== lee() && masReciente(lee(), nuevo) === nuevo) pon(nuevo);
    } finally { ocupado = false; }
  };
  mira();
  setInterval(mira, CADA_MS);
  document.addEventListener('visibilitychange', mira);
}

/** Pone encima de parte.json el estado de cada elemento leído ahora mismo
 *  de la estación, por su id. El inventario y el cruce con OSM siguen siendo
 *  los de parte.json: aquí sólo cambia `estado`. */
export async function enDirecto(parte, base, ahora = new Date()) {
  const respuestas = await Promise.all(Object.keys(ZONAS_DIRECTO).map(z =>
    fetch(`${base}/spotlio/${z}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))))));
  return superpone(parte, respuestas, ahora);
}

const TRADUCE = { open: 'abierto', opened: 'abierto', close: 'cerrado', closed: 'cerrado', standby: 'espera',
                  'stand-by': 'espera', waiting: 'espera', wait: 'espera', delayed: 'espera', forecast: 'espera',
                  scheduled: 'espera', pending: 'espera' };
const PISADO = { groomed: 'pisada', 'not-groomed': 'sin pisar', 'partially-groomed': 'pisada en parte' };

export function superpone(parte, respuestas, ahora = new Date()) {
  const porId = new Map();
  for (const z of respuestas) for (const g of Object.values(z?.groups || {})) {
    for (const it of g.items || []) {
      porId.set(it.id, { estado: TRADUCE[String(it.status || '').toLowerCase()] || 'sin_datos',
                         pisado: PISADO[it.tread] });
    }
  }
  const elementos = parte.elementos.map(e => {
    const v = porId.get(e.id);
    return v ? { ...e, estado: v.estado, ...(e.tipo === 'pista' && v.pisado ? { pisado: v.pisado } : {}) } : e;
  });
  const iso = ahora.toISOString().replace(/\.\d+Z$/, 'Z');
  return { ...parte, elementos, directo: true, consultado_en: iso, actualizado_fuente: iso };
}

/* ---------------------------------------------------- vigencia */

/** Qué se puede creer del parte ahora mismo.
 *  apertura: los estados valen (parte de hace menos de VIGENCIA_MIN).
 *  nieve: el espesor vale (parte de hoy). */
export function vigencia(parte, ahora = new Date()) {
  if (!parte) return { estado: 'ninguno', apertura: false, nieve: false, texto: 'El parte de la estación no está disponible.' };
  if (parte.estado === 'pendiente_autorizacion') {
    return { estado: 'pendiente', apertura: false, nieve: false,
             texto: 'Sin parte oficial: pendiente de que Baqueira autorice a COTA a leerlo.' };
  }
  if (parte.estado === 'error') {
    return { estado: 'error', apertura: false, nieve: false, texto: 'El parte de la estación no ha respondido en la última actualización.' };
  }
  const cuando = new Date(parte.actualizado_fuente || parte.consultado_en);
  const m = madrid(cuando), hoy = madrid(ahora);
  const edadMin = Math.round((ahora - cuando) / 60000);
  const demo = parte.estado === 'demo';
  const apertura = demo || (edadMin >= -5 && edadMin <= VIGENCIA_MIN);
  return {
    estado: demo ? 'demo' : apertura ? 'ok' : 'viejo', demo, apertura,
    nieve: demo || m.fecha === hoy.fecha, fecha: demo ? hoy.fecha : m.fecha, hora: m.hora, edadMin,
    texto: demo ? 'Demostración: estados y espesores inventados sobre el inventario real.'
      : apertura ? `Parte oficial de Baqueira de las ${m.hora}.`
      : `Último parte de Baqueira: ${m.fecha === hoy.fecha ? 'hoy' : m.fecha.split('-').reverse().join('/')} a las ${m.hora}. La apertura de entonces ya no vale.`,
  };
}

/* ------------------------------------------------- escalas */

/** Las escalas de cinco puntos con que la estación enseña el viento, la
 *  visibilidad y el relieve (cómo se distingue el terreno). Los puntos
 *  acompañan a la palabra, nunca la sustituyen. La estación sólo ha enseñado
 *  «total» hasta ahora (2026-11-14): los escalones intermedios son los que
 *  traduce cota/parte.py y, si llega otra palabra, sale sin puntos. */
export const ESCALA = {
  viento: { calma: 1, flojo: 2, moderado: 3, fuerte: 4, 'muy fuerte': 5 },
  grado: { nula: 1, escasa: 2, media: 3, buena: 4, total: 5 },
};
export function puntos(valor, escala) {
  const n = ESCALA[escala]?.[String(valor || '').toLowerCase()];
  if (!n) return '';
  return `<span class="mu-puntos" aria-hidden="true">${[1, 2, 3, 4, 5].map(i => `<i${i <= n ? ' class="on"' : ''}></i>`).join('')}</span>`;
}

/* ------------------------------------------------ por sector */

const clave = (nombre, sector) => `${nombre}|${sector}`;

/** Estado de cada trazado de OSM. Si dos elementos del parte caen en el
 *  mismo trazado, abierto si lo está alguno. */
function estadosOsm(parte, tipo) {
  const salida = new Map();
  const peso = { abierto: 3, espera: 2, cerrado: 1, sin_datos: 0 };
  for (const e of parte?.elementos || []) {
    if (e.tipo !== tipo) continue;
    for (const o of e.osm || []) {
      const k = clave(o.nombre, o.sector), ya = salida.get(k);
      if (!ya || peso[e.estado] > peso[ya]) salida.set(k, e.estado);
    }
  }
  return salida;
}

/** Pisado de cada trazado de OSM, de las pistas que el parte da por
 *  abiertas. Si dos pistas del parte caen en el mismo trazado, pisada si lo
 *  está alguna. */
function pisadosOsm(parte) {
  const salida = new Map();
  const peso = { pisada: 3, 'pisada en parte': 2, 'sin pisar': 1 };
  for (const e of parte?.elementos || []) {
    if (e.tipo !== 'pista' || e.estado !== 'abierto' || !peso[e.pisado]) continue;
    for (const o of e.osm || []) {
      const k = clave(o.nombre, o.sector), ya = salida.get(k);
      if (!ya || peso[e.pisado] > peso[ya]) salida.set(k, e.pisado);
    }
  }
  return salida;
}

/** Estado agregado de un sector: abierto si funciona algún remonte. */
function agregado(elementos) {
  const r = elementos.filter(e => e.tipo === 'remonte').map(e => e.estado);
  if (!r.length) return 'sin_datos';
  if (r.includes('abierto')) return 'abierto';
  if (r.includes('espera')) return 'espera';
  return r.every(e => e === 'cerrado') ? 'cerrado' : 'sin_datos';
}

const cuenta = (l, tipo) => {
  const x = l.filter(e => e.tipo === tipo);
  const c = { abiertos: x.filter(e => e.estado === 'abierto').length, total: x.length };
  // Pisadas entre las abiertas: lo que se esquía acondicionado.
  if (tipo === 'pista') c.pisadas = x.filter(e => e.estado === 'abierto' && e.pisado === 'pisada').length;
  return c;
};

/** Lo que cada sector pinta del parte. null si no hay parte que enseñar. */
export function porSector(pano, parte, vig) {
  if (!parte || !['ok', 'demo'].includes(parte.estado)) return null;
  const salida = {};
  for (const s of pano.sectores) {
    const el = parte.elementos.filter(e => e.sector === s.id);
    // Sin vigencia, el inventario se enseña y cada estado pasa a «sin datos».
    const vistos = vig.apertura ? el : el.map(e => ({ ...e, estado: 'sin_datos' }));
    const sec = parte.sectores?.[s.id] || {};
    const sensor = sec.sensor || null;
    // Baqueira tiene dos sensores (1800 y 2500); los demás, uno.
    const sensores = sec.sensores?.length ? sec.sensores : sensor ? [sensor] : [];
    salida[s.id] = {
      estado: vig.apertura ? agregado(el) : 'sin_datos',
      pistas: cuenta(vistos, 'pista'), remontes: cuenta(vistos, 'remonte'),
      accesos: cuenta(vistos, 'acceso'), aparcamientos: cuenta(vistos, 'aparcamiento'),
      elementos: vistos,
      sinTrazado: el.filter(e => (e.tipo === 'pista' || e.tipo === 'remonte') && !(e.osm || []).length).length,
      sensor: vig.nieve ? sensor : null,
      sensores: vig.nieve ? sensores : [],
      vig,
    };
  }
  return salida;
}

/** Nombres de OSM de los remontes abiertos: los que se animan (libro §15). */
export function remontesAbiertos(parte, vig) {
  if (!vig?.apertura) return new Set();
  return new Set([...estadosOsm(parte, 'remonte')].filter(([, e]) => e === 'abierto').map(([k]) => k.split('|')[0]));
}

/** Resumen de la estación para «El día»: los totales que da el parte. */
export function resumenEstacion(parte, vig) {
  if (!parte || !['ok', 'demo'].includes(parte.estado) || !vig.apertura) return null;
  const r = parte.resumen || {};
  const de = tipo => r[tipo] || cuenta(parte.elementos, tipo === 'aparcamientos' ? 'aparcamiento' : tipo.slice(0, -1));
  return {
    km: r.km, kmPisados: r.km_pisados, pistas: de('pistas'), remontes: de('remontes'), accesos: de('accesos'), aparcamientos: de('aparcamientos'),
    cadenas: parte.elementos.filter(e => e.tipo === 'acceso' && e.cadenas).map(e => e.nombre),
    vig,
  };
}

/** «La estación hoy» con un parte sencillo (el de Aramón o el de ATUDEM:
 *  abierta, remontes, pistas, km y espesor, sin el detalle por pista). Vale
 *  para el día en que se emitió; las cifras llegan como número con su total
 *  aparte (ATUDEM) o como {abiertos, total} (Aramón). Sin total, sin cifra. */
export function resumenSimple(ep) {
  if (!ep || ep.estado !== 'ok' || !ep.emitido) return null;
  const c = ep.cifras || {}, t = ep.totales || {};
  const par = (v, tot) => (v && typeof v === 'object' ? (v.abiertos != null ? v : null)
    : v != null ? { abiertos: v, total: tot || null } : null);
  const fecha = ep.emitido.slice(0, 10), { propia, hora } = horaDelParte(ep);
  const fuente = ep.fuente || 'Parte de la estación';
  const esp = c.espesor_cm;
  const remontes = par(c.remontes, t.remontes);
  // Sin rótulo (Cerler), abierta si funciona algún remonte, como el plan
  // (ruta.js → estadoPorParte); cero remontes sin rótulo no la da por cerrada.
  const abierta = ep.abierta ?? (remontes?.abiertos > 0 ? true : null);
  return {
    simple: true, abierta,
    km: par(c.km, t.km), pistas: par(c.pistas, t.pistas), remontes,
    // Con la estación cerrada el espesor no es una medida (marca 0/0).
    espesor: abierta && esp && esp.max != null && esp.max > 0 ? esp : null,
    calidad: abierta ? c.calidad || null : null,
    aviso: ep.aviso || null,
    vig: { estado: 'ok', apertura: true, demo: false, fecha, hora, horaPropia: propia, fuente: ep.fuente, url: ep.url,
           // La hora de la consulta también, para que se vea que COTA lo sigue
           // mirando aunque la estación no lo haya cambiado desde la mañana.
           texto: propia ? `${fuente}, actualizado a las ${hora}.${ep.consultado_en ? ` COTA lo ha consultado a las ${madrid(new Date(ep.consultado_en)).hora}.` : ''}`
             : `${fuente}, consultado a las ${hora}. ATUDEM no indica a qué hora envió su parte la estación.` },
  };
}

/* ----------------------------------------------------- el plan */

/** Lo que el plan del día necesita del parte: qué remontes y tramos quitar,
 *  qué aparcamientos están cerrados y si la estación entera lo está. Sólo
 *  vale para el día del parte; los otros días el plan supone todo abierto.
 *  «En espera» cuenta como cerrado: no se planifica sobre lo no confirmado.
 *  «Sin datos» no cierra nada (no se infiere), pero se cuenta y se dice. */
export function paraRuta(parte, vig, sol) {
  if (!parte || !['ok', 'demo'].includes(parte.estado) || !vig.apertura || !sol) return null;
  const er = estadosOsm(parte, 'remonte'), ep = estadosOsm(parte, 'pista');
  const cierra = e => e === 'cerrado' || e === 'espera';
  const remontes = sol.remontes.filter(r => cierra(er.get(clave(r.nombre, r.sector)))).map(r => r.id);
  const pistas = sol.pistas.filter(p => cierra(ep.get(clave(p.nombre, p.sector))));
  const tramos = [...new Set(pistas.flatMap(p => p.tramos))];
  const sinParte = sol.remontes.filter(r => !er.has(clave(r.nombre, r.sector))).length;
  const entradas = parte.elementos.filter(e => e.tipo === 'aparcamiento' && e.entrada && cierra(e.estado)).map(e => e.entrada);
  const abiertos = parte.elementos.filter(e => e.tipo === 'remonte' && e.estado === 'abierto').length;
  // Lo pisado, sólo entre las pistas abiertas: «pisada en parte» no cuenta
  // como pisada (lo que busca un principiante es la pista entera acondicionada).
  const pp = pisadosOsm(parte);
  const abiertas = sol.pistas.filter(p => !cierra(ep.get(clave(p.nombre, p.sector))));
  const sinPisar = abiertas.filter(p => ['sin pisar', 'pisada en parte'].includes(pp.get(clave(p.nombre, p.sector))));
  const pisado = pp.size ? {
    // Un tramo que comparten una pista pisada y otra sin pisar se queda.
    tramos: (() => {
      const pisados = new Set(abiertas.filter(p => pp.get(clave(p.nombre, p.sector)) === 'pisada').flatMap(p => p.tramos));
      return [...new Set(sinPisar.flatMap(p => p.tramos))].filter(t => !pisados.has(t));
    })(),
    sinPisar: sinPisar.length,
    sinDato: abiertas.filter(p => !pp.has(clave(p.nombre, p.sector))).length,
  } : null;
  return {
    fecha: vig.fecha, hora: vig.hora, demo: !!vig.demo,
    cierres: { remontes, tramos, sinPisar: pisado?.tramos || [],
               firma: `${vig.hora}:${remontes.join('.')}:${tramos.length}:${pisado?.tramos.length ?? '-'}` },
    pisado,
    cerrados: { remontes: remontes.length, pistas: pistas.length },
    remontesCerrados: sol.remontes.filter(r => remontes.includes(r.id)).map(r => r.nombre),
    sinParte, entradasCerradas: entradas, estacionCerrada: abiertos === 0,
  };
}

/* ------------------------------------------------- demostración */

function azar(semilla) {
  let s = semilla >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
                 t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Un parte INVENTADO con la forma de parte.json, sobre el inventario real
 *  de OSM (el del panorama y el del plan): para ver los visuales antes de
 *  tener la autorización. */
export function parteDemo(pano, sol = null, ahora = new Date()) {
  const r = azar(20261027);
  const estadoAl = (pAbierto, pEspera = 0.05) => { const x = r(); return x < pAbierto ? 'abierto' : x < pAbierto + pEspera ? 'espera' : 'cerrado'; };
  const elementos = [];
  const vistos = new Set();
  let id = 1;
  for (const rem of [...pano.remontes, ...(sol?.remontes || [])]) {
    if (vistos.has(`r|${rem.nombre}`)) continue;
    vistos.add(`r|${rem.nombre}`);
    elementos.push({ id: id++, tipo: 'remonte', nombre: rem.nombre, sector: rem.sector, estado: estadoAl(0.78),
                     osm: [{ nombre: rem.nombre, sector: rem.sector }] });
  }
  for (const p of [...pano.pistas, ...(sol?.pistas || [])]) {
    if (!p.nombre || vistos.has(`p|${p.nombre}|${p.sector}`)) continue;
    vistos.add(`p|${p.nombre}|${p.sector}`);
    elementos.push({ id: id++, tipo: 'pista', nombre: p.nombre, sector: p.sector, estado: estadoAl(0.7),
                     dificultad: p.dificultad, pisado: r() < 0.8 ? 'pisada' : 'sin pisar',
                     osm: [{ nombre: p.nombre, sector: p.sector }] });
  }
  const aparca = [['Parking 1500', 'baqueira', 'baqueira'], ['Parking Orri', 'baqueira', 'orri'],
                  ['Parking Beret', 'beret', 'beret'], ['Parking Bonaigua', 'bonaigua', 'bonaigua']];
  for (const [nombre, sector, entrada] of aparca) elementos.push({ id: id++, tipo: 'aparcamiento', nombre, sector, entrada, estado: 'abierto' });
  elementos.push({ id: id++, tipo: 'acceso', nombre: 'Bonaigua desde Baqueira', sector: 'bonaigua', estado: 'abierto', cadenas: true });
  elementos.push({ id: id++, tipo: 'acceso', nombre: "Baqueira desde Val d'Aran", sector: 'baqueira', estado: 'abierto', cadenas: false });
  const sectores = {};
  const sensorDemo = (nombre, cota, t) => ({
    sensor: nombre, cota, temperatura: t, humedad: Math.round(60 + r() * 35),
    viento: ['calma', 'flojo', 'moderado', 'fuerte'][Math.floor(r() * 4)], viento_dir: ['N', 'NW', 'W'][Math.floor(r() * 3)],
    visibilidad: ['total', 'buena', 'media'][Math.floor(r() * 3)], relieve: ['total', 'buena', 'escasa'][Math.floor(r() * 3)],
    riesgo_aludes: 2,
    nieve: { espesor_cm: Math.round(70 + r() * 90), base_cm: Math.round(50 + r() * 40), nueva_cm: Math.round(r() * 20), tipo: ['polvo', 'dura', 'compactada'][Math.floor(r() * 3)] },
    avisos: [], apto_verificacion: false,
  });
  for (const s of pano.sectores) {
    const t = Math.round(-9 + r() * 6);
    // Baqueira tiene dos sensores en la estación real: 1800 (base) y 2500 (alta).
    const lista = s.id === 'baqueira'
      ? [sensorDemo('Baqueira 1800', 'base', t + 4), sensorDemo('Baqueira 2500', 'alta', t)]
      : [sensorDemo(s.nombre, null, t)];
    sectores[s.id] = { sensor: lista[0], sensores: lista };
  }
  const hace = new Date(ahora.getTime() - 12 * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  return { estado: 'demo', consultado_en: hace, actualizado_fuente: hace, cita: 'Demostración con parte inventado',
           resumen: { km: { abiertos: 128, total: 175 }, km_pisados: { abiertos: 96, total: 110 } }, sectores, elementos };
}
