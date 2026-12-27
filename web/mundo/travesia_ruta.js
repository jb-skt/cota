/* COTA · Planifica tu travesía: la ruta por paradas y su tiempo.
 *
 * Sin DOM. Recibe el grafo (datos/travesia_grafo.json, de
 * construccion/travesia_grafo.py), la previsión (datos/prevision.json) y una
 * ruta: una salida, una lista de tramos con su sentido, el día, la hora de
 * salida y el ritmo. Devuelve, para cada parada y cada tramo, la hora a la
 * que se pasa y el tiempo a esa hora y a esa altitud, el sol en la ladera,
 * el indicio de placas y las pegas; y qué día de los próximos tiene menos.
 *
 * Todo es ESTIMADO:
 *   · el horario es una convención de COTA (D-20): 350 m/h de subida y
 *     4 km/h en llano; se toma el mayor y se suma la mitad del menor; la
 *     bajada, a tres veces el ritmo de subida. No es un tiempo medido.
 *   · el tiempo es el del punto COTA más cercano llevado a la altitud
 *     (travesia_tiempo.js → aAltitud), no una previsión hecha para ese sitio.
 *   · las pegas usan la misma valoración que «Dónde y cuándo hay pegas»
 *     (prevision.js → valoraCota), con la cota calculada como en la
 *     estación (meteo.js → derivaCota).
 * COTA no evalúa el peligro de aludes: el indicio de placas es un indicio.
 */

import { cotaNieve, derivaCota, posicionSolar } from './meteo.js';
import { instanteDe } from './datos.js';
import { valoraCota } from './prevision.js';
import { aAltitud, indicioViento, puntoCercano, solDelDia, SOL_DESDE, SOL_HASTA, SOL_PASO } from './travesia_tiempo.js';

/* Horario (D-20). Ritmos de subida en m/h. */
export const RITMOS = { tranquilo: 300, normal: 350, rapido: 450 };
const LLANO_KMH = 4;
const BAJADA_X = 3;                     // se baja a 3 veces el ritmo de subida
export const PAUSA_REFUGIO_MIN = 15;    // parada en un refugio que no es el final
const MUESTRA_M = 300;                  // tiempo cada ~300 m de tramo

/* Campos que no cambian con la altitud de forma conocida: se toman de la
 * cota del sector más próxima en altitud. */
const DE_LA_COTA = ['nubosidad', 'nubosidadBaja', 'nubosidadMedia', 'nubosidadAlta', 'visibilidad', 'humedadCota', 'nieve', 'miembros'];

const PEGAS_ORDEN = ['viento muy fuerte', 'niebla densa', 'lluvia', 'aguanieve', 'viento fuerte', 'niebla',
  'nevando fuerte', 'nevando', 'llovizna', 'indicio de placas', 'de noche', 'sin datos'];

/* ---------------------------------------------------------------- horario */

/** Minutos para subir `sube` m, bajar `baja` m y andar `metros` en llano. */
export function minutos(sube, baja, metros, ritmo = RITMOS.normal) {
  const vertical = sube / ritmo + baja / (ritmo * BAJADA_X);
  const llano = metros / 1000 / LLANO_KMH;
  return 60 * (Math.max(vertical, llano) + Math.min(vertical, llano) / 2);
}

/** Los tramos que salen de un nudo, en los dos sentidos: [{ tramo, sentido, hasta }]. */
export function siguientes(grafo, nudo) {
  const fuera = [];
  for (const t of grafo.tramos) {
    if (t.desde === nudo) fuera.push({ tramo: t, sentido: 1, hasta: t.hasta });
    if (t.hasta === nudo && t.desde !== nudo) fuera.push({ tramo: t, sentido: -1, hasta: t.desde });
    if (t.desde === nudo && t.hasta === nudo) fuera.push({ tramo: t, sentido: -1, hasta: t.desde });
  }
  return fuera;
}

/** El perfil en el sentido de la marcha: [[m, z, pendiente]] desde 0. */
export function perfilEnSentido(t, sentido) {
  if (sentido > 0) return t.perfil;
  const largo = t.perfil.at(-1)[0];
  return [...t.perfil].reverse().map(([m, z, p]) => [largo - m, z, p]);
}

/** Minuto (desde la salida del tramo) en cada punto del perfil, con la
 *  regla de horario aplicada trozo a trozo. */
function minutosPorPunto(perfil, ritmo) {
  const fuera = [0];
  for (let k = 1; k < perfil.length; k++) {
    const dz = perfil[k][1] - perfil[k - 1][1];
    fuera.push(fuera[k - 1] + minutos(Math.max(0, dz), Math.max(0, -dz), perfil[k][0] - perfil[k - 1][0], ritmo));
  }
  return fuera;
}

/* ---------------------------------------------------------------- tiempo */

const indicesHora = new WeakMap();
function indiceHora(prev, dia, minuto) {
  let mapa = indicesHora.get(prev);
  if (!mapa) indicesHora.set(prev, mapa = new Map(prev.horas.map((h, i) => [h, i])));
  const h = Math.round(minuto / 60);
  if (h > 23) return null;              // la ruta pasa de medianoche: otro día
  return mapa.get(`${dia}T${String(h).padStart(2, '0')}:00`) ?? null;
}

/** La cota de un sector a una altitud y una hora, con las mismas derivadas
 *  que las cotas de la estación (viento en palabras, visibilidad, nube,
 *  tipo de precipitación). ESTIMADO. */
export function cotaEn(sector, i, z) {
  const alta = sector.cotas.alta.series;
  const cercana = ['baja', 'media', 'alta'].map(k => sector.cotas[k])
    .reduce((a, b) => (Math.abs(b.m - z) < Math.abs(a.m - z) ? b : a));
  const bruto = {
    temperatura: aAltitud(sector, 'temperatura', i, z),
    rocio: aAltitud(sector, 'rocio', i, z),
    viento: aAltitud(sector, 'viento', i, z, { prolonga: false }),
    rachas: aAltitud(sector, 'rachas', i, z, { prolonga: false }),
    direccion: alta.direccion?.[i] ?? null,
    precipitacion: alta.precipitacion?.[i] ?? null,
    congelacion: alta.congelacion?.[i] ?? null,
  };
  for (const k of DE_LA_COTA) bruto[k] = cercana.series[k]?.[i] ?? null;
  const cn = cotaNieve(bruto.congelacion);
  // Como travesia.js → filasTiempo: nieve por encima de la cota de nieve.
  bruto.fase = (bruto.precipitacion ?? 0) > 0.05
    ? (cn != null ? (z >= cn ? 'nieve' : 'lluvia') : (cercana.series.fase?.[i] ?? null)) : null;
  return derivaCota(bruto, z, cn);
}

/** Tiempo en un punto a un minuto del día: la cota, su valoración y si es
 *  de noche. `null` en la cota = fuera de la previsión hora a hora. */
function tiempoEn(prev, ref, dia, minuto, z, lat, lon) {
  const i = indiceHora(prev, dia, minuto);
  const sector = prev.sectores[ref.sector];
  const noche = posicionSolar(instanteDe(`${dia}T${hhmm(Math.min(minuto, 23 * 60 + 59))}`), lat, lon).altitud <= 0;
  if (i == null || !sector) return { i: null, c: null, valoracion: null, noche };
  const c = cotaEn(sector, i, z);
  return { i, c, valoracion: valoraCota(c), noche };
}

const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

/* ------------------------------------------------------------------ ruta */

/**
 * ruta = { salida: idNudo, pasos: [{ tramo: idTramo, sentido: 1 | -1 }],
 *          dia: 'AAAA-MM-DD', hora: 'HH:MM', ritmo: 'normal' }
 */
export function calculaRuta(grafo, prev, ruta) {
  const nudos = new Map(grafo.nudos.map(n => [n.id, n]));
  const tramos = new Map(grafo.tramos.map(t => [t.id, t]));
  const ritmo = RITMOS[ruta.ritmo] ?? RITMOS.normal;
  const [h, m] = ruta.hora.split(':').map(Number);
  let reloj = h * 60 + m;
  const refDe = n => puntoCercano(prev, n.lat, n.lon);

  const parada = (nudo, llegada, sale) => {
    const ref = refDe(nudo);
    return { nudo, llegada, sale, ref, tiempo: tiempoEn(prev, ref, ruta.dia, llegada, nudo.z, nudo.lat, nudo.lon) };
  };

  let actual = nudos.get(ruta.salida);
  const paradas = [parada(actual, reloj, reloj)];
  const fuera = [];
  ruta.pasos.forEach((paso, k) => {
    const t = tramos.get(paso.tramo);
    const desde = paso.sentido > 0 ? t.desde : t.hasta;
    if (desde !== actual.id) throw new Error(`el tramo ${t.id} no sale de ${actual.id}`);
    const perfil = perfilEnSentido(t, paso.sentido);
    const mins = minutosPorPunto(perfil, ritmo);
    const sale = reloj;
    const alto = t.sol.reduce((a, b) => (b.z > a.z ? b : a));
    const ref = puntoCercano(prev, alto.lat, alto.lon);

    // tiempo cada ~MUESTRA_M y en los dos extremos
    const muestras = [];
    let ultimo = -Infinity;
    perfil.forEach(([mm, z], j) => {
      if (j === 0 || j === perfil.length - 1 || mm - ultimo >= MUESTRA_M) {
        ultimo = mm;
        const minuto = sale + mins[j];
        const sol = t.sol.reduce((a, b) => (Math.abs(posSol(b, t, paso.sentido) - mm) < Math.abs(posSol(a, t, paso.sentido) - mm) ? b : a));
        muestras.push({ m: mm, z, minuto, ...tiempoEn(prev, ref, ruta.dia, minuto, z, sol.lat, sol.lon) });
      }
    });

    // sol en la ladera a la hora de paso por cada punto de sol del tramo
    const sol = t.sol.map(p => {
      const mm = posSol(p, t, paso.sentido);
      const j = perfil.findIndex(x => x[0] >= mm);
      const minuto = sale + mins[j < 0 ? perfil.length - 1 : j];
      const k = Math.floor((minuto - SOL_DESDE) / SOL_PASO);
      const serie = solDelDia(p, ruta.dia);
      const estado = minuto < SOL_DESDE || minuto >= SOL_HASTA ? 'noche' : serie[k];
      return { m: mm, z: p.z, minuto, estado };
    }).sort((a, b) => a.m - b.m);

    reloj = sale + mins.at(-1);
    const iFin = indiceHora(prev, ruta.dia, reloj);
    const placas = t.orientacion != null && iFin != null && prev.sectores[ref.sector]
      ? indicioViento(prev, t.orientacion, prev.sectores[ref.sector], ruta.dia, iFin) : null;

    actual = nudos.get(paso.sentido > 0 ? t.hasta : t.desde);
    const ultimoPaso = k === ruta.pasos.length - 1;
    const pausa = !ultimoPaso && actual.tipo === 'refugio' ? PAUSA_REFUGIO_MIN : 0;
    paradas.push(parada(actual, reloj, reloj + pausa));
    fuera.push({ tramo: t, sentido: paso.sentido, sale, llega: reloj, minutos: Math.round(mins.at(-1)),
                 perfil, horas: mins.map(x => sale + x),
                 sube: paso.sentido > 0 ? t.sube_m : t.baja_m, baja: paso.sentido > 0 ? t.baja_m : t.sube_m,
                 ref, muestras, sol, placas, pegas: pegasDeTramo(muestras, placas, k) });
    reloj += pausa;
  });

  const pegas = fuera.flatMap(x => x.pegas);
  return { paradas, tramos: fuera, pegas, peor: peorPega(pegas), llegada: reloj,
           ritmo, frase: frase(pegas, paradas) };
}

/** Distancia del punto de sol desde el principio del tramo, en el sentido de la marcha. */
function posSol(p, t, sentido) {
  return sentido > 0 ? p.m : t.largo_m - p.m;
}

/* ------------------------------------------------------------------ pegas */

/** Las pegas de un tramo: cada condicionante seguido, con su primera y su
 *  última hora; la noche; el indicio de placas; y «sin datos» si la ruta
 *  pasa fuera de la previsión hora a hora. */
function pegasDeTramo(muestras, placas, k) {
  const fuera = [];
  const pon = (motivo, nivel, a, b) => {
    // La última del mismo motivo, no la última apuntada: si dos coinciden
    // a la vez («nevando» y «de noche») se alternan y no se unirían nunca.
    const ult = fuera.findLast(x => x.motivo === motivo);
    if (ult && ult.motivo === motivo && ult.hasta >= a.minuto - 60) { ult.hasta = b.minuto; ult.nivel = Math.max(ult.nivel, nivel); return; }
    fuera.push({ motivo, nivel, desde: a.minuto, hasta: b.minuto, z: a.z, tramo: k });
  };
  for (const s of muestras) {
    if (!s.c) pon('sin datos', 1, s, s);
    else if (s.valoracion?.motivo) pon(s.valoracion.motivo, s.valoracion.nivel, s, s);
    if (s.noche) pon('de noche', 1, s, s);
  }
  if (placas) fuera.push({ motivo: 'indicio de placas', nivel: 1, desde: muestras[0].minuto,
                           hasta: muestras.at(-1).minuto, tramo: k, viento: Math.round(placas.v) });
  return fuera;
}

/** La peor pega: más nivel; a igual nivel, la de PEGAS_ORDEN; luego la primera. */
export function peorPega(pegas) {
  let peor = null;
  for (const p of pegas) {
    if (!peor || p.nivel > peor.nivel ||
        (p.nivel === peor.nivel && PEGAS_ORDEN.indexOf(p.motivo) < PEGAS_ORDEN.indexOf(peor.motivo))) peor = p;
  }
  return peor;
}

const horas = (a, b) => {
  const f = m => (Math.round(m) % 60 ? hhmm(m) : `${Math.round(m / 60)}`);
  return Math.abs(b - a) < 30 ? `hacia las ${hhmm(a)}` : `de ${f(a)} a ${f(b)}${Math.round(b) % 60 ? '' : ' h'}`;
};

/** Una frase con la pega principal de la ruta, o que no hay. */
function frase(pegas, paradas) {
  const p = peorPega(pegas);
  if (!p) return 'Sin viento fuerte, niebla, lluvia ni nieve en la ruta a esas horas.';
  const a = paradas[p.tramo].nudo, b = paradas[p.tramo + 1].nudo;
  const tramo = `entre ${a.nombre || 'el inicio del trazado'} y ${b.nombre || 'el final del trazado'}`;
  const motivo = p.motivo[0].toUpperCase() + p.motivo.slice(1);
  if (p.motivo === 'sin datos') return `Sin previsión hora a hora ${tramo}.`;
  return `${motivo} ${tramo}, ${horas(p.desde, p.hasta)}.`;
}

/* -------------------------------------------------------------- recorrido */

/** Bandas de pendiente del terreno, en grados: las de los mapas de aludes
 *  (las mismas que la capa de pendientes de Travesía). */
export const BANDAS = [30, 35, 40];
export const banda = p => BANDAS.filter(b => p >= b).length;   // 0: < 30°, 3: ≥ 40°
const VENTANA_M = 200;                  // «lo más empinado»: la media de 200 m seguidos

const metros = (a, b) => Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));

/** La ruta de un día entera, de principio a fin, para el resumen y el mapa.
 *  `r` es lo que devuelve calculaRuta. Distancias en metros desde la salida.
 *   · puntos: el perfil seguido [{ m, z, pend, minuto }] (cada ~60 m);
 *   · linea: la geometría [{ lat, lon, m }], con la distancia de cada tramo
 *     ajustada a la de su perfil para que el mapa y el perfil coincidan;
 *   · paradas [{ m, i, nudo, llegada }]; pegas por distancia [{ desde, hasta, motivo, nivel }];
 *   · cifras: km, sube, baja, zMin, zMax, alto (el punto más alto),
 *     empinado (los 200 m de más pendiente media), pct35, duración. */
export function recorrido(r) {
  const puntos = [], linea = [], pegas = [];
  const paradas = [{ m: 0, i: 0, nudo: r.paradas[0].nudo, llegada: r.paradas[0].llegada }];
  let base = 0;
  r.tramos.forEach((t, k) => {
    t.perfil.forEach(([m, z, pend], j) => { if (j || !k) puntos.push({ m: base + m, z, pend, minuto: t.horas[j] }); });
    const geo = t.sentido > 0 ? t.tramo.linea : [...t.tramo.linea].reverse();
    const parcial = [0];
    for (let j = 1; j < geo.length; j++) parcial.push(parcial[j - 1] + metros(geo[j - 1], geo[j]));
    const escala = parcial.at(-1) ? t.tramo.largo_m / parcial.at(-1) : 0;
    geo.forEach(([lat, lon], j) => { if (j || !k) linea.push({ lat, lon, m: base + parcial[j] * escala }); });

    const corte = (lista, i) => [base + (i ? (lista[i - 1].m + lista[i].m) / 2 : 0),
                                 base + (i < lista.length - 1 ? (lista[i].m + lista[i + 1].m) / 2 : t.tramo.largo_m)];
    const pon = (motivo, nivel, desde, hasta) => {
      const u = pegas.findLast(x => x.motivo === motivo);
      if (u && desde - u.hasta < 1) { u.hasta = Math.max(u.hasta, hasta); u.nivel = Math.max(u.nivel, nivel); }
      else pegas.push({ motivo, nivel, desde, hasta });
    };
    t.muestras.forEach((s, i) => {
      const [a, b] = corte(t.muestras, i);
      if (!s.c) pon('sin datos', 1, a, b);
      else if (s.valoracion?.motivo) pon(s.valoracion.motivo, s.valoracion.nivel, a, b);
      if (s.noche) pon('de noche', 1, a, b);
    });
    if (t.placas) pon('indicio de placas', 1, base, base + t.tramo.largo_m);
    base += t.tramo.largo_m;
    paradas.push({ m: base, i: k + 1, nudo: r.paradas[k + 1].nudo, llegada: r.paradas[k + 1].llegada });
  });
  if (!puntos.length) return null;

  const zs = puntos.map(p => p.z);
  const alto = puntos.reduce((a, b) => (b.z > a.z ? b : a));
  // Los VENTANA_M de más pendiente media (dos punteros sobre el perfil).
  let empinado = null;
  for (let i = 0, j = 0; i < puntos.length; i++) {
    while (j < puntos.length - 1 && puntos[j].m - puntos[i].m < VENTANA_M) j++;
    if (puntos[j].m - puntos[i].m < VENTANA_M && empinado) break;
    const tramo = puntos.slice(i, j + 1);
    const media = tramo.reduce((a, p) => a + p.pend, 0) / tramo.length;
    if (!empinado || media > empinado.pend) empinado = { desde: puntos[i].m, hasta: puntos[j].m, pend: media };
  }
  let largo35 = 0;
  for (let i = 1; i < puntos.length; i++) if (puntos[i].pend >= 35) largo35 += puntos[i].m - puntos[i - 1].m;

  return {
    puntos, linea, paradas, pegas,
    km: base / 1000,
    sube: r.tramos.reduce((a, t) => a + t.sube, 0), baja: r.tramos.reduce((a, t) => a + t.baja, 0),
    zMin: Math.min(...zs), zMax: Math.max(...zs), alto,
    empinado: empinado && { ...empinado, pend: Math.round(empinado.pend) },
    pct35: base ? Math.round(100 * largo35 / base) : 0,
    duracion: r.llegada - r.paradas[0].sale,
  };
}

/** Dónde se está y a qué altura y hora a `m` metros de la salida. */
export function puntoEn(rec, m) {
  const entre = (lista, campo) => {
    let lo = 0, hi = lista.length - 1;
    if (m <= lista[0][campo]) return [lista[0], lista[0], 0];
    if (m >= lista[hi][campo]) return [lista[hi], lista[hi], 0];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lista[mid][campo] <= m) lo = mid; else hi = mid; }
    const a = lista[lo], b = lista[hi];
    return [a, b, b[campo] > a[campo] ? (m - a[campo]) / (b[campo] - a[campo]) : 0];
  };
  const [g0, g1, f] = entre(rec.linea, 'm');
  const [p0, p1, h] = entre(rec.puntos, 'm');
  return { m, lat: g0.lat + (g1.lat - g0.lat) * f, lon: g0.lon + (g1.lon - g0.lon) * f,
           z: p0.z + (p1.z - p0.z) * h, pend: p0.pend + (p1.pend - p0.pend) * h,
           minuto: p0.minuto + (p1.minuto - p0.minuto) * h };
}

/* ------------------------------------------------------- volver al coche */

/**
 * «Ya no subo más»: los caminos más rápidos (con el horario de D-20) desde un
 * nudo a cada uno de los `destinos`, sólo por tramos reseñados. No es una
 * recomendación de COTA: es el encadenado de reseñas que menos tiempo
 * estimado suma. Varias reseñas suelen compartir el mismo trozo (la
 * aproximación por el valle): a igual tiempo gana la de menos dificultad
 * (2 min por cada grado de la escala Labande por encima de S1), para no
 * llevar a nadie de vuelta por el tramo de una canal S5. `subeMax` descarta
 * los caminos que suben más de eso. Devuelve como mucho `max`, del más corto
 * al más largo:
 * [{ hasta, pasos: [{ tramo, sentido }], minutos, sube, baja, km }].
 */
export function caminosDeVuelta(grafo, desde, destinos, { ritmo = RITMOS.normal, max = 3, subeMax = Infinity } = {}) {
  const dificultad = t => Math.max(0, (Number(String(t.labande || '').match(/\d/)?.[0]) || 1) - 1) * 2;
  const dist = new Map([[desde, 0]]), previo = new Map(), hecho = new Set();
  const cola = [[0, desde]];
  while (cola.length) {
    cola.sort((a, b) => a[0] - b[0]);
    const [d, n] = cola.shift();
    if (hecho.has(n)) continue;
    hecho.add(n);
    for (const s of siguientes(grafo, n)) {
      const t = s.tramo;
      const sube = s.sentido > 0 ? t.sube_m : t.baja_m, baja = s.sentido > 0 ? t.baja_m : t.sube_m;
      const nd = d + minutos(sube, baja, t.largo_m, ritmo) + dificultad(t);
      if (nd < (dist.get(s.hasta) ?? Infinity)) {
        dist.set(s.hasta, nd);
        previo.set(s.hasta, { desde: n, paso: { tramo: t.id, sentido: s.sentido }, t, sube, baja });
        cola.push([nd, s.hasta]);
      }
    }
  }
  return [...new Set(destinos)].filter(id => id !== desde && dist.has(id)).map(id => {
    const pasos = [];
    let sube = 0, baja = 0, km = 0;
    for (let n = id; n !== desde;) {
      const p = previo.get(n);
      pasos.unshift(p.paso); sube += p.sube; baja += p.baja; km += p.t.largo_m / 1000;
      n = p.desde;
    }
    const min = pasos.reduce((a, p) => {
      const t = grafo.tramos.find(x => x.id === p.tramo);
      return a + minutos(p.sentido > 0 ? t.sube_m : t.baja_m, p.sentido > 0 ? t.baja_m : t.sube_m, t.largo_m, ritmo);
    }, 0);
    return { hasta: id, pasos, minutos: Math.round(min), sube, baja, km };
  }).filter(c => c.sube <= subeMax).sort((a, b) => a.minutos - b.minutos || String(a.hasta).localeCompare(String(b.hasta))).slice(0, max);
}

/* ------------------------------------------------------------------ GPX */

const xml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

/**
 * La ruta en GPX 1.1 para Garmin, Suunto, Coros, Wikiloc…: un track con la
 * altitud del MDT05 en cada punto y las paradas como waypoints. Lleva la
 * atribución de los trazados (camptocamp, CC BY-SA, con el enlace a cada
 * reseña) y el aviso de que no es una ruta segura. Sin horas: las de COTA son
 * estimadas y un reloj las tomaría por un ritmo objetivo.
 *   rec: recorrido(); r: calculaRuta(); opciones: { nombre, fecha }.
 */
export function gpx(rec, r, { nombre = 'Travesía', fecha = '' } = {}) {
  const resenas = [...new Map(r.tramos.filter(t => t.tramo.url).map(t => [t.tramo.url, t.tramo])).values()];
  const desc = `Planifica tu travesía (COTA)${fecha ? `, ${fecha}` : ''}. Trazados de camptocamp.org (CC BY-SA): ` +
    `${resenas.map(t => [t.cima_resena, t.titulo].filter(Boolean).join(', ')).join('; ')}. ` +
    'Encadenar reseñas no hace la ruta segura: consulta el boletín de aludes antes de salir.';
  const fmt = n => n.toFixed(6);
  const puntos = rec.linea.map(p => `      <trkpt lat="${fmt(p.lat)}" lon="${fmt(p.lon)}"><ele>${Math.round(puntoEn(rec, p.m).z)}</ele></trkpt>`);
  const paradas = rec.paradas.map((p, k) => {
    const n = p.nudo;
    return `  <wpt lat="${fmt(n.lat)}" lon="${fmt(n.lon)}">${n.z != null ? `<ele>${Math.round(n.z)}</ele>` : ''}` +
      `<name>${xml(`${k + 1}. ${n.nombre || 'Final del trazado'}`)}</name>` +
      `<desc>${xml(`${({ salida: 'Salida', refugio: 'Refugio', cima: 'Cima', collado: 'Collado', lago: 'Lago' })[n.tipo] || 'Parada'}. Paso estimado a las ${hhmm(p.llegada)}.`)}</desc>` +
      `<sym>${n.tipo === 'refugio' ? 'Lodge' : n.tipo === 'cima' ? 'Summit' : n.tipo === 'salida' ? 'Parking Area' : 'Flag, Blue'}</sym></wpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="COTA (Planifica tu travesía)" xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${xml(nombre)}</name>
    <desc>${xml(desc)}</desc>
    <copyright author="Colaboradores de camptocamp.org"><license>https://creativecommons.org/licenses/by-sa/3.0/</license></copyright>
${resenas.map(t => `    <link href="${xml(t.url)}"><text>${xml([t.cima_resena, t.titulo].filter(Boolean).join(', '))}</text></link>`).join('\n')}
  </metadata>
${paradas.join('\n')}
  <trk>
    <name>${xml(nombre)}</name>
    <desc>${xml(`${rec.km.toFixed(1).replace('.', ',')} km, +${Math.round(rec.sube)} m, −${Math.round(rec.baja)} m. Altitud: MDT05 del IGN.`)}</desc>
    <trkseg>
${puntos.join('\n')}
    </trkseg>
  </trk>
</gpx>
`;
}

/* ------------------------------------------------------------- qué día */

/** La peor pega de la misma ruta a la misma hora en cada día con previsión
 *  hora a hora (como mucho tres). [{ dia, peor, pegas }] */
export function queDia(grafo, prev, ruta, maxDias = 3) {
  const dias = [...new Set(prev.horas.map(h => h.slice(0, 10)))].slice(0, maxDias);
  return dias.map(dia => {
    const r = calculaRuta(grafo, prev, { ...ruta, dia });
    return { dia, peor: r.peor, pegas: r.pegas.length };
  });
}
