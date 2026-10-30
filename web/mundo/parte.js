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

export function superpone(parte, respuestas, ahora = new Date()) {
  const porId = new Map();
  for (const z of respuestas) for (const g of Object.values(z?.groups || {})) {
    for (const it of g.items || []) porId.set(it.id, TRADUCE[String(it.status || '').toLowerCase()] || 'sin_datos');
  }
  const elementos = parte.elementos.map(e => (porId.has(e.id) ? { ...e, estado: porId.get(e.id) } : e));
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
  return { abiertos: x.filter(e => e.estado === 'abierto').length, total: x.length };
};

/** Lo que cada sector pinta del parte. null si no hay parte que enseñar. */
export function porSector(pano, parte, vig) {
  if (!parte || !['ok', 'demo'].includes(parte.estado)) return null;
  const salida = {};
  for (const s of pano.sectores) {
    const el = parte.elementos.filter(e => e.sector === s.id);
    // Sin vigencia, el inventario se enseña y cada estado pasa a «sin datos».
    const vistos = vig.apertura ? el : el.map(e => ({ ...e, estado: 'sin_datos' }));
    const sensor = parte.sectores?.[s.id]?.sensor || null;
    salida[s.id] = {
      estado: vig.apertura ? agregado(el) : 'sin_datos',
      pistas: cuenta(vistos, 'pista'), remontes: cuenta(vistos, 'remonte'),
      accesos: cuenta(vistos, 'acceso'), aparcamientos: cuenta(vistos, 'aparcamiento'),
      elementos: vistos,
      sinTrazado: el.filter(e => (e.tipo === 'pista' || e.tipo === 'remonte') && !(e.osm || []).length).length,
      sensor: vig.nieve ? sensor : null,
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
    km: r.km, pistas: de('pistas'), remontes: de('remontes'), accesos: de('accesos'), aparcamientos: de('aparcamientos'),
    cadenas: parte.elementos.filter(e => e.tipo === 'acceso' && e.cadenas).map(e => e.nombre),
    vig,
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
  return {
    fecha: vig.fecha, hora: vig.hora, demo: !!vig.demo,
    cierres: { remontes, tramos, firma: `${vig.hora}:${remontes.join('.')}:${tramos.length}` },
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
  for (const s of pano.sectores) {
    const t = Math.round(-9 + r() * 6);
    sectores[s.id] = { sensor: {
      sensor: s.nombre, temperatura: t, humedad: Math.round(60 + r() * 35),
      viento: ['calma', 'flojo', 'moderado'][Math.floor(r() * 3)], viento_dir: ['N', 'NW', 'W'][Math.floor(r() * 3)],
      visibilidad: 'total', riesgo_aludes: 2,
      nieve: { espesor_cm: Math.round(70 + r() * 90), base_cm: Math.round(50 + r() * 40), nueva_cm: Math.round(r() * 20), tipo: ['polvo', 'dura', 'compactada'][Math.floor(r() * 3)] },
      avisos: [], apto_verificacion: false,
    } };
  }
  const hace = new Date(ahora.getTime() - 12 * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  return { estado: 'demo', consultado_en: hace, actualizado_fuente: hace, cita: 'Demostración con parte inventado',
           resumen: { km: { abiertos: 128, total: 175 } }, sectores, elementos };
}
