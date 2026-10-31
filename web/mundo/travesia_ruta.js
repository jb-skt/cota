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
const DE_LA_COTA = ['nubosidad', 'nubosidadBaja', 'nubosidadMedia', 'nubosidadAlta', 'visibilidad', 'nieve', 'miembros'];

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
    const ult = fuera.at(-1);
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
  if (!p) return 'Sin pegas en la ruta a esas horas.';
  const a = paradas[p.tramo].nudo, b = paradas[p.tramo + 1].nudo;
  const tramo = `entre ${a.nombre || 'el inicio del trazado'} y ${b.nombre || 'el final del trazado'}`;
  const motivo = p.motivo[0].toUpperCase() + p.motivo.slice(1);
  if (p.motivo === 'sin datos') return `Sin previsión hora a hora ${tramo}.`;
  return `${motivo} ${tramo}, ${horas(p.desde, p.hasta)}.`;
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
