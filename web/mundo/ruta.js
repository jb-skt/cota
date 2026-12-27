/* COTA · la ruta del día.
 *
 * Un plan por toda la estación: dónde aparcar, qué remonte coger primero, en
 * qué remonte hacer vueltas a cada hora y por qué pistas bajar, cómo pasar
 * de un sector a otro y cómo volver al coche. Lo que manda es la nieve y el
 * tiempo en cada pista a cada hora.
 *
 * Ingredientes, todos de datos reales:
 *   · el tiempo hora a hora en cada sector y cota (motor COTA, el mismo que
 *     pinta la montaña y las fichas), incluido el viento y su dirección,
 *   · el sol en cada pista: ladera, pendiente y horizonte real sobre el MDT05
 *     (rutas_sol.py, con el modelo solar validado contra Bonaigua),
 *   · el grafo de la estación: qué pistas salen de la llegada de cada
 *     remonte, cuáles enlazan y a qué base llegan (OpenStreetMap, rutas_sol.py),
 *   · el bosque (OSM): resguarda del viento.
 *
 * Lo que NO es dato, y se dice en pantalla: cómo se traduce el sol, la
 * temperatura y el viento en estado de la nieve (umbrales de abajo), los
 * tiempos de remonte y de bajada, y la ruta en sí. Es un criterio COTA, no
 * está validado contra observación y no es el parte de la estación. Supone
 * la estación innivada y todo abierto, salvo lo que el parte de ese mismo
 * día dé por cerrado (`cierres`, parte.js → paraRuta).
 */

import { posicionSolar } from './meteo.js';
import { instanteDe } from './datos.js';
import { partes, valoraCota, valoraEstacion, diasDisponibles, sueloDelDia, fuenteNieve, puntosEsqui, NIVELES, DIA_ESQUI } from './prevision.js';
import { cuandoParte } from './parte.js';
import { espera, ABRE, ULTIMA_SUBIDA, CIERRA, velocidadLinea } from './afluencia.js';
import { superficie, transmitanciaNubes, nubosidadEfectiva, ALBEDO_NUEVA, ALBEDO_DESCONOCIDA, REHIELO_C } from './balance.js';
import { pestanasDia } from './ui.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RAD = Math.PI / 180;
const mayuscula = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ------------------------------------------------------------ parámetros */

/* Lo propio de cada estación con plan: los sectores (en el orden del terreno),
 * y las entradas: dónde se aparca y qué remonte se coge al llegar. `quedate`:
 * el sector donde esquía el principiante, si no es el de la entrada;
 * `sinPrincipiante`: por qué desde ahí no hay plan para él.
 * Baqueira: Orri es el aparcamiento entre Baqueira y Beret, en la base común
 * de Jorge Jordana y Jesús Serra. Sierra Nevada: en Pradollano no hay pistas
 * de debutantes; se sube en telecabina a Borreguiles y se baja igual.
 *
 * `temporada`: las fechas de apertura y cierre que ha ANUNCIADO la estación,
 * con su fuente y el día en que se leyeron. Fuera de ellas no hay plan (lo
 * pidió Javier el 2026-12-14: «si la estación está cerrada NO PUEDES proponer
 * plan del día»). `abre: null`: aún no ha anunciado cuándo abre para
 * esquiar, y tampoco hay plan. `pausa`: abrió y ha vuelto a cerrar (falta de
 * nieve, lluvia); `hasta: null` si no ha dicho cuándo reabre. Las estaciones
 * las mueven con la nieve (Baqueira, dos veces en 2026): hay que tenerlas al
 * día. Un parte del día con pistas abiertas manda sobre ellas.
 * `aviso`: lo que el plan tiene que decir siempre de esa estación. */
const ESTACION_PLAN = {
  'baqueira-beret': {
    // baqueira.es no se deja leer (403): la fecha es la que dieron Nevasport y
    // Lugares de Nieve el 2026-12-14; el cierre, el de su noticia de inicio de
    // temporada.
    temporada: { abre: '2026-12-19', cierra: '2027-04-04', visto: '2026-12-14',
                 fuente: 'el anuncio de Baqueira Beret recogido por Nevasport' },
    nombres: { beret: 'Beret', baciver: 'Baciver', baqueira: 'Baqueira', bonaigua: 'Bonaigua' },
    entradas: [
      { id: 'baqueira', etq: 'Baqueira 1500', remonte: 'TC Baqueira I', sector: 'baqueira' },
      { id: 'orri', etq: 'Orri', remonte: 'TSD Jorge Jordana', sector: 'baqueira' },
      { id: 'beret', etq: 'Beret 1850', remonte: 'TSD Dera Reina', sector: 'beret' },
      { id: 'bonaigua', etq: 'Bonaigua', remonte: 'TSD Bonaigua', sector: 'bonaigua' },
    ],
  },
  'sierra-nevada': {
    // Desde el 28 de noviembre sólo abre para paseo y trineos; la apertura
    // para esquiar no tiene fecha (sierranevada.es, 2026-12-14).
    temporada: { abre: null, cierra: '2027-04-25', visto: '2026-12-14', fuente: 'sierranevada.es' },
    nombres: { parador: 'Parador y Río', veleta: 'Veleta', borreguiles: 'Borreguiles', dilar: 'Loma Dílar', laguna: 'Laguna' },
    entradas: [
      { id: 'pradollano', etq: 'Pradollano', remonte: 'Telecabina Al-Ándalus', sector: 'parador', quedate: 'borreguiles' },
      { id: 'penones', etq: 'Los Peñones', remonte: 'Telesilla Virgen de las Nieves', sector: 'parador',
        sinPrincipiante: 'Desde Los Peñones el telesilla no deja en la zona de principiantes, que está en Borreguiles. Sal de Pradollano y sube en telecabina.' },
    ],
  },
  // Grandvalira: los seis núcleos con aparcamiento y el remonte con el que se
  // sube desde cada uno (nombres de OpenStreetMap). Peretol entra por el
  // telesilla de Pla de les Pedres.
  grandvalira: {
    temporada: { abre: '2026-12-04', cierra: '2027-04-04', visto: '2026-12-14',
                 fuente: 'grandvalira.com' },
    nombres: { encamp: 'Encamp', canillo: 'Canillo', tarter: 'El Tarter', soldeu: 'Soldeu y Peretol', 'grau-roig': 'Grau Roig', pas: 'Pas de la Casa' },
    entradas: [
      { id: 'encamp', etq: 'Encamp', remonte: 'TC Funicamp 1', sector: 'encamp' },
      { id: 'canillo', etq: 'Canillo', remonte: 'TC8 Canillo', sector: 'canillo' },
      { id: 'tarter', etq: 'El Tarter', remonte: 'TC10 Tarter', sector: 'tarter' },
      { id: 'soldeu', etq: 'Soldeu', remonte: 'TC8 Soldeu', sector: 'soldeu' },
      { id: 'peretol', etq: 'Peretol', remonte: 'TSD6 Pla de les Pedres Encamp', sector: 'soldeu' },
      { id: 'grau-roig', etq: 'Grau Roig', remonte: 'TSD6 Pic Blanc', sector: 'grau-roig' },
      { id: 'pas', etq: 'Pas de la Casa', remonte: 'TSD6 Font Negre', sector: 'pas' },
    ],
  },
  // Astún-Candanchú (2026-12-14): dos dominios sin remonte entre ellos (la
  // telecabina de OSM está sólo proyectada). Entradas: el aparcamiento de
  // Pista Grande y el del Tobazo en Candanchú, y el P1 de Astún (OSM), con el
  // remonte que sale a su lado. El principiante de Candanchú empieza en Pista
  // Grande, junto a los telesquís de debutantes.
  'astun-candanchu': {
    // Abrieron el 4 de diciembre y cerraron el 11 por la lluvia; esperan
    // nieve y no han dado fecha (aviso de astuncandanchu.com del 11).
    temporada: { abre: '2026-12-04', cierra: null, visto: '2026-12-14', fuente: 'astuncandanchu.com',
                 pausa: { desde: '2026-12-11', hasta: null, motivo: 'a la espera de nieve' } },
    aviso: 'Astún y Candanchú no están unidas por remontes: el plan se queda en la estación donde aparcas. Entre las dos hay un autobús lanzadera gratuito (astuncandanchu.com).',
    nombres: { tuca: 'Candanchú La Tuca', tobazo: 'Candanchú El Tobazo', raca: 'Astún La Raca', sarrios: 'Astún Sarrios y Truchas' },
    entradas: [
      { id: 'candanchu', etq: 'Candanchú, Pista Grande', remonte: 'Pista Grande I', sector: 'tuca' },
      { id: 'tobazo', etq: 'Candanchú, El Tobazo', remonte: 'Tobazo', sector: 'tobazo',
        sinPrincipiante: 'El telesilla del Tobazo deja arriba sin pistas verdes ni azules para bajar. Para empezar, aparca en Pista Grande, junto a los telesquís de debutantes.' },
      { id: 'astun', etq: 'Astún', remonte: 'Telesilla Pastores', sector: 'raca' },
    ],
  },
  // Formigal (2026-12-14). Entradas: los aparcamientos de OSM de Sextas, de
  // Sarrios (El Cantal), de Anayet y del Portalet, con el remonte de al lado.
  'formigal-panticosa': {
    // Aramón aplazó la apertura el 3 de diciembre «hasta que la situación
    // permita garantizar una apertura en condiciones», sin fecha.
    temporada: { abre: null, cierra: null, visto: '2026-12-14', fuente: 'el aviso de Aramón del 3 de diciembre' },
    nombres: { sextas: 'Sextas y Tres Hombres', izas: 'Izas-Sarrios', anayet: 'Anayet', portalet: 'Portalet' },
    entradas: [
      { id: 'sextas', etq: 'Sextas', remonte: 'Sallent', sector: 'sextas' },
      { id: 'sarrios', etq: 'Sarrios (El Cantal)', remonte: 'Collado', sector: 'izas' },
      { id: 'anayet', etq: 'Anayet', remonte: 'Anayet', sector: 'anayet' },
      { id: 'portalet', etq: 'Portalet', remonte: 'Espelunciecha', sector: 'portalet' },
    ],
  },
  // Cerler (2026-12-14). Entradas: el aparcamiento de El Molino, en el
  // pueblo, y el de Ampriu, con el telesilla de al lado.
  cerler: {
    // Abierta el 3 de diciembre según el aviso de Aramón de ese día («mantiene
    // su apertura»); el día exacto en que abrió no se leyó. Sin cierre
    // anunciado. Su parte (Aramón, aprobado) manda sobre estas fechas.
    temporada: { abre: '2026-12-03', cierra: null, visto: '2026-12-14', fuente: 'el aviso de Aramón del 3 de diciembre' },
    nombres: { cerler: 'Cerler', gallinero: 'Cogulla y Gallinero', ampriu: 'Ampriu y Castanesa' },
    entradas: [
      { id: 'molino', etq: 'Cerler, El Molino', remonte: 'Telesilla El Molino', sector: 'cerler' },
      { id: 'ampriu', etq: 'Ampriu', remonte: 'Telesilla Ampriu', sector: 'ampriu' },
    ],
  },
};
export let ORDEN, ENTRADAS;

// «sábado 19 de diciembre» (Intl pone una coma tras el día de la semana).
const fechaLarga = (f, conDia = true) => new Intl.DateTimeFormat('es-ES',
  { ...(conDia && { weekday: 'long' }), day: 'numeric', month: 'long', timeZone: 'UTC' })
  .format(new Date(`${f}T12:00:00Z`)).replace(',', '');

/** Lo que dice el parte de la estación (el de Aramón, y los que se activen
 *  con su autorización: pipeline/partes_estacion.py) para ese día: `cerrada`
 *  con la frase, `abierta` si funciona algún remonte, o null si el parte no
 *  es de ese día o no lo dice. Vale para su día y, si se emitió por la
 *  tarde, para el siguiente. */
export function estadoPorParte(ep, fecha) {
  if (!ep || ep.estado !== 'ok' || !ep.emitido) return null;
  const dia = ep.emitido.slice(0, 10);
  const manana = new Date(`${dia}T12:00:00Z`);
  manana.setUTCDate(manana.getUTCDate() + 1);
  const vale = fecha === dia || (fecha === manana.toISOString().slice(0, 10) && +ep.emitido.slice(11, 13) >= 14);
  if (!vale) return null;
  if (ep.abierta === false) {
    return { cerrada: `Según el parte de la estación ${cuandoParte(ep)}, está cerrada. El plan del día saldrá cuando abra.` };
  }
  return (ep.cifras?.remontes || 0) > 0 ? { abierta: true } : null;
}

/** ¿Está cerrada la estación ese día según las fechas que ha anunciado? La
 *  frase que lo explica, o null si ese día abre. */
export function cerradaPorTemporada(fecha, t = ESTACION_PLAN[estacionPlan].temporada) {
  if (!t) return 'COTA no tiene las fechas de temporada de esta estación: sin ellas no propone recorrido.';
  if (!t.abre) return `La estación aún no ha anunciado cuándo abre para esquiar (${t.fuente}, visto el ${fechaLarga(t.visto, false)}). El plan del día saldrá cuando abra.`;
  if (fecha < t.abre) return `Según ${t.fuente}, abre el ${fechaLarga(t.abre)}. El plan del día saldrá cuando abra.`;
  const p = t.pausa;
  if (p && fecha >= p.desde && (!p.hasta || fecha < p.hasta)) {
    return `Según ${t.fuente}, está cerrada desde el ${fechaLarga(p.desde)}${p.motivo ? ` ${p.motivo}` : ''}`
      + (p.hasta ? ` y vuelve a abrir el ${fechaLarga(p.hasta)}.` : ' y aún no ha dicho cuándo vuelve a abrir.')
      + ' El plan del día saldrá cuando abra.';
  }
  if (t.cierra && fecha > t.cierra) return `Según ${t.fuente}, la temporada acabó el ${fechaLarga(t.cierra)}.`;
  return null;
}
let NOMBRE_SECTOR, estacionPlan;
/** Elige la estación del plan. La llaman la página (plan.js) y el cálculo
 *  aparte (ruta_calculo.js), cada uno en su hilo. */
export function usaEstacion(id) {
  estacionPlan = id;
  NOMBRE_SECTOR = ESTACION_PLAN[id].nombres;
  ORDEN = Object.keys(NOMBRE_SECTOR);
  ENTRADAS = ESTACION_PLAN[id].entradas;
}
usaEstacion('baqueira-beret');

/* Cada nivel esquía unas pistas, baja a un ritmo y se mueve de una manera:
 *   · el debutante no sale del sector donde aparca,
 *   · el intermedio cambia de sector cuando compensa,
 *   · el experto va a todas partes: le compensa pisar los cuatro sectores.
 * `velocidad`: media de bajada con paradas, en m/s, en pistas de su nivel
 * (8, 15 y 22 km/h); `explora`: premio por cada sector nuevo del día;
 * `vuelve`: lo que cuesta volver a un sector ya visitado (evita el zigzag). */
export const NIVELES_ESQUI = [
  { id: 'debutante', etq: 'Principiante', dif: ['novice', 'easy'],
    velocidad: 2.2, explora: 0, vuelve: 0, sinSalir: true },
  { id: 'intermedio', etq: 'Intermedio', dif: ['novice', 'easy', 'intermediate'],
    velocidad: 4.2, explora: 10, vuelve: 15, sinSalir: false },
  { id: 'experto', etq: 'Avanzado', dif: ['easy', 'intermediate', 'advanced', 'expert'],
    velocidad: 6, explora: 25, vuelve: 10, sinSalir: false },
];
// Una pista más difícil se baja más despacio, también para quien sabe.
const RITMO_DIF = { novice: 1, easy: 1, intermediate: 0.85, advanced: 0.75, expert: 0.65, freeride: 0.6 };

/* Dificultad: la de OpenStreetMap, que en Europa sigue la escala europea
 * (novice verde, easy azul, intermediate roja, advanced negra, expert negra
 * muy difícil, freeride itinerario). Comprobado en Baqueira: «Pla de Baqueira
 * Azul» y Cara Nord (azul) son `easy`; Luis Arias y Tubo Nere (negras),
 * `advanced`. Hasta el 2026-10-28 el plan pintaba `easy` de verde.
 *
 * Lo que apetece a cada nivel. Poder bajar por una pista no es querer bajar
 * por ella: el avanzado puede usar una azul para cruzar, pero no hace el día
 * en azules. Multiplica la nota de la nieve y el tiempo; la nieve sigue
 * mandando (una negra dura no gana a una roja con nieve fría). Convención COTA. */
const GUSTO = {
  debutante: { novice: 1, easy: 0.9 },
  intermedio: { novice: 0.4, easy: 1, intermediate: 1.1 },
  experto: { easy: 0.3, intermediate: 0.8, advanced: 1.15, expert: 1.25, freeride: 1.35 },
};
/* Trazado: una bajada de 400 m de desnivel vale más que una de 80, y al
 * avanzado le gusta la pendiente. Las pistas casi llanas (menos de 9° de
 * media o menos de 60 m de desnivel: «Ta Beret», enlaces, la meseta de Beret)
 * son caminos para moverse, no para hacer vueltas. Convención COTA. */
const CAMINO_PEND = 9, CAMINO_DESNIVEL = 60;
function trazado(p, nivel) {
  if (nivel === 'debutante') return 1;
  const desnivel = p.z_alta - p.z_baja;
  if ((p.pendiente ?? 15) < CAMINO_PEND || desnivel < CAMINO_DESNIVEL) return 0.5;
  const empinada = nivel === 'experto' ? 0.15 * Math.min(1, Math.max(0, ((p.pendiente ?? 15) - 16) / 10)) : 0;
  return 0.75 + 0.25 * Math.min(1, desnivel / 400) + empinada;
}

/* Itinerarios (Plan C, sólo avanzado): no se pisan, así que sólo entran con
 * nieve nueva suelta de verdad (10 cm o más, polvo o polvo acumulado) y buen
 * tiempo a esa hora. Con nieve dura, venteada o transformada, o con niebla o
 * viento, no. Convención COTA; abrirlos o no es cosa de la estación. */
const ITINERARIO_CM = 10;
const ITINERARIO_ESTADOS = new Set(['polvo', 'acumulada']);

/* Repetir: nadie baja diez veces la misma pista. Como mucho tres veces la
 * misma pista o el mismo remonte en el día, salvo que las condiciones sean
 * excepcionales (polvo, y buen tiempo): entonces cinco. */
const REPITE = 3;
const REPITE_EXCEPCIONAL = 5;
const EXCEPCIONAL = 2.75;              // sólo polvo o polvo acumulado, con buen tiempo

// Horario: primera subida a las 9:00, última a las 16:30, remontes cerrados
// a las 17:00. Es el horario habitual de temporada, no el oficial del día.
// (Viven en afluencia.js, que es ligero: la portada necesita la velocidad de
// los remontes sin cargar el plan entero.)
export { ABRE, ULTIMA_SUBIDA, CIERRA, velocidadLinea };

const CARAS = ['norte', 'este', 'sur', 'oeste'];
const cara = ori => CARAS[Math.floor((((ori % 360) + 360 + 45) % 360) / 90)];
const RUMBO = ['norte', 'nordeste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const rumbo = d => RUMBO[Math.round(d / 45) % 8];

// Lo que transforma la nieve de cada pista sale del balance de energía en su
// superficie (balance.js, el mismo de la nieve por zona), hora a hora desde
// las 0 h: el sol de su ladera con las nubes previstas descontadas, el
// infrarrojo del cielo, el aire y el viento. Da la fusión (mm de agua) y si
// la superficie rehiela de noche. Desde el 2026-11-14; antes se sumaba la
// energía del sol directo y se cortaba en 0,4 y 1,8 kWh/m², que no veía la
// noche ni restaba bien las nubes.
// Umbrales, en mm de agua fundidos en el día (convención COTA, sin validar):
// la costra de la noche se ablanda con ~1 mm (unos 0,4 kWh/m² de sol en una
// cara al sur) y pasa a pesada hacia los 8 (unas dos horas y media de sol
// fuerte). La nieve nueva se apelmaza con 1 mm.
const ABLANDA_MM = 1;
const PESADA_MM = 8;
const APELMAZA_MM = 1;
const REHIELO_HORAS = 2;             // horas seguidas con la superficie ≤ −0,5 °C

// Viento que mueve la nieve recién caída. Con rachas de 50 km/h o viento
// medio de 30 la nieve suelta se transporta: se la lleva de las caras que dan
// al viento (barlovento) y la deja en las de detrás (sotavento). Por encima
// de 2.100 m y fuera del bosque, que es donde el viento pega. Convención COTA.
const TRANSPORTE_RACHA = 50;
const TRANSPORTE_MEDIO = 30;
const EXPUESTA_DESDE_M = 2100;

/* Lo que se busca es nieve sin transformar: polvo y nieve fría. La que el sol
 * ha transformado puede estar en su punto un rato, pero va detrás; la
 * derretida (pesada) y la rehelada (dura) es lo que se evita. */
const ESTADOS = {
  polvo: { etq: 'Polvo', nota: 3, clase: 'buena' },
  acumulada: { etq: 'Polvo acumulado por el viento', nota: 2.8, clase: 'buena' },
  fria: { etq: 'Fría, sin derretir', nota: 2.5, clase: 'buena' },
  punto: { etq: 'Transformada, en su punto', nota: 2.2, clase: 'buena' },
  irregular: { etq: 'Polvo irregular, con zonas barridas', nota: 1.8, clase: 'regular' },
  blanda: { etq: 'Blanda', nota: 1.6, clase: 'regular' },
  apelmazada: { etq: 'Nieve nueva apelmazada', nota: 1.5, clase: 'regular' },
  venteada: { etq: 'Venteada: barrida por el viento', nota: 1.1, clase: 'mala' },
  dura: { etq: 'Dura, rehelada', nota: 0.9, clase: 'mala' },
  pesada: { etq: 'Pesada, derretida', nota: 0.8, clase: 'mala' },
};
export { ESTADOS as ESTADOS_NIEVE };
// Cuánto vale la nieve de una pista según el tiempo que hace en ella: la nota
// del tiempo de 0 a 100 (prevision.js → PUNTUACION), como fracción. Hasta el
// 2026-11-15 eran tres escalones (1, 0,55 y 0,15 para sin condicionantes,
// condicionada y mal): 39 km/h de viento valían lo mismo que la calma y
// 41 km/h, la mitad. El suelo evita que una pista quede en cero y el plan no
// pueda ni cruzarla.
const SUELO_TIEMPO = 0.1;
const porTiempo = t => Math.max(SUELO_TIEMPO, t.puntos / 100);

/* ---------------------------------------------------------------- sol */

function horizonte(hz, az) {
  const n = hz.length, pos = (az / 360) * n;
  const i0 = Math.floor(pos) % n, i1 = (i0 + 1) % n, f = pos - Math.floor(pos);
  return hz[i0] * (1 - f) + hz[i1] * f;
}

/** Sol directo sobre un punto de la pista (W/m²), con sombra de relieve
 *  y las nubes previstas en la cota `c` (sin cota, cielo despejado). 0 si el
 *  sol está tapado o la ladera mira al otro lado. */
function solDirecto(m, fecha, c) {
  const s = posicionSolar(fecha, m.lat, m.lon);
  if (s.altitud <= 0 || s.altitud <= horizonte(m.hz, s.azimut)) return 0;
  const a = s.altitud * RAD, p = m.pend * RAD;
  const inc = Math.sin(a) * Math.cos(p) + Math.cos(a) * Math.sin(p) * Math.cos((s.azimut - m.ori) * RAD);
  if (inc <= 0) return 0;
  // Meinel con la transparencia medida en cinco estaciones de la XEMA y la
  // masa de aire reducida por la altitud, como construccion/solar.py.
  const masa = Math.exp(-(m.z ?? 2000) / 8435) / Math.max(0.05, Math.sin(a));
  const claro = 1361 * Math.pow(0.75, Math.pow(masa, 0.678));
  // Nubes: transmitancia medida contra los piranómetros de la XEMA (§5.10).
  // La fórmula anterior, 1 − N^1,3, quitaba de más: −85 W/m² de media.
  return claro * inc * transmitanciaNubes(c);
}

/** Primera y última hora con sol en la parte alta de la pista, cada 10 min,
 *  con cielo despejado: es una propiedad del terreno y de la fecha. */
function horasDeSol(p, fecha) {
  const m = p.muestras[0];
  const seis = instanteDe(`${fecha}T06:00`).getTime();
  let entra = null, sale = null;
  for (let min = 6 * 60; min <= 20 * 60; min += 10) {
    const t = new Date(seis + (min - 360) * 60000);
    if (solDirecto(m, t, null) > 50) { if (entra == null) entra = min; sale = min; }
  }
  return { entra, sale };
}

/** Cielo que ve la pista (0–1), del horizonte de sus muestras: controla la
 *  luz difusa, como `factor_vista_cielo` de solar.py. */
const CIELO = new WeakMap();
function cieloVisible(p) {
  let v = CIELO.get(p);
  if (v == null) {
    v = p.muestras.reduce((a, m) => a + m.hz.reduce((b, h) => b + Math.cos(h * RAD) ** 2, 0) / m.hz.length, 0)
      / p.muestras.length;
    CIELO.set(p, v);
  }
  return v;
}

/** Luz difusa sobre la pista (W/m²) con las nubes de la cota `c`. */
function solDifuso(p, altSol, c) {
  if (altSol <= 0) return 0;
  return 0.13 * 1361 * Math.sin(altSol * RAD) * cieloVisible(p) * transmitanciaNubes(c);
}

const hhmm = min => {
  if (min == null) return '—';
  const m = Math.round(min);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

/* ---------------------------------------------------- tiempo en la pista */

function temperaturaA(sec, z) {
  const pts = ['baja', 'media', 'alta'].map(n => sec.cotas[n])
    .filter(c => c.temperatura != null).sort((a, b) => a.m - b.m);
  if (!pts.length) return null;
  if (pts.length === 1) return pts[0].temperatura;
  let [a, b] = [pts[0], pts[1]];
  for (let k = 1; k < pts.length; k++) { a = pts[k - 1]; b = pts[k]; if (z <= b.m) break; }
  return a.temperatura + (b.temperatura - a.temperatura) * (z - a.m) / (b.m - a.m);
}

const cercana = (sec, z) => ['baja', 'media', 'alta'].map(n => sec.cotas[n])
  .reduce((m, c) => (Math.abs(c.m - z) < Math.abs(m.m - z) ? c : m));

/** El tiempo que afecta a una pista: lo peor entre su salida (viento) y su
 *  parte media (niebla, precipitación). Lo peor por la nota del tiempo
 *  (prevision.js → puntuaTiempo); a igual nota, por el nivel. */
function tiempoEnPista(sec, p) {
  const a = valoraCota(cercana(sec, p.z_alta));
  const m = valoraCota(cercana(sec, (p.z_alta + p.z_baja) / 2));
  return a.puntos < m.puntos || (a.puntos === m.puntos && a.nivel >= m.nivel) ? a : m;
}

/* -------------------------------------------------------- régimen del día */

/** Qué tipo de día de nieve es, y qué ha hecho el viento con ella.
 *
 *  La nieve que cuenta es la caída desde la víspera a las 18 h hasta las 9 h
 *  del día. Para HOY sólo se ve desde medianoche: la previsión empieza ahí. */
function regimen(doc, fecha, normaliza) {
  let nueva = 0, tmax = -Infinity;
  const viento = {};                  // por sector: racha máxima y dirección
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    const antes = (p.fecha === fecha && p.hora < DIA_ESQUI.desde) || (p.fecha < fecha && p.hora >= 18);
    const durante = p.fecha === fecha && p.hora >= DIA_ESQUI.desde && p.hora <= DIA_ESQUI.hasta;
    if (!antes && !durante) continue;
    const est = normaliza(doc, i);
    const secs = Object.values(est.sectores);
    if (antes) nueva += Math.max(...secs.map(s => s.cotas.alta.nieve ?? 0));
    if (durante) {
      const t = secs.map(s => s.cotas.media.temperatura).filter(v => v != null);
      if (t.length) tmax = Math.max(tmax, ...t);
    }
    // Viento en cota alta desde que empieza a contar la nevada. Dirección:
    // media vectorial de las horas de viento fuerte, que son las que mueven
    // la nieve; la de una brisa de 5 km/h no importa.
    for (const s of secs) {
      const c = s.cotas.alta;
      const v = viento[s.id] ||= { racha: 0, medio: 0, u: 0, w: 0 };
      v.racha = Math.max(v.racha, c.rachas ?? 0);
      v.medio = Math.max(v.medio, c.viento ?? 0);
      if ((c.rachas ?? 0) >= 40 && c.direccion != null) {
        v.u += Math.sin(c.direccion * RAD) * c.rachas;
        v.w += Math.cos(c.direccion * RAD) * c.rachas;
      }
    }
  }
  for (const v of Object.values(viento)) {
    v.transporte = v.racha >= TRANSPORTE_RACHA || v.medio >= TRANSPORTE_MEDIO;
    v.de = Math.hypot(v.u, v.w) > 0 ? (Math.atan2(v.u, v.w) / RAD + 360) % 360 : null;
  }
  const id = nueva >= 3 ? 'nueva' : tmax > 1 ? 'primavera' : 'fria';
  return { id, cm: Math.round(nueva), tmax, viento };
}

/** Diferencia angular 0–180° entre la ladera y el rumbo del que viene el
 *  viento. Pequeña: la pista da la cara al viento (barlovento). Grande: está
 *  detrás (sotavento). */
const frente = (ori, de) => Math.abs(((ori - de + 540) % 360) - 180);

/** Estado de la nieve de una pista a una hora. `b`: su balance del día hasta
 *  esa hora (balance.js): `fusion`, mm de agua fundidos desde las 0 h, y
 *  `rehelo`, si la superficie rehieló de noche antes de empezar a fundir. */
function estadoNieve(reg, p, b) {
  const v = reg.viento[p.sector];
  const expuesta = p.z_alta >= EXPUESTA_DESDE_M && (p.bosque ?? 0) < 0.3;
  if (reg.id === 'nueva') {
    if (v?.transporte && expuesta && v.de != null) {
      const f = frente(p.orientacion, v.de);
      if (f < 60) return 'venteada';
      if (f > 120) return b.fusion >= APELMAZA_MM ? 'apelmazada' : 'acumulada';
      return 'irregular';
    }
    return b.fusion >= APELMAZA_MM ? 'apelmazada' : 'polvo';
  }
  if (reg.id === 'fria') {
    // Sin nieve nueva, un vendaval deja las caras expuestas duras y pulidas.
    if (v && v.racha >= 60 && expuesta && v.de != null && frente(p.orientacion, v.de) < 60) return 'venteada';
    // Con el aire frío, la ladera que no funde guarda la nieve fría; la que
    // el sol sí hace fundir (una cara al sur en marzo) se transforma igual.
    if (b.fusion < ABLANDA_MM) return 'fria';
  }
  // Ciclo de la nieve primavera. Sin rehielo de noche (cubierto o templado)
  // la nieve amanece húmeda: blanda, y pesada en cuanto funde un rato.
  if (!b.rehelo) return b.fusion >= PESADA_MM ? 'pesada' : 'blanda';
  if (b.fusion < ABLANDA_MM) return 'dura';
  if (b.fusion < PESADA_MM) return 'punto';
  return 'pesada';
}

/* ------------------------------------------------------------- el grafo */

/* Tiempo de subida: longitud del cable entre velocidad de línea del tipo
 * de remonte, más medio minuto de embarque y desembarque. Velocidades
 * habituales: desembragable (TSD) y telecabina 5 m/s, telesilla fijo (TS)
 * 2,3 m/s, telesquí 3 m/s, cinta 0,6 m/s. Sin cola: la cola va aparte
 * (afluencia.js). */
export function minSubida(r) {
  const largo = Math.hypot(metros(r.base, r.cima), r.z_cima - r.z_base);
  return 0.5 + largo / velocidadLinea(r) / 60;
}
// Bajada por un tramo a la velocidad del nivel y según su dificultad.
const minTramo = (t, velocidad) => (t.largo_m || 0) / (velocidad * (RITMO_DIF[t.dif] ?? 0.9)) / 60 + 0.2;
const minBajada = t => minTramo(t, 4.2);       // para los desplazamientos

const metros = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * RAD));

function grafoDe(sol) {
  // A pie: bases y llegadas a menos de 200 m y 40 m de desnivel son el mismo
  // núcleo (Baqueira 1800, Pla de Beret): se pasa de una a otra andando.
  const andando = new Map();
  const R = sol.remontes;
  for (const a of R) for (const b of R) {
    if (a.id === b.id) continue;
    if (metros(a.base, b.base) <= 200 && Math.abs(a.z_base - b.z_base) <= 40) (andando.get(`b${a.id}`) || andando.set(`b${a.id}`, []).get(`b${a.id}`)).push(`b${b.id}`);
    if (metros(a.base, b.cima) <= 200 && Math.abs(a.z_base - b.z_cima) <= 40) (andando.get(`b${a.id}`) || andando.set(`b${a.id}`, []).get(`b${a.id}`)).push(`c${b.id}`);
    // y de la llegada de uno a la base de otro: la TC Baqueira I sube del
    // aparcamiento a la cota 1500, donde salen la TC II y el TSD Bosque.
    if (metros(a.cima, b.base) <= 200 && Math.abs(a.z_cima - b.z_base) <= 40) (andando.get(`c${a.id}`) || andando.set(`c${a.id}`, []).get(`c${a.id}`)).push(`b${b.id}`);
  }
  const salen = new Map();
  for (const t of sol.tramos) for (const r of t.sale) {
    if (!salen.has(r)) salen.set(r, []);
    salen.get(r).push(t.id);
  }
  const pistaDe = new Map();
  for (const p of sol.pistas) for (const id of p.tramos) pistaDe.set(id, p);
  return { salen, pistaDe, andando, tramo: sol.tramos, remonte: sol.remontes };
}

/** Camino más corto (en minutos) entre nodos del grafo. Nodos: `b<r>` base
 *  y `c<r>` llegada de un remonte, `t<id>` un tramo de pista. Sólo se baja
 *  por tramos que el nivel permite; los tramos sin dificultad en OSM son
 *  enlaces y se permiten a todos, porque sin ellos no se llega a ningún lado. */
function caminos(g, origen, permitido) {
  const dist = new Map([[origen, 0]]), prev = new Map();
  const cola = [[0, origen]];
  while (cola.length) {
    cola.sort((a, b) => a[0] - b[0]);
    const [d, n] = cola.shift();
    if (d > (dist.get(n) ?? Infinity)) continue;
    const vecinos = [];
    const id = Number(n.slice(1));
    if (n[0] === 'b') {
      if (!g.cerrado?.has(id)) vecinos.push([`c${id}`, minSubida(g.remonte[id])]);
      for (const o of g.andando.get(n) || []) vecinos.push([o, 3]);
    } else if (n[0] === 'c') {
      for (const t of g.salen.get(id) || []) if (permitido(g.tramo[t])) vecinos.push([`t${t}`, 0]);
      for (const o of g.andando.get(n) || []) vecinos.push([o, 3]);
      // En telecabina también se baja: es como baja el debutante de 1800 a 1500.
      if (g.remonte[id].tipo === 'gondola' && !g.cerrado?.has(id)) vecinos.push([`b${id}`, minSubida(g.remonte[id])]);
    } else {
      const t = g.tramo[id], m = minBajada(t);
      for (const o of t.sigue) if (permitido(g.tramo[o])) vecinos.push([`t${o}`, m]);
      for (const r of t.llega) vecinos.push([`b${r}`, m]);
    }
    for (const [v, c] of vecinos) {
      if (d + c < (dist.get(v) ?? Infinity)) {
        dist.set(v, d + c); prev.set(v, n); cola.push([d + c, v]);
      }
    }
  }
  return { dist, prev };
}

function reconstruye(prev, destino) {
  const nodos = [];
  for (let n = destino; n != null; n = prev.get(n)) nodos.unshift(n);
  return nodos;
}

/** Del camino de nodos a instrucciones: «sube en X», «baja por A → B». */
function pasosDe(g, nodos) {
  const pasos = [];
  nodos.forEach((n, k) => {
    const id = Number(n.slice(1));
    const ant = nodos[k - 1];
    if (n[0] === 'c') {
      // a una llegada se llega subiendo en el remonte, o andando para bajar en él
      if (ant === `b${id}`) pasos.push({ tipo: 'sube', r: g.remonte[id] });
      else if (ant) pasos.push({ tipo: 'anda', r: g.remonte[id] });
    } else if (n[0] === 'b') {
      if (ant === `c${id}`) pasos.push({ tipo: 'bajaEn', r: g.remonte[id] });
      else if (ant && ant[0] !== 't') pasos.push({ tipo: 'anda', r: g.remonte[id] });
    } else if (n[0] === 't') {
      const t = g.tramo[id];
      const nombre = t.nombre || 'enlace';
      const ult = pasos.at(-1);
      if (ult?.tipo === 'baja') {
        if (ult.pistas.at(-1)?.nombre !== nombre) ult.pistas.push({ nombre, dif: t.dif });
        ult.tramos.push(t.id);
      } else pasos.push({ tipo: 'baja', pistas: [{ nombre, dif: t.dif }], tramos: [t.id] });
    }
  });
  return pasos.filter(p => p.tipo !== 'anda');
}

/* ------------------------------------------------------------ el cálculo */

/** Bajadas desde la llegada de un remonte: caminos por tramos que el nivel
 *  permite hasta la base de algún remonte. Siempre cuesta abajo (un tramo no
 *  empieza más de 20 m por encima de donde acabó el anterior) y de cuatro
 *  tramos como mucho: así se baja de verdad, no se dan vueltas por la meseta
 *  de Beret enlazando siete pistas. Por cada base de llegada, las tres más
 *  cortas con distinto recorrido y las tres que más gustan a ese nivel
 *  (`interes` de cada tramo): si no, la negra que acaba en la misma base que
 *  dos azules más cortas no llegaba nunca al cálculo. */
function bajadas(g, r, permitido, velocidad, interes) {
  const todas = [];
  const visita = (t, camino) => {
    const tr = g.tramo[t];
    const c = [...camino, t];
    for (const b of tr.llega) todas.push({ tramos: c, fin: b });
    if (c.length >= 4) return;
    for (const o of tr.sigue) {
      const sig = g.tramo[o];
      if (!c.includes(o) && permitido(sig) && sig.z_alta <= tr.z_alta + 5 && sig.z_baja < tr.z_baja + 20) visita(o, c);
    }
  };
  for (const t of g.salen.get(r) || []) if (permitido(g.tramo[t])) visita(t, []);
  const vistas = new Set(), porFin = new Map();
  for (const b of todas) {
    const nombres = b.tramos.map(t => g.tramo[t].nombre).filter(Boolean);
    const clave = `${b.fin}|${nombres.join('>')}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    b.min = b.tramos.reduce((a, t) => a + minTramo(g.tramo[t], velocidad), 0);
    b.gusto = b.tramos.reduce((a, t) => a + interes(g.tramo[t]) * minTramo(g.tramo[t], velocidad), 0) / (b.min || 1);
    b.nombres = nombres;
    if (!porFin.has(b.fin)) porFin.set(b.fin, []);
    porFin.get(b.fin).push(b);
  }
  return [...porFin.values()].flatMap(l => {
    // Los itinerarios van aparte: sólo valen las horas en que están bien, y
    // si ocuparan los huecos de las mejores, a las demás horas no quedaría
    // ninguna buena bajada de pista.
    const itin = d => d.tramos.some(t => g.tramo[t].dif === 'freeride');
    const porGusto = x => [...x].sort((a, c) => c.gusto - a.gusto || a.min - c.min).slice(0, 3);
    const pista = l.filter(d => !itin(d));
    const cortas = [...pista].sort((a, c) => a.min - c.min).slice(0, 3);
    return [...new Set([...cortas, ...porGusto(pista), ...porGusto(l.filter(itin))])];
  });
}

const gemelos = (a, b) => a.id === b.id || (metros(a.base, b.base) <= 250 && metros(a.cima, b.cima) <= 250);

/**
 * La nieve y el tiempo de cada pista a cada hora del día de esquí. Es la
 * única fuente: la usa el plan (calculaRuta) y la puntuación de condiciones
 * por sector y cota de la portada (condiciones.js).
 *
 * Desde las 0 h se lleva el balance de la superficie de cada pista (fusión
 * del día, horas seguidas helada y si rehieló); de 9 a 17 h se guarda su
 * estado, el sol que le da, el tiempo que hace en ella y su nota.
 *
 * @returns {{ reg, porHora: Map<hora, {i, hora, pista: Map}> }}
 */
export function condicionesPistas(doc, normaliza, fecha, pistas, indices = null) {
  if (!indices) {
    indices = [];
    for (let i = 0; i < doc.horas.length; i++) {
      const p = partes(doc.horas[i]);
      if (p.fecha === fecha && p.hora <= DIA_ESQUI.hasta) indices.push(i);
    }
  }
  const reg = regimen(doc, fecha, normaliza);
  // Nota de cada pista a cada hora. Desde las 0 h se lleva el balance de su
  // superficie: fusión del día, horas seguidas helada y si rehieló.
  const albedo = reg.id === 'nueva' ? ALBEDO_NUEVA : ALBEDO_DESCONOCIDA;
  const bal = new Map(pistas.map(p => [p, { fusion: 0, frio: 0, rehelo: false, temps: [] }]));
  const porHora = new Map();          // hora -> { i, hora, pista: Map(p -> {...}) }
  for (const i of indices) {
    const hora = partes(doc.horas[i]).hora;
    const est = normaliza(doc, i);
    const t = new Date(instanteDe(doc.horas[i], doc.zona_horaria).getTime() + 30 * 60000);
    const pista = new Map();
    const altSol = pistas.length ? posicionSolar(t, pistas[0].muestras[0].lat, pistas[0].muestras[0].lon).altitud : 0;
    for (const p of pistas) {
      const sec = est.sectores[p.sector];
      if (!sec) continue;
      const zMedia = (p.z_alta + p.z_baja) / 2;
      const c = cercana(sec, zMedia);
      const w = p.muestras.reduce((a, m) => a + solDirecto(m, t, c), 0) / p.muestras.length;
      const temp = temperaturaA(sec, zMedia);
      const b = bal.get(p);
      if (temp != null) {
        const rocio = c.rocio != null && c.temperatura != null ? temp - (c.temperatura - c.rocio) : null;
        const tManto = b.temps.length ? b.temps.reduce((x, y) => x + y, 0) / b.temps.length : temp;
        const s = superficie(temp, rocio, (c.viento ?? 0) / 3.6, w + solDifuso(p, altSol, c), albedo,
          nubosidadEfectiva(c), zMedia, tManto);
        b.temps.push(temp);
        b.fusion += s.fusion;
        b.frio = s.tSup <= REHIELO_C ? b.frio + 1 : 0;
        // Rehielo: la superficie pasa al menos dos horas helada antes de que
        // empiece a fundir ese día.
        if (b.frio >= REHIELO_HORAS && b.fusion < ABLANDA_MM) b.rehelo = true;
      }
      if (hora < DIA_ESQUI.desde || hora >= DIA_ESQUI.hasta) continue;
      const e = estadoNieve(reg, p, b);
      const tiempo = tiempoEnPista(sec, p);
      let nota = ESTADOS[e].nota * porTiempo(tiempo);
      if (reg.id === 'fria' && w > 150) nota += 0.2;            // al sol se está mejor
      // Con niebla o nevando, el bosque da relieve a la luz: se ve dónde se pisa.
      if (tiempo.nivel > 0 && (p.bosque ?? 0) >= 0.3) nota += 0.4;
      // Un itinerario sólo vale con nieve nueva suelta y buen tiempo.
      const apto = p.dificultad !== 'freeride' ||
        (reg.cm >= ITINERARIO_CM && ITINERARIO_ESTADOS.has(e) && tiempo.nivel === 0);
      pista.set(p, { nota, estado: e, sol: w, tiempo, temp, apto });
    }
    if (hora >= DIA_ESQUI.desde && hora < DIA_ESQUI.hasta) porHora.set(hora, { i, hora, pista });
  }
  return { reg, porHora };
}

/**
 * Plan del día, subida a subida.
 *
 * Búsqueda en haz: se exploran a la vez muchas secuencias de «subir en este
 * remonte y bajar por aquí», y en cada ventana de 15 minutos se quedan las
 * mejores. Cada bajada suma la nota de sus pistas a esa hora por los minutos
 * que se pasan en ellas; subir y hacer cola no suman. Así gana el plan que
 * más tiempo pasa en buena nieve, no el que más remontes coge.
 *
 * @returns {{ regimen, items, titular, nivel }} o null si no hay día.
 */
export function calculaRuta(doc, pano, sol, normaliza,
  { fecha, iAhora, nivel, inicio, afluencia, objetivo = 'A', desdeMin = null, durMin = null, sinNegras = false, sinComida = false, zonas = [],
    cierres = null, soloPisadas = false }) {
  // Restricciones obligatorias: nivel (y negras fuera si se pide), horario,
  // duración, tipo de remonte, volver al coche. Criterio que se optimiza:
  // A, el tiempo y la nieve en cada pista; B, kilómetros y variedad; C (sólo
  // avanzado), como A y además los itinerarios a las horas en que están bien.
  const base = NIVELES_ESQUI.find(n => n.id === nivel) || NIVELES_ESQUI[1];
  const conItinerarios = objetivo === 'C' && base.id === 'experto' && !sinNegras;
  const nv = sinNegras ? { ...base, dif: base.dif.filter(d => d !== 'advanced' && d !== 'expert') }
    : conItinerarios ? { ...base, dif: [...base.dif, 'freeride'] } : base;
  const porKm = objetivo === 'B';
  const prefiere = new Set(zonas || []);
  const gusto = GUSTO[nv.id] || {};
  // Lo que apetece cada tramo a este nivel; los enlaces sin dificultad, poco.
  const interes = t => (t.dif && t.dif !== 'desconocida' ? (gusto[t.dif] ?? 0.3) : 0.5) *
    (g.pistaDe.get(t.id) ? trazado(g.pistaDe.get(t.id), nv.id) : 1);
  const g = grafoDe(sol);
  // Lo que el parte da por cerrado ese día (parte.js → paraRuta): ni se sube
  // en esos remontes ni se baja por esos tramos.
  g.cerrado = new Set(cierres?.remontes || []);
  const tramoCerrado = new Set(cierres?.tramos || []);
  // «Sólo pistas pisadas»: fuera las abiertas que el parte da sin pisar o
  // pisadas en parte. Los caminos y enlaces sin dificultad se quedan.
  const sinPisar = new Set(soloPisadas ? cierres?.sinPisar || [] : []);
  const conector = t => !t.dif || t.dif === 'desconocida';
  const permitido = t => !tramoCerrado.has(t.id) && (conector(t) || (nv.dif.includes(t.dif) && !sinPisar.has(t.id)));
  const pistas = sol.pistas.filter(p => nv.dif.includes(p.dificultad));
  const entrada = ENTRADAS.find(e => e.id === inicio) || ENTRADAS[0];
  const parking = sol.remontes.find(r => r.nombre === entrada.remonte) ||
    sol.remontes.filter(r => r.sector === entrada.sector).sort((a, b) => a.z_base - b.z_base)[0];

  const indices = [];
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    // Desde las 0 h: la noche decide si la nieve rehiela.
    if (p.fecha === fecha && p.hora <= DIA_ESQUI.hasta) indices.push(i);
  }
  if (!indices.length || !parking) return null;
  if (g.cerrado.has(parking.id)) return { regimen: null, items: [], nivel: nv, resumen: null,
    titular: `El primer remonte desde ${entrada.etq}, ${parking.nombre}, está cerrado según el parte. Elige otro punto de partida.` };
  if (nv.sinSalir && entrada.sinPrincipiante) return { regimen: null, items: [], nivel: nv, resumen: null, titular: entrada.sinPrincipiante };
  const { reg, porHora } = condicionesPistas(doc, normaliza, fecha, pistas, indices);
  if (!porHora.size) return null;
  // ¿Están bien los itinerarios algún rato del día? Y si no, por qué.
  let itinerarios = null;
  if (conItinerarios) {
    const its = [...porHora.values()].flatMap(h => [...h.pista].filter(([p]) => p.dificultad === 'freeride'));
    const horas = new Set([...porHora.values()].filter(h => [...h.pista].some(([p, x]) => p.dificultad === 'freeride' && x.apto)).map(h => h.hora));
    itinerarios = { aptos: horas.size > 0, horas: [...horas].sort((a, b) => a - b), usados: [],
      motivo: horas.size ? null
        : reg.cm < ITINERARIO_CM ? (reg.cm ? `poca nieve nueva (unos ${reg.cm} cm; hacen falta ${ITINERARIO_CM})` : 'sin nieve nueva')
        : its.every(([, x]) => !ITINERARIO_ESTADOS.has(x.estado)) ? 'el viento o el sol ya han estropeado la nieve nueva'
        : 'el tiempo no acompaña (niebla, viento o precipitación)' };
  }
  const ultimaHora = Math.max(...porHora.keys());
  const horaDe = min => porHora.get(Math.min(ultimaHora, Math.floor(min / 60))) || porHora.get(ultimaHora);

  // Empieza a las 9, o ahora si el día ya ha empezado.
  const ahora = partes(doc.horas[Math.min(iAhora, doc.horas.length - 1)]);
  let t0 = ABRE;
  if (ahora.fecha === fecha) t0 = Math.max(ABRE, ahora.hora * 60);
  if (desdeMin != null) t0 = Math.max(t0, desdeMin);
  // La duración acorta el día por el final; nunca pasa del cierre.
  const CIERRA_P = durMin ? Math.min(CIERRA, t0 + durMin) : CIERRA;
  const ULTIMA_P = Math.min(ULTIMA_SUBIDA, CIERRA_P - 20);
  if (t0 > ULTIMA_P - 30) return { regimen: reg, items: [], nivel: nv, resumen: null,
    titular: 'Con esa hora de inicio y esa duración no da tiempo a esquiar antes del cierre (17:00).' };

  // Remontes que se pueden usar y sus bajadas para este nivel.
  const suSector = entrada.quedate || entrada.sector;      // el del principiante
  const usable = r => !g.cerrado.has(r.id) && !(nv.sinSalir && r.sector !== suSector && !(entrada.quedate && r.id === parking.id)) &&
    r.tipo !== 'rope_tow' && (r.tipo !== 'magic_carpet' || nv.id === 'debutante');
  const desde = new Map();
  for (const r of sol.remontes) {
    if (!usable(r)) continue;
    let b = bajadas(g, r.id, permitido, nv.velocidad, interes);
    if (nv.sinSalir) b = b.filter(x => g.remonte[x.fin].sector === suSector);
    if (b.length) desde.set(r.id, b);
  }

  // Volver al coche desde la base de un remonte (subiendo lo que haga falta).
  const memo = new Map();
  const ruta = o => {
    // Para moverse y volver al coche, nunca por un itinerario.
    if (!memo.has(o)) memo.set(o, caminos(g, o, t => t.dif !== 'freeride' && permitido(t)));
    return memo.get(o);
  };
  const vuelta = base => (base === parking.id ? 0 : ruta(`b${base}`).dist.get(`b${parking.id}`) ?? null);

  const puntos = (d, h) => {
    d.memo ||= new Map();
    if (d.memo.has(h.hora)) return d.memo.get(h.hora);
    let pts = 0, nombradas = 0, excepcional = true, itinerario = false;
    for (const t of d.tramos) {
      const tr = g.tramo[t], m = minTramo(tr, nv.velocidad);
      const p = g.pistaDe.get(t), x = p && h.pista.get(p);
      // Itinerario sin condiciones a esta hora: esta bajada no se hace.
      if (tr.dif === 'freeride' && !x?.apto) { d.memo.set(h.hora, null); return null; }
      if (tr.dif === 'freeride') itinerario = true;
      const pref = (p && prefiere.has(p.sector) ? 1.3 : 1) * interes(tr);
      if (porKm) {
        // B: cuenta la distancia bajada; sólo se castiga el tiempo malo.
        pts += ((tr.largo_m || 0) / 100) * (x ? (x.tiempo.nivel === 2 ? 0.3 : 1) : 0.8) * pref;
        if (x) nombradas++;
        excepcional = false;
      } else if (x) {
        pts += x.nota * m * pref; nombradas++;
        if (x.nota < EXCEPCIONAL || x.tiempo.nivel > 0) excepcional = false;
      } else pts += 0.8 * m * (conector(tr) ? 1 : pref);   // enlace: ni bueno ni malo
    }
    const x = { pts, excepcional: nombradas > 0 && excepcional, itinerario };
    d.memo.set(h.hora, x);
    return x;
  };
  const bit = r => 1 << Math.max(0, ORDEN.indexOf(r.sector));

  // Búsqueda en haz
  const ANCHO = 40, VENTANA = 15;
  const ventanas = new Map();
  let actual = -1;
  const pon = s => {
    // nunca en la ventana que se está procesando: se perdería
    const w = Math.max(Math.floor(s.t / VENTANA), actual + 1);
    if (!ventanas.has(w)) ventanas.set(w, []);
    ventanas.get(w).push(s);
  };
  // Los pasos se guardan como lista enlazada (cada estado apunta a su
  // padre): copiar el recorrido entero en cada hijo hacía la búsqueda lenta.
  // Con menos de cuatro horas no se para a comer.
  pon({ t: t0, en: parking.id, sector: parking.sector, pts: 0, usoR: {}, usoP: {}, sect: bit(parking),
        comido: sinComida || t0 >= 12 * 60 + 30 || CIERRA_P - t0 < 240, pasos: null });
  const finales = [];
  for (let w = Math.floor(t0 / VENTANA); w <= Math.floor((CIERRA_P + 120) / VENTANA); w++) {
    const lista = ventanas.get(w);
    if (!lista) continue;
    actual = w;
    // la mejor por (sitio, sectores, comida): variedad sin duplicados
    const mejor = new Map();
    for (const s of lista) {
      const k = `${s.en}|${s.sect}|${s.comido}`;
      if (!mejor.has(k) || mejor.get(k).pts < s.pts) mejor.set(k, s);
    }
    const haz = [...mejor.values()].sort((a, b) => b.pts - a.pts).slice(0, ANCHO);
    for (const s of haz) {
      // Comer: a partir de la 13:15, una hora, donde se esté. Sólo si después
      // queda alguna subida: una pausa al final alargaba el plan una hora
      // más allá de la hora de acabar elegida (de 10 a 14 salía hasta las 14:36).
      if (!s.comido && s.t >= 13 * 60 + 15 && s.t <= 14 * 60 + 30 && s.t + 60 <= ULTIMA_P) {
        pon({ ...s, t: s.t + 60, comido: true, pasos: { p: { tipo: 'comida', t: s.t }, ant: s.pasos } });
        continue;
      }
      let hijos = 0;
      const opciones = [{ r: g.remonte[s.en], anda: 0 },
        ...(g.andando.get(`b${s.en}`) || []).filter(n => n[0] === 'b')
          .map(n => ({ r: g.remonte[Number(n.slice(1))], anda: 3 }))];
      for (const { r, anda } of opciones) {
        let bs = desde.get(r.id);
        // Remonte de transporte: sin pistas desde su llegada, pero a pie se
        // llega a otras bases. Se sube y se anda: no suma, pero mueve.
        if (!bs && usable(r)) {
          bs = (g.andando.get(`c${r.id}`) || []).filter(n => n[0] === 'b')
            .map(n => ({ tramos: [], fin: Number(n.slice(1)), min: 3, nombres: [], anda: true }));
        }
        if (!bs?.length) continue;
        const sale = s.t + anda;
        if (sale > ULTIMA_P) continue;
        const cola = espera(r, sale, fecha, afluencia);
        const sube = minSubida(r);
        const arriba = sale + cola.min + sube;
        const h = horaDe(arriba);
        for (const d of bs) {
          const llega = arriba + d.min;
          const v = vuelta(d.fin);
          if (v == null && d.fin !== parking.id) continue;
          if (llega + (v || 0) > CIERRA_P + 20) continue;
          const pu = puntos(d, h);
          if (!pu) continue;
          const { pts, excepcional } = pu;
          const lim = excepcional ? REPITE_EXCEPCIONAL : REPITE;
          if ((s.usoR[r.id] || 0) >= lim) continue;
          if (d.nombres.some(n => (s.usoP[n] || 0) >= lim)) continue;
          const usoP = { ...s.usoP };
          for (const n of new Set(d.nombres)) usoP[n] = (usoP[n] || 0) + 1;
          const sect = s.sect | bit(g.remonte[d.fin]) | bit(r);
          const sectorAhora = g.remonte[d.fin].sector;
          const premio = (sect !== s.sect ? nv.explora * (porKm ? 1.5 : 1) : 0) -
            (sectorAhora !== s.sector && s.sector && (s.sect & bit(g.remonte[d.fin])) ? nv.vuelve : 0);
          let pasos = s.pasos;
          if (anda) pasos = { p: { tipo: 'anda', t: s.t, r, min: anda }, ant: pasos };
          pasos = { p: { tipo: 'sube', t: sale, r, cola, min: sube }, ant: pasos };
          pasos = { p: { tipo: 'baja', t: arriba, r, d, min: d.min, h: h.hora }, ant: pasos };
          pon({ t: llega, en: d.fin, sector: sectorAhora, pts: s.pts + pts + premio, usoR: { ...s.usoR, [r.id]: (s.usoR[r.id] || 0) + 1 },
                usoP, sect, comido: s.comido, pasos });
          hijos++;
        }
      }
      if (!hijos) finales.push(s);
    }
  }
  // Fin del día: se paga el camino de vuelta al coche.
  const cierre = s => s.pts - 1.5 * (vuelta(s.en) ?? 60);
  const elegido = finales.sort((a, b) => cierre(b) - cierre(a))[0];
  if (!elegido) return { regimen: reg, items: [], titular: 'No hay pistas de este nivel con datos.', nivel: nv };
  const recorrido = [];
  for (let n = elegido.pasos; n; n = n.ant) recorrido.unshift(n.p);
  elegido.pasos = recorrido;

  // Del recorrido a la página: tramos por remonte, comida y vuelta.
  const items = [{ tipo: 'inicio', hora: hhmm(t0), entrada, parking }];
  let bloque = null;
  const bloques = [];
  for (const p of elegido.pasos) {
    if (p.tipo === 'comida') { items.push({ tipo: 'comida', desde: hhmm(p.t), hasta: hhmm(p.t + 60) }); bloque = null; continue; }
    if (p.tipo === 'anda') { bloque = null; items.push({ tipo: 'anda', t: p.t, r: p.r, min: p.min }); continue; }
    if (p.tipo === 'sube') {
      if (!bloque || !gemelos(bloque.remonte, p.r)) {
        bloque = { tipo: 'bloque', remonte: p.r, vueltas: [] };
        bloques.push(bloque);
        items.push(bloque);
      }
      bloque.vueltas.push({ sube: p });
      continue;
    }
    bloque.vueltas.at(-1).baja = p;
  }
  const v = vuelta(elegido.en);
  const vueltaPasos = elegido.en === parking.id ? { pasos: [] }
    : v == null ? { aprox: true, pasos: [] }
    : { min: v, pasos: pasosDe(g, reconstruye(ruta(`b${elegido.en}`).prev, `b${parking.id}`)) };
  items.push({ tipo: 'fin', hora: hhmm(elegido.t), entrada, parking, ...vueltaPasos });

  // Los bloques que no tienen ninguna pista con nombre de tu nivel son
  // traslados (subir en la telecabina de 1500, cruzar por un enlace).
  for (const b of bloques) {
    completaBloque(b, g, porHora, fecha, reg);
    if (!b.pistas.length) b.traslado = true;
  }

  // Etapas: lo que se hace seguido en un mismo sector. Diecisiete subidas
  // sueltas no se leen; «Beret, de 9:05 a 11:20, cinco subidas» sí.
  const etapas = [], final = [items[0]];
  let etapa = null;
  for (const x of items.slice(1, -1)) {
    if (x.tipo === 'comida') { final.push(x); etapa = null; continue; }
    const sector = x.tipo === 'bloque' && !x.traslado ? x.sector : null;
    if (!etapa || (sector && etapa.sector && sector !== etapa.sector)) {
      etapa = { tipo: 'etapa', sector, filas: [] };
      etapas.push(etapa);
      final.push(etapa);
    }
    if (sector && !etapa.sector) etapa.sector = sector;
    etapa.filas.push(x);
  }
  final.push(items.at(-1));
  let n = 0, anterior = null;
  etapas.forEach((e, k) => {
    completaEtapa(e, porHora, fecha);
    // Una sola subida en un sector, entre dos de otros, es un paso: el
    // TSD Jorge Jordana para cruzar de Beret a Bonaigua, por ejemplo.
    const entre = k > 0 && k < etapas.length - 1 && etapas[k - 1].sector !== e.sector && etapas[k + 1].sector !== e.sector;
    if (!e.pistas.length || (e.subidas === 1 && entre)) e.traslado = true;
  });
  for (const e of etapas) {
    if (e.traslado) continue;
    e.n = n++;
    e.porque = porQue(e, reg, anterior);
    anterior = e;
  }
  const subidas = elegido.pasos.filter(p => p.tipo === 'sube').length;
  // Kilómetros bajados: la longitud de los tramos del grafo (OSM).
  const metrosBajados = elegido.pasos.filter(p => p.tipo === 'baja')
    .reduce((a, p) => a + p.d.tramos.reduce((b, t) => b + (g.tramo[t].largo_m || 0), 0), 0);
  // Sectores en el orden en que se recorren (sin repetir seguidos).
  const orden = etapas.filter(e => !e.traslado && e.sector).map(e => e.sector)
    .filter((x, k, a) => k === 0 || a[k - 1] !== x);
  const distintas = new Set(elegido.pasos.filter(p => p.tipo === 'baja').flatMap(p => p.d.nombres)).size;
  if (itinerarios) {
    itinerarios.usados = [...new Set(elegido.pasos.filter(p => p.tipo === 'baja')
      .flatMap(p => p.d.tramos.map(t => g.pistaDe.get(t)).filter(p => p?.dificultad === 'freeride').map(p => p.nombre)))];
  }
  // La puntuación de esquí del recorrido (prevision.js → puntosEsqui): la de
  // cada pista a la hora a la que se pasa por ella, por los minutos que se
  // está en ella. Y lo más flojo del plan, para decir de qué depende.
  let sumaPts = 0, sumaMin = 0, flojo = null;
  for (const p of elegido.pasos) {
    if (p.tipo !== 'baja') continue;
    const h = porHora.get(p.h);
    for (const t of p.d.tramos) {
      const pista = g.pistaDe.get(t), x = pista && h?.pista.get(pista);
      if (!x) continue;
      const m = minTramo(g.tramo[t], nv.velocidad);
      const pts = puntosEsqui(x.tiempo.puntos, 100 * ESTADOS[x.estado].nota / ESTADOS.polvo.nota);
      sumaPts += pts * m; sumaMin += m;
      if (!flojo || pts < flojo.puntos) flojo = { puntos: Math.round(pts), hora: p.h, sector: pista.sector, pista: pista.nombre,
        motivo: x.tiempo.nivel > 0 && x.tiempo.motivo ? x.tiempo.motivo : `nieve ${ESTADOS[x.estado].etq.toLowerCase()}` };
    }
  }
  const subes = elegido.pasos.filter(p => p.tipo === 'sube');
  // Horas del plan en que los modelos discrepan en algún sector que se pisa.
  const pisados = new Set(orden);
  const dudosas = [...porHora.values()].filter(h => h.hora * 60 >= t0 - 59 && h.hora * 60 <= elegido.t)
    .filter(h => Object.values(normaliza(doc, h.i).sectores).some(sc => pisados.has(sc.id) && sc.cotas.media.acuerdo === 'discrepan'))
    .map(h => h.hora);
  return { regimen: reg, items: final, nivel: nv, itinerarios,
           titular: titular(etapas.filter(e => !e.traslado), reg),
           resumen: { subidas, distintas, km: metrosBajados / 1000, orden, desde: t0, hasta: elegido.t,
                      puntos: sumaMin ? Math.round(sumaPts / sumaMin) : null, flojo, dudosas,
                      minRemonte: Math.round(subes.reduce((a, p) => a + p.min, 0)),
                      minCola: Math.round(subes.reduce((a, p) => a + (p.cola?.min || 0), 0)),
                      minEsqui: Math.round(elegido.pasos.filter(p => p.tipo === 'baja').reduce((a, p) => a + p.min, 0)) } };
}

// «Dossau» y «Dossau BIS»: la misma bajada para quien elige por dónde ir.
const raiz = n => n.toLowerCase().replace(/[-\s]*(bis|enlace|variante)\b.*$/, '').replace(/\s*\d+$/, '').trim();

function completaBloque(b, g, porHora, fecha, reg) {
  const r = b.remonte;
  b.sector = r.sector;
  b.desde = b.vueltas[0].sube.t;
  const ult = b.vueltas.at(-1).baja;
  b.hasta = ult ? ult.t + ult.min : b.desde;
  b.i = porHora.get(Math.floor(b.desde / 60))?.i ?? [...porHora.values()][0].i;
  const pistas = [], estados = [], tiempos = [];
  let alSol = 0, cuenta = 0;
  for (const v of b.vueltas) {
    if (!v.baja) continue;
    const h = porHora.get(v.baja.h);
    v.baja.pistas = [];
    for (const t of v.baja.d.tramos) {
      const tr = g.tramo[t];
      const p = g.pistaDe.get(t), x = p && h?.pista.get(p);
      const nombre = tr.nombre || 'enlace';
      if (v.baja.pistas.at(-1)?.nombre !== nombre) v.baja.pistas.push({ nombre, dif: tr.dif, estado: x?.estado });
      if (!x) continue;
      if (!pistas.includes(p)) pistas.push(p);
      estados.push(x.estado); tiempos.push(x.tiempo);
      alSol += x.sol > 50 ? 1 : 0; cuenta++;
    }
  }
  b.pistas = pistas.filter((p, k) => pistas.findIndex(q => raiz(q.nombre) === raiz(p.nombre)) === k)
    .slice(0, 4).map(p => ({ ...p, horasSol: horasDeSol(p, fecha) }));
  b.estado = moda(estados) || 'blanda';
  b.alSol = cuenta ? alSol / cuenta : 0;
  b.tiempo = tiempos.reduce((m, t) => (t.nivel > m.nivel ? t : m), { nivel: 0, motivo: null });
  b.cara = pistas.length ? cara(circular(pistas.map(p => p.orientacion))) : '';
  b.bosque = pistas.length ? pistas.reduce((a, p) => a + (p.bosque || 0), 0) / pistas.length : 0;
}

function completaEtapa(e, porHora, fecha) {
  const bs = e.filas.filter(x => x.tipo === 'bloque');
  const con = bs.filter(b => !b.traslado);
  e.desde = Math.min(...e.filas.map(x => (x.tipo === 'bloque' ? x.desde : x.t)));
  e.hasta = Math.max(...bs.map(b => b.hasta), e.desde);
  e.i = porHora.get(Math.floor(e.desde / 60))?.i ?? [...porHora.values()][0].i;
  e.remontes = [...new Map(con.map(b => [b.remonte.id, b.remonte])).values()];
  e.remonte = e.remontes[0];
  e.subidas = bs.reduce((a, b) => a + b.vueltas.length, 0);
  const vistas = new Set();
  e.pistas = con.flatMap(b => b.pistas).filter(p => (vistas.has(p.nombre) ? false : (vistas.add(p.nombre), true))).slice(0, 5);
  e.estado = moda(con.map(b => b.estado)) || 'blanda';
  e.alSol = con.length ? con.reduce((a, b) => a + b.alSol, 0) / con.length : 0;
  e.tiempo = con.reduce((m, b) => (b.tiempo.nivel > m.nivel ? b.tiempo : m), { nivel: 0, motivo: null });
  e.cara = e.pistas.length ? cara(circular(e.pistas.map(p => p.orientacion))) : '';
  e.bosque = e.pistas.length ? e.pistas.reduce((a, p) => a + (p.bosque || 0), 0) / e.pistas.length : 0;
}

const circular = l => {
  const u = l.reduce((a, d) => a + Math.sin(d * RAD), 0), w = l.reduce((a, d) => a + Math.cos(d * RAD), 0);
  return (Math.atan2(u, w) / RAD + 360) % 360;
};

function moda(l) {
  const n = new Map();
  for (const x of l) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/* ------------------------------------------------------------------ texto */

const cap = s => s[0].toUpperCase() + s.slice(1);

function porQue(b, reg, anterior) {
  if (anterior && anterior.sector === b.sector) {
    return `Después de comer, sigues en ${NOMBRE_SECTOR[b.sector]} con otros remontes y otras bajadas.` +
      (b.tiempo.nivel > 0 && b.tiempo.motivo ? ` Atención: ${b.tiempo.motivo}.` : '');
  }
  const sol = b.alSol >= 0.5;
  const c = `la cara ${b.cara}`;
  const v = reg.viento[b.sector];
  let t;
  switch (b.estado) {
    case 'acumulada':
      t = `El viento del ${rumbo(v.de)} se ha llevado la nieve nueva de las caras que le dan de frente y la ha dejado aquí, en ${c}.`;
      break;
    case 'irregular':
      t = `El viento ha movido la nieve nueva: en ${c} queda polvo, con tramos barridos.`;
      break;
    case 'venteada':
      t = 'Arriba el viento ha barrido la nieve; es lo menos malo a esta hora, pero busca las bajadas por el bosque.';
      break;
    case 'polvo':
      t = v?.transporte && b.bosque >= 0.3
        ? 'Pistas entre árboles: el bosque ha frenado el viento y el polvo sigue suelto.'
        : `${cap(c)} guarda la nieve nueva suelta: ${sol ? 'aún no la ha castigado el sol' : 'el sol apenas le llega'}.`;
      break;
    case 'apelmazada':
      t = 'La nieve nueva al sol ya se apelmaza; aquí es donde mejor aguanta a esta hora.';
      break;
    case 'fria':
      // Con niebla o lluvia no se promete sol ni luz: la frase de después lo desmentía.
      t = sol && b.tiempo.nivel === 0 ? `Nieve fría en ${c}, al sol y con buena luz.` : `Nieve fría con buen agarre en ${c}.`;
      break;
    case 'punto':
      t = b.n === 0 ? `${cap(c)} es de las primeras en recibir sol: su nieve es la que antes se ablanda.`
                    : `${cap(c)} ya ha tenido su rato de sol y la nieve está en su punto.`;
      break;
    case 'dura':
      t = `A primera hora la nieve aún está dura; ${c} es de las que antes coge sol.`;
      break;
    case 'pesada':
      t = `La nieve se está poniendo pesada; ${c} aguanta mejor que las demás.`;
      break;
    default:
      t = `La nieve está blanda en ${c}.`;
  }
  if (b.tiempo.nivel > 0 && b.tiempo.motivo) t += ` Atención: ${b.tiempo.motivo}.`;
  return t;
}

function titular(bloques, reg) {
  if (!bloques.length) return '';
  const vientos = Object.values(reg.viento).filter(v => v.transporte && v.de != null);
  let regTxt;
  if (reg.id === 'nueva' && vientos.length >= 2) {
    const de = circular(vientos.map(v => v.de));
    const racha = Math.max(...vientos.map(v => v.racha));
    regTxt = `Ha nevado (unos ${reg.cm} cm), pero el viento del ${rumbo(de)}, con rachas de ${Math.round(racha)} km/h, la ha barrido de las caras expuestas: el polvo queda a sotavento, en la cara ${cara((de + 180) % 360)}, y en el bosque.`;
  } else {
    regTxt = reg.id === 'nueva' ? `Ha nevado (unos ${reg.cm} cm arriba): busca las caras que la guardan.`
      : reg.id === 'primavera' ? 'Día de nieve primavera: sigue al sol.'
      : 'Día frío: la nieve aguanta bien todo el día.';
  }
  // El recorrido, las subidas y las pistas van en la tarjeta de debajo: el
  // titular dice sólo qué día hace (guía editorial: nada dos veces).
  return regTxt;
}

/* --------------------------------------------------------------- pintado */

// Escala europea de OSM (ver GUSTO arriba): easy es azul, no verde.
const DIF = { novice: 'verde', easy: 'azul', intermediate: 'roja', advanced: 'negra', expert: 'negra', freeride: 'itinerario' };
const DIF_TXT = { novice: 'verde', easy: 'azul', intermediate: 'roja', advanced: 'negra', expert: 'negra, muy difícil', freeride: 'itinerario, sin pisar' };
const minutos = m => `${Math.max(1, Math.round(m))} min`;
const duracion = m => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)} min` : ''}`);
// OpenStreetMap junta con «;» dos pistas que comparten trazado.
const nombrePista = n => String(n ?? '').split(';').map(x => x.trim()).filter(Boolean).join(' y ');

const pistaHtml = x => `<span class="rt-pp"><i class="mu-dif__p mu-dif__t--${DIF[x.dif] || 'sin'}" aria-hidden="true"></i>${esc(nombrePista(x.nombre))}</span>`;
const sinEnlaces = l => (l.some(x => x.nombre !== 'enlace') ? l.filter(x => x.nombre !== 'enlace') : l);

function textoPasos(pasos) {
  return pasos.map(p => (p.tipo === 'sube' ? `sube en <b>${esc(p.r.nombre)}</b>`
    : p.tipo === 'bajaEn' ? `baja en <b>${esc(p.r.nombre)}</b>`
    : `baja por ${sinEnlaces(p.pistas).map(pistaHtml).join(' → ')}`)).join(', ');
}

const colaTxt = c => (c.min ? ` + cola ~${c.min} min${c.medida ? '' : ' (estimada)'}` : '');

/** Una subida y su bajada, con sus tiempos. */
function vueltaHtml(v) {
  const s = v.sube, b = v.baja;
  return `<li><span class="rt-hora">${hhmm(s.t)}</span>
    <span>sube en <b>${esc(s.r.nombre)}</b> <small>${minutos(s.min)}${colaTxt(s.cola)}</small>${b ? `,
      baja por ${sinEnlaces(b.pistas).map(pistaHtml).join(' → ')} <small>${minutos(b.min)}</small>` : ''}</span></li>`;
}

function mapa(pano, sol, ruta, sel, lamina) {
  const W = pano.ancho, H = pano.alto;
  const d = l => l.map((pt, k) => `${k ? 'L' : 'M'}${pt[0]} ${pt[1]}`).join('');
  const fondo = pano.pistas.map(p => p.l.map(l => `<path d="${d(l)}"/>`).join('')).join('');
  const lineasTramo = id => (sol.tramos[id]?.pano || []).flatMap(i => pano.pistas[i]?.l || []);
  const lineasRem = r => (r?.pano != null ? pano.remontes[r.pano]?.l || [] : []);
  const cimaRem = r => (r?.pano != null ? pano.remontes[r.pano].cima : null);
  const baseRem = r => (r?.pano != null ? pano.remontes[r.pano].base : null);
  const puntos = [];
  const traza = (ls, clase) => ls.map(l => { puntos.push(...l); return `<path class="${clase}" d="${d(l)}"/>`; }).join('');

  const etapas = ruta.items.filter(x => x.tipo === 'etapa');
  const capas = etapas.map(e => {
    const bs = e.filas.filter(x => x.tipo === 'bloque');
    const lineas = bs.map(b => {
      const tramos = [...new Set(b.vueltas.flatMap(v => v.baja?.d.tramos || []))];
      const paso = b.traslado || e.traslado;
      return traza(lineasRem(b.remonte), paso ? 'rt-paso-remonte' : 'rt-remonte') +
             traza(tramos.flatMap(lineasTramo), paso ? 'rt-paso' : 'rt-pista');
    }).join('');
    return `<g class="rt-capa${e.n === sel ? ' is-sel' : ''}" data-n="${e.n}">${lineas}</g>`;
  }).join('');
  const fin = ruta.items.find(x => x.tipo === 'fin');
  const vuelta = (fin?.pasos || []).map(p => (p.tipo === 'baja'
    ? traza(p.tramos.flatMap(lineasTramo), 'rt-paso') : traza(lineasRem(p.r), 'rt-paso-remonte'))).join('');

  const anclas = [];
  const marcas = etapas.filter(e => !e.traslado).map(e => {
    let a = cimaRem(e.remonte);
    for (const prev of anclas) if (a && prev && Math.hypot(a[0] - prev[0], a[1] - prev[1]) < 30) a = [a[0] + 38, a[1]];
    anclas.push(a);
    return a ? `<g class="rt-marca${sel === e.n ? ' is-sel' : ''}" data-n="${e.n}" transform="translate(${a[0]} ${a[1]})"><circle class="rt-marca__toque" r="34"/><circle r="17"/><text dy="6">${e.n + 1}</text></g>` : '';
  }).join('');
  const p0 = baseRem(ruta.items[0].parking);
  const parking = p0 ? `<g class="rt-parking" transform="translate(${p0[0]} ${p0[1]})"><rect x="-15" y="-15" width="30" height="30" rx="6"/><text dy="6">P</text></g>` : '';
  if (p0) puntos.push(p0);
  puntos.push(...anclas.filter(Boolean));

  // Encuadre: la zona del plan con margen, al menos el 45 % de la estación y
  // con proporción 16:10. Así la ruta se lee y el relieve da contexto.
  let x0 = Math.min(...puntos.map(p => p[0])), x1 = Math.max(...puntos.map(p => p[0]));
  let y0 = Math.min(...puntos.map(p => p[1])), y1 = Math.max(...puntos.map(p => p[1]));
  x0 -= 80; x1 += 80; y0 -= 80; y1 += 80;
  let w = Math.max(x1 - x0, W / 2.2), h = Math.max(y1 - y0, w / 1.6);
  w = Math.min(Math.max(w, h * 1.6), W); h = Math.min(h, H);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const vx = Math.max(0, Math.min(W - w, cx - w / 2)), vy = Math.max(0, Math.min(H - h, cy - h / 2));
  return `<div class="rt-mapa" style="aspect-ratio:${w.toFixed(0)} / ${h.toFixed(0)}">
    <svg viewBox="${vx.toFixed(0)} ${vy.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      ${lamina ? `<image href="${lamina}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>` : ''}
      <g class="rt-fondo">${fondo}</g>${vuelta}${capas}${parking}${marcas}
    </svg>
  </div>`;
}

/** Filas de una etapa: cada subida con su bajada, los traslados y los
 *  tramos a pie, con su hora. */
function filasHtml(e) {
  return e.filas.map(x => {
    if (x.tipo === 'anda') {
      return `<li class="rt-fila--paso"><span class="rt-hora">${hhmm(x.t)}</span><span>a pie hasta <b>${esc(x.r.nombre)}</b> <small>${minutos(x.min)}</small></span></li>`;
    }
    if (x.traslado) {
      return x.vueltas.map(v => `<li class="rt-fila--paso"><span class="rt-hora">${hhmm(v.sube.t)}</span><span>traslado: sube en <b>${esc(v.sube.r.nombre)}</b> <small>${minutos(v.sube.min)}${colaTxt(v.sube.cola)}</small>${v.baja?.pistas.length ? `, baja por ${sinEnlaces(v.baja.pistas).map(pistaHtml).join(' → ')} <small>${minutos(v.baja.min)}</small>` : ''}</span></li>`).join('');
    }
    return x.vueltas.map(vueltaHtml).join('');
  }).join('');
}

function itemHtml(x, sel) {
  if (x.tipo === 'comida') {
    return `<li class="rt-nota-linea"><span class="rt-hora">${x.desde}</span><span>Pausa para comer, hasta las ${x.hasta}.</span></li>`;
  }
  if (x.tipo === 'inicio') {
    return `<li class="rt-nota-linea rt-nota-linea--p"><span class="rt-hora">${x.hora}</span>
      <span><b>Aparca en ${esc(x.entrada.etq)}</b>. Primer remonte: <b>${esc(x.parking.nombre)}</b></span></li>`;
  }
  if (x.tipo === 'fin') {
    const bajada = x.aprox ? `baja hasta ${esc(x.entrada.etq)} (enlace sin detalle en OpenStreetMap)`
      : x.pasos.length ? textoPasos(x.pasos.filter(p => p.tipo !== 'anda')) : 'ya estás al lado';
    return `<li class="rt-nota-linea rt-nota-linea--p"><span class="rt-hora">${x.hora}</span>
      <span><b>Vuelta a ${esc(x.entrada.etq)}</b>: ${bajada}${x.min ? ` <small>~${minutos(x.min)}</small>` : ''}</span></li>`;
  }
  const e = x;
  if (e.traslado) return `<li class="rt-traslado"><ul class="rt-vueltas">${filasHtml(e)}</ul></li>`;
  const est = ESTADOS[e.estado] || ESTADOS.blanda;
  const simbolo = NIVELES[est.clase === 'buena' ? 0 : est.clase === 'mala' ? 2 : 1].simbolo;
  const pistas = e.pistas.map(p => `<li>
      <i class="mu-dif__p mu-dif__t--${DIF[p.dificultad] || 'sin'}" aria-hidden="true"></i>
      <span class="rt-pista__n">${esc(nombrePista(p.nombre))}</span>
      <span class="rt-pista__d">${esc(DIF_TXT[p.dificultad] || '')}, ${p.z_alta}→${p.z_baja} m, cara ${cara(p.orientacion)}${p.bosque >= 0.3 ? ', bosque' : ''}</span>
      <span class="rt-pista__s" title="Horas de sol directo en la salida de la pista con cielo despejado">☀ ${hhmm(p.horasSol.entra)}–${hhmm(p.horasSol.sale)}</span>
    </li>`).join('');
  return `<li class="rt-bloque${e.n === sel ? ' is-sel' : ''}">
    <button type="button" class="rt-bloque__cab" data-k="${e.n}" aria-expanded="${e.n === sel}">
      <span class="rt-num" aria-hidden="true">${e.n + 1}</span>
      <span class="rt-hora">${hhmm(e.desde)}–${hhmm(e.hasta)}</span>
      <span class="rt-donde">${esc(NOMBRE_SECTOR[e.sector] || '')} <small>${e.subidas} ${e.subidas === 1 ? 'subida' : 'subidas'}: ${esc(e.remontes.map(r => r.nombre).join(', '))}</small></span>
      <span class="rt-estado rt-estado--${est.clase}"><i aria-hidden="true">${simbolo}</i>${esc(est.etq)}</span>
    </button>
    <div class="rt-bloque__cuerpo">
      <p class="rt-porque">${esc(e.porque)}</p>
      <ul class="rt-vueltas">${filasHtml(e)}</ul>
      <p class="rt-sub">Las pistas de esta etapa</p>
      <ul class="rt-pistas">${pistas}</ul>
      <button type="button" class="rt-ver" data-i="${e.i}">Ver la montaña a las ${Math.floor(e.desde / 60)} h</button>
    </div>
  </li>`;
}

// El plan cuesta medio segundo o más. Se calcula en un Worker
// (ruta_calculo.js) para no congelar la página ni el panorama, se guarda por
// clave (sólo cambia si cambia algo que lo afecta) y, con el plan a la vista,
// se adelantan las combinaciones vecinas: otro nivel, otro aparcamiento,
// otro día. Sin Worker (o si falla) se calcula aquí, como antes.
const planes = new Map();
const MAX_PLANES = 30;
const pedidos = new Map();          // clave → urgente
const fallidas = new Set();
let calculador = null;              // Worker; false si no se puede usar
let versionDatos = null;
let avisar = null;                  // repinta el plan cuando llega el suyo

function guardaPlan(clave, ruta) {
  planes.delete(clave);
  planes.set(clave, ruta);
  while (planes.size > MAX_PLANES) planes.delete(planes.keys().next().value);
}

const claveDe = (doc, fecha, iAhora, nivel, inicio, afluencia, x = {}) =>
  [doc.generado_en, fecha, iAhora, nivel, inicio, afluencia?.generado_en,
   x.objetivo || 'A', x.desdeMin ?? '', x.durMin ?? '', x.sinNegras ? 1 : 0, x.sinComida ? 1 : 0, (x.zonas || []).join(','),
   x.cierres?.firma ?? '', x.soloPisadas ? 1 : 0].join('|');
/** Las opciones del plan que no son día, nivel ni aparcamiento. */
/** El parte sólo vale para su día: los demás días el plan supone todo
 *  abierto. Con la estación entera cerrada no se quita nada: el plan sale
 *  rotulado «Simulado», como sin nieve. */
const cierresDe = (op, fecha) => (op.parte && op.parte.fecha === fecha && !op.parte.estacionCerrada ? op.parte.cierres : null);
/** «Sólo pistas pisadas»: lo elegido, o sí para el principiante si no ha
 *  elegido nada. Sólo vale con un parte de ese día que diga qué está pisado. */
export const quierePisadas = (op, nivel = op.nivel) => op.soloPisadas ?? nivel === 'debutante';
const hayPisado = (op, fecha) => !!(cierresDe(op, fecha) && op.parte.pisado);
const extras = (op, fecha, nivel = op.nivel) => ({ objetivo: op.objetivo || 'A', desdeMin: op.desdeMin ?? null, durMin: op.durMin ?? null,
                                 sinNegras: !!op.sinNegras, sinComida: !!op.sinComida, zonas: op.zonas || [], cierres: cierresDe(op, fecha),
                                 soloPisadas: hayPisado(op, fecha) && quierePisadas(op, nivel) });

function trabajador(doc, pano, sol) {
  if (calculador === false || typeof Worker === 'undefined') return null;
  if (!calculador) {
    try {
      calculador = new Worker(new URL('./ruta_calculo.js', import.meta.url), { type: 'module' });
    } catch { calculador = false; return null; }
    calculador.onmessage = ({ data }) => {
      pedidos.delete(data.clave);
      if (data.error) { fallidas.add(data.clave); console.warn('Plan del día:', data.error); }
      else guardaPlan(data.clave, data.ruta);
      avisar?.(data.clave);
    };
    // Navegador sin Workers de módulo, o un fallo al cargarlo: se vuelve al
    // cálculo en la página.
    calculador.onerror = () => { calculador.terminate(); calculador = false; pedidos.clear(); avisar?.(null); };
  }
  if (versionDatos !== doc.generado_en) {
    versionDatos = doc.generado_en;
    pedidos.clear();
    calculador.postMessage({ tipo: 'datos', version: versionDatos, estacion: estacionPlan, doc, pano, sol });
  }
  return calculador;
}

function pide(w, clave, op, urgente) {
  if (planes.has(clave) || fallidas.has(clave)) return;
  if (pedidos.has(clave) && (pedidos.get(clave) || !urgente)) return;
  pedidos.set(clave, urgente);
  w.postMessage({ tipo: 'calcula', version: versionDatos, clave, op, urgente });
}


/** Lo que probablemente se pulse después, en ese orden. */
function adelanta(w, doc, dias, fecha, op) {
  const pon = (f, nivel, inicio) => {
    const x = extras(op, f, nivel);
    pide(w, claveDe(doc, f, op.iAhora, nivel, inicio, op.afluencia, x),
      { fecha: f, iAhora: op.iAhora, nivel, inicio, afluencia: op.afluencia, ...x }, false);
  };
  for (const n of NIVELES_ESQUI) pon(fecha, n.id, op.inicio);
  for (const e of ENTRADAS) pon(fecha, op.nivel, e.id);
  for (const d of dias) if (!cerradaPorTemporada(d.fecha)) pon(d.fecha, op.nivel, op.inicio);
}

/** Lo que el plan sabe del parte, en una frase. */
function avisoParte(parte, pt, soloPisadas = false) {
  if (!parte) return 'COTA no tiene el parte de hoy de la estación, así que el plan da por abiertas todas las pistas y remontes. Antes de salir, comprueba cuáles lo están.';
  if (!pt) return `El parte es del ${parte.fecha.split('-').reverse().join('/')}: para este día el plan da por abiertas todas las pistas y remontes.`;
  const de = pt.demo ? 'el parte de demostración (inventado)' : `el parte de Baqueira de las ${pt.hora}`;
  if (pt.estacionCerrada) return `Según ${de}, no funciona ningún remonte.`;
  const n = (k, uno, varios) => (k === 1 ? `1 ${uno}` : `${k} ${varios}`);
  const fuera = [pt.cerrados.remontes && n(pt.cerrados.remontes, 'remonte', 'remontes'),
                 pt.cerrados.pistas && n(pt.cerrados.pistas, 'pista', 'pistas')].filter(Boolean);
  return `Con ${de}: ${fuera.length ? `fuera del plan ${fuera.join(' y ')}, cerrados o en espera` : 'todo lo que usa el plan está abierto'}.` +
    (pt.sinParte === 1 ? ' 1 remonte del mapa no sale en el parte: se supone abierto.'
      : pt.sinParte ? ` ${pt.sinParte} remontes del mapa no salen en el parte: se suponen abiertos.` : '') +
    avisoPisado(pt, soloPisadas) + ' Puede cambiar durante el día.';
}

/** Sin nieve o con la estación cerrada: el titular y la nota del plan. */
function tituloEspera(cerrada, suelo, pt, temporada) {
  if (temporada) return 'La estación está cerrada';
  if (cerrada) return 'La estación no tiene ningún remonte abierto';
  return suelo.estado === 'poca' ? 'Poca nieve acumulada para esquiar' : 'No hay nieve acumulada para esquiar';
}
function notaEspera(cerrada, suelo, pt, dia, temporada) {
  if (temporada) return temporada;
  if (cerrada) return `Según ${pt.demo ? 'el parte de demostración' : `el parte de Baqueira de las ${pt.hora}`}, no funciona ningún remonte. El plan del día saldrá cuando la estación abra.`;
  const u = suelo.s?.umbrales_cm || { esquiable: 30 };
  const nueva = Math.round(suelo.nueva || 0);
  const cuando = !dia || dia.largo === 'hoy' ? 'a lo largo del día' : `hasta ${dia.largo}`;
  return `${mayuscula(fuenteNieve(suelo.s))} marca ${suelo.medido} cm de nieve acumulada${nueva >= 1 ? ` y la previsión suma ${nueva === 1 ? '1 cm más' : `unos ${nueva} cm más`} ${cuando}` : ''}; `
    + `COTA cuenta ${u.esquiable} cm como mínimo para esquiar. `
    + (suelo.estado === 'poca' ? 'Sin el parte de la estación no se sabe si hay nieve fabricada. ' : '')
    + 'El plan del día saldrá cuando haya nieve.';
}

/** Lo que el plan hace con el pisado de las pistas, en una frase. */
function avisoPisado(pt, soloPisadas) {
  const ps = pt?.pisado;
  if (!ps) return pt ? ' El parte no dice qué pistas están pisadas.' : '';
  const n = (k, uno, varios) => (k === 1 ? `1 ${uno}` : `${k} ${varios}`);
  const sinDato = ps.sinDato ? ` De ${n(ps.sinDato, 'pista abierta', 'pistas abiertas')} no dice si está pisada: se ${ps.sinDato === 1 ? 'deja' : 'dejan'} en el plan.` : '';
  if (!soloPisadas) return ps.sinPisar ? ` ${n(ps.sinPisar, 'pista abierta está', 'pistas abiertas están')} sin pisar o pisadas en parte; el plan puede usarlas.` : ' Todas las pistas abiertas están pisadas.';
  return (ps.sinPisar ? ` Sólo pistas pisadas: fuera ${n(ps.sinPisar, 'pista abierta sin pisar o pisada en parte', 'pistas abiertas sin pisar o pisadas en parte')}.` : ' Todas las pistas abiertas están pisadas.') + sinDato;
}

const MOVILIDAD = {
  debutante: 'Principiante: verdes y azules, sin salir del sector donde aparcas y, si el parte dice cuáles, por pistas pisadas.',
  intermedio: 'Intermedio: azules y rojas (las verdes, sólo para moverte); cambias de sector cuando compensa.',
  experto: 'Avanzado: rojas y negras por toda la estación; las azules, sólo para cruzar. Con nieve nueva y buen tiempo, Plan C con itinerarios.',
};

/**
 * opciones: { fecha, iAhora, nivel, inicio, sel, lamina, afluencia,
 *             alCambiar({fecha?, nivel?, inicio?, sel?}), alVerHora(i) }
 */
// Abrir y cerrar un tramo se mueve, poco y deprisa: el libro de marca pide
// que el tiempo se mueva y la interfaz no compita. Sólo al pulsar (un
// repintado por otra causa no anima nada) y nunca con movimiento reducido.
// El plan se repinta entero al cambiar de tramo, así que no basta una
// transición CSS: se pliega el abierto antes de repintar y se despliega el
// nuevo después.
const MOVIMIENTO_MS = 220;
// En el teléfono las opciones van plegadas tras «Cambiar»: lo primero que se
// ve es el plan (revisión de usabilidad del 2026-11-14, punto 11).
let configAbierta = false;

/** El repintado rehace los controles: el foco vuelve al que lo tenía. Sin
 *  esto, quien usa el teclado perdía el sitio en cada cambio. */
function focoDe(cont) {
  const a = document.activeElement;
  if (!a || !cont.contains(a)) return null;
  if (a.id) return `#${CSS.escape(a.id)}`;
  for (const k of ['fecha', 'nivel', 'inicio', 'zona', 'objetivo', 'k', 'config', 'recalcula', 'compartir']) {
    if (k in a.dataset) return `[data-${k}="${CSS.escape(a.dataset[k])}"]`;
  }
  return null;
}
const devuelveFoco = (cont, sel) => { if (sel) cont.querySelector(sel)?.focus({ preventScroll: true }); };

let despliegaAlPintar = false;
let plegando = false;
const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `ancla`: el botón pulsado. Si lo que se pliega queda por encima, la
 *  página sube a la vez para que el botón no se mueva bajo el dedo. */
function animaCuerpo(cuerpo, abre, ancla = null) {
  if (!cuerpo || sinMovimiento()) return Promise.resolve();
  const h = cuerpo.getBoundingClientRect().height;
  const cerrado = { height: '0px', paddingBottom: '0px', opacity: 0, transform: 'translateY(-6px)' };
  const abierto = { height: `${h}px`, opacity: 1, transform: 'none' };
  cuerpo.style.overflow = 'hidden';
  const a = cuerpo.animate(abre ? [cerrado, abierto] : [abierto, cerrado], {
    duration: abre ? MOVIMIENTO_MS + 60 : MOVIMIENTO_MS,
    easing: abre ? 'cubic-bezier(.2, .7, .3, 1)' : 'cubic-bezier(.4, 0, 1, 1)',
    // Plegado se queda plegado hasta el repintado: si volviera a su altura
    // un instante, el anclaje de la vista mediría mal.
    fill: abre ? 'none' : 'forwards',
  });
  let siguiendo = !!ancla;
  const top0 = ancla?.getBoundingClientRect().top;
  const sigue = () => {
    if (!siguiendo) return;
    const d = ancla.getBoundingClientRect().top - top0;
    if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' });
    requestAnimationFrame(sigue);
  };
  if (ancla) requestAnimationFrame(sigue);
  // Con la pestaña oculta el navegador congela las animaciones: un tope de
  // tiempo las cancela para que nunca quede un tramo a medias ni el clic
  // bloqueado.
  const tope = new Promise(r => setTimeout(r, MOVIMIENTO_MS + 200));
  return Promise.race([a.finished.catch(() => {}), tope])
    .then(() => {
      siguiendo = false;
      if (abre) { a.cancel(); cuerpo.style.overflow = ''; } else a.finish();
      if (ancla) {   // el último paso, por si el tope cortó la animación
        const d = ancla.getBoundingClientRect().top - top0;
        if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' });
      }
    });
}

export function pintaRuta(cont, doc, pano, sol, normaliza, op) {
  if (!doc || !sol?.tramos) { cont.innerHTML = ''; cont.hidden = true; return; }
  cont.hidden = false;
  const dias = diasDisponibles(doc, op.iAhora);
  // La previsión guardada acaba antes de hoy (indiceDeHora da su última hora,
  // ya fuera del horario de esquí): no hay día que planear. Se dice, con el
  // último día que cubría, en vez de dejar la sección vacía.
  if (!dias.length) {
    cont.classList.remove('rt-calculando');
    cont.dataset.pintada = '';
    cont.innerHTML = `<header class="mu-cap rt-res">
        <p class="mu-cap__kick">Sin plan por ahora</p>
        <h2 class="mu-cap__tit">No hay previsión vigente</h2>
      </header>
      <div class="rt-espera"><p class="pv-nota">La última previsión de COTA llegaba hasta el ${esc(fechaLarga(partes(doc.horas.at(-1)).fecha))}. El plan del día saldrá cuando llegue una nueva.</p></div>`;
    return;
  }
  // Pasadas las 16 h ya no da tiempo a un plan hoy: por defecto, mañana.
  const tarde = partes(doc.horas[op.iAhora]).hora >= 16 && dias[0].fecha === partes(doc.horas[op.iAhora]).fecha && dias[1];
  const fecha = dias.some(d => d.fecha === op.fecha) ? op.fecha : (tarde ? dias[1] : dias[0]).fecha;
  // Sin nieve acumulada (o con la estación cerrada según su parte) no hay
  // recorrido que proponer: el plan no se calcula y se dice que espera a que
  // haya nieve (lo pidió Javier el 2026-11-28; antes enseñaba un recorrido
  // «Simulado»). Con un parte de ese día que da pistas abiertas, se calcula.
  // El parte (parte.js → paraRuta) sólo cuenta el día que es suyo.
  const pt = op.parte && op.parte.fecha === fecha ? op.parte : null;
  const sueloDe = f => {
    const p = op.parte && op.parte.fecha === f ? op.parte : null;
    return sueloDelDia(doc, f, op.iAhora, normaliza, p && { fecha: p.fecha, pistas: p.estacionCerrada ? 0 : 1, hora: p.hora });
  };
  const suelo = sueloDe(fecha);
  const cerrada = !!pt?.estacionCerrada;
  // Fuera de las fechas anunciadas, cerrada; salvo que el parte de ese día
  // diga que funciona.
  // Y el parte de la estación del día, si lo hay, manda sobre las fechas.
  const porParte = estadoPorParte(op.estadoParte, fecha);
  const temporada = (pt && !cerrada) || porParte?.abierta ? null : (porParte?.cerrada || cerradaPorTemporada(fecha));
  const esperando = !!temporada || cerrada || suelo.estado === 'sin_nieve' || suelo.estado === 'poca';
  const x = extras(op, fecha);
  // El Plan C (itinerarios) es sólo del avanzado que no evita las negras.
  const altIds = op.nivel === 'experto' && !x.sinNegras ? ['A', 'B', 'C'] : ['A', 'B'];
  if (!altIds.includes(x.objetivo)) x.objetivo = 'A';
  const clave = claveDe(doc, fecha, op.iAhora, op.nivel, op.inicio, op.afluencia, x);
  const opCalculo = { fecha, iAhora: op.iAhora, nivel: op.nivel, inicio: op.inicio, afluencia: op.afluencia, ...x };
  // Las otras alternativas, para compararlas: se piden detrás.
  const otrasAlt = altIds.filter(id => id !== x.objetivo).map(id => {
    const xo = { ...x, objetivo: id };
    return { id, xo, clave: claveDe(doc, fecha, op.iAhora, op.nivel, op.inicio, op.afluencia, xo) };
  });
  if (op.recalcula) for (const k of [clave, ...otrasAlt.map(o => o.clave)]) { planes.delete(k); fallidas.delete(k); }
  // Sin Worker, o si el suyo falló, se calcula aquí. Un error no deja la
  // página a medias: se guarda «sin plan» y se ofrece volver a calcular.
  const aqui = (k, o) => {
    let r = null;
    try { r = calculaRuta(doc, pano, sol, normaliza, o) ?? null; }
    catch (e) { console.warn('Plan del día:', e); fallidas.add(k); }
    guardaPlan(k, r);
    return r;
  };
  cont.dataset.clave = clave;
  cont.dataset.claveOtra = otrasAlt.map(o => o.clave).join('\n');
  avisar = c => { if (c === null || c === cont.dataset.clave || cont.dataset.claveOtra.split('\n').includes(c)) op.alListo?.(); };
  let ruta = esperando ? null : planes.get(clave);
  const w = ruta === undefined && !fallidas.has(clave) ? trabajador(doc, pano, sol) : null;
  const calculando = ruta === undefined && !!w;
  if (calculando) pide(w, clave, opCalculo, true);
  const otras = {};
  for (const o of esperando ? [] : otrasAlt) {
    otras[o.id] = planes.get(o.clave);
    if (otras[o.id] === undefined && !fallidas.has(o.clave)) {
      const w2 = trabajador(doc, pano, sol);
      if (w2) pide(w2, o.clave, { ...opCalculo, ...o.xo }, false);
      else otras[o.id] = aqui(o.clave, { ...opCalculo, ...o.xo });
    }
  }
  if (ruta === undefined && !calculando) ruta = aqui(clave, opCalculo);
  const fallo = !ruta && fallidas.has(clave);
  const bloques = (ruta?.items || []).filter(x => x.tipo === 'etapa' && !x.traslado);
  // -1 = todos cerrados.
  const sel = Math.min(op.sel ?? 0, Math.max(0, bloques.length - 1));

  // Si el plan pintado es este mismo y sólo cambia el tramo abierto, se
  // cambia el tramo y nada más. Rehacerlo entero (lista, mapa SVG y lámina
  // del relieve) entre plegar un tramo y desplegar otro hacía saltar fotogramas.
  const pintada = `${clave}|${op.lamina}|${otrasAlt.map(o => (otras[o.id] ? o.id : '')).join('')}`;
  const lineaPintada = cont.querySelector('.rt-linea');
  if (!calculando && ruta && lineaPintada && cont.dataset.pintada === pintada) {
    for (const el of cont.querySelectorAll('.rt-bloque, .rt-capa, .rt-marca')) {
      const n = Number(el.dataset.n ?? el.querySelector('.rt-bloque__cab')?.dataset.k);
      el.classList.toggle('is-sel', n === sel);
      const cab = el.querySelector(':scope > .rt-bloque__cab');
      if (cab) cab.setAttribute('aria-expanded', String(n === sel));
      // El cuerpo plegado se quedó a altura 0 hasta ahora («forwards»).
      const cuerpo = el.querySelector(':scope > .rt-bloque__cuerpo');
      if (cuerpo && n !== sel) { cuerpo.getAnimations().forEach(a => a.cancel()); cuerpo.style.overflow = ''; }
    }
    enlazaLinea(lineaPintada, op);
    if (despliegaAlPintar) {
      despliegaAlPintar = false;
      animaCuerpo(lineaPintada.querySelector('.rt-bloque.is-sel .rt-bloque__cuerpo'), true);
    }
    return;
  }

  const seg = (grupo, lista, activo, attr) => `<div class="pv-seg" role="group" aria-label="${grupo}">
    ${lista.map(x => `<button type="button" data-${attr}="${x.id}" aria-pressed="${x.id === activo}">${esc(x.etq)}</button>`).join('')}</div>`;
  const r = ruta?.resumen;
  const ahora = partes(doc.horas[op.iAhora]);
  const desdeDefecto = ahora.fecha === fecha ? Math.max(ABRE, Math.ceil((ahora.hora * 60) / 15) * 15) : ABRE;
  // Hoy no se empieza antes de ahora, aunque el enlace diga otra hora: lo
  // que se enseña es lo que se calcula (calculaRuta hace lo mismo).
  const desde = Math.max(desdeDefecto, x.desdeMin ?? 0);
  // La hora de acabar y la duración son la misma cosa: se guarda la duración.
  const hasta = x.durMin != null ? Math.min(CIERRA, desde + x.durMin) : CIERRA;
  const nombre = id => NOMBRE_SECTOR[id] || id;
  // Horas de cuarto en cuarto, en listas: no admiten una hora fuera del
  // horario y avisan del cambio una sola vez (el campo de hora del navegador
  // avisaba a media escritura y el repintado se llevaba el foco).
  const cuartos = (a, b, valor) => {
    const l = [];
    for (let m = a; m <= b; m += 15) l.push(m);
    if (!l.includes(valor)) l.push(valor);
    return l.sort((p, q) => p - q).map(m => `<option value="${m}"${m === valor ? ' selected' : ''}>${hhmm(m)}</option>`).join('');
  };
  const ULTIMO_INICIO = 16 * 60;
  const nivelElegido = NIVELES_ESQUI.find(n => n.id === op.nivel) || NIVELES_ESQUI[1];
  const entradaElegida = ENTRADAS.find(e => e.id === op.inicio) || ENTRADAS[0];
  const elegido = [`${nivelElegido.etq}, desde ${entradaElegida.etq}, de ${hhmm(desde)} a ${hhmm(hasta)}`,
    x.sinNegras && 'sin negras', x.soloPisadas && 'sólo pistas pisadas', x.sinComida && 'sin pausa para comer',
    x.zonas.length && `prefiero ${x.zonas.map(nombre).join(' y ')}`].filter(Boolean).join(', ');

  // Primero lo que elige la persona, en un formulario de una fila por
  // pregunta (etiqueta a la izquierda, todo alineado); después, el plan.
  const fila = (etq, cuerpo, ayuda = '') => `<div class="rt-fila"><span class="rt-fila__etq">${etq}</span>
    <div class="rt-fila__campo">${cuerpo}${ayuda ? `<small class="rt-ayuda">${esc(ayuda)}</small>` : ''}</div></div>`;
  const cabecera = `<div class="rt-cabecera">
    <section class="rt-config rt-controles${configAbierta ? ' is-abierta' : ''}" aria-label="Elige tu día">
      ${fila('Día', pestanasDia('ruta', dias, fecha))}
      <div class="rt-elegido">
        <p class="rt-elegido__t">${esc(elegido)}</p>
        <button type="button" class="rt-elegido__b" data-config="1" aria-expanded="${configAbierta}" aria-controls="rtOpciones">${configAbierta ? 'Ocultar' : 'Cambiar'}</button>
      </div>
      <div class="rt-opciones" id="rtOpciones">
      ${fila('Nivel', seg('Nivel', NIVELES_ESQUI, op.nivel, 'nivel'), MOVILIDAD[op.nivel] || '')}
      ${fila('Salgo de', seg('Punto de partida', ENTRADAS.map(e => (pt?.entradasCerradas.includes(e.id) ? { ...e, etq: `${e.etq} (cerrado)` } : e)), op.inicio, 'inicio'))}
      ${fila('Horario', `<div class="rt-horario">
          <label class="rt-campo">Empiezo a las
            <select id="rtDesde">${cuartos(Math.min(desdeDefecto, ULTIMO_INICIO), ULTIMO_INICIO, desde)}</select></label>
          <label class="rt-campo">Acabo a las
            <select id="rtHasta">${cuartos(Math.min(desde + 30, CIERRA), CIERRA, hasta)}</select></label>
          <label class="rt-campo">O esquío durante
            <select id="rtDur">${[[120, '2 h'], [180, '3 h'], [240, '4 h'], [300, '5 h'], ['', 'Hasta el cierre']].map(([v, t]) =>
              `<option value="${v}"${String(x.durMin ?? '') === String(v) ? ' selected' : ''}>${t}</option>`).join('')}
              ${x.durMin != null && ![120, 180, 240, 300].includes(x.durMin) ? `<option value="${x.durMin}" selected>${hhmm(x.durMin).replace(':00', ' h').replace(':', ' h ')}</option>` : ''}</select></label>
        </div>`)}
      ${fila('Preferencias', `<div class="rt-chips">
          <label class="rt-check"><input type="checkbox" id="rtNegras"${x.sinNegras ? ' checked' : ''}> Evitar pistas negras</label>
          <label class="rt-check"><input type="checkbox" id="rtPisadas"${x.soloPisadas ? ' checked' : ''}${pt?.pisado && !cerrada ? '' : ' disabled'}
            aria-describedby="rtPisadasAyuda"> Sólo pistas pisadas</label>
          <label class="rt-check"><input type="checkbox" id="rtComida"${x.sinComida ? ' checked' : ''}> Sin pausa para comer</label>
          <fieldset class="rt-zonas"><legend>Prefiero</legend>${ORDEN.map(id =>
            `<label class="rt-check"><input type="checkbox" data-zona="${id}"${x.zonas.includes(id) ? ' checked' : ''}> ${nombre(id)}</label>`).join('')}</fieldset>
        </div><small class="rt-ayuda" id="rtPisadasAyuda">${esc(pt?.pisado && !cerrada
          ? `Pistas pisadas según ${pt.demo ? 'el parte de demostración' : `el parte de Baqueira de las ${pt.hora}`}.${op.soloPisadas == null && op.nivel === 'debutante' ? ' Para principiantes va marcado de entrada.' : ''}`
          : op.estadoParte?.estado === 'ok'
            // Aramón: COTA lee su parte, pero no dice pista a pista qué está pisado.
            ? 'El parte de la estación no dice qué pistas están pisadas, así que el plan no puede elegirlas.'
            : `Qué pistas están pisadas lo dice el parte de la estación${op.parte ? ' de ese día' : ', que COTA aún no lee'}: sin él, el plan no puede elegirlas.`)}</small>`)}
      </div>
    </section>
    <header class="mu-cap rt-res">
      <p class="mu-cap__kick">${esperando
        ? (temporada ? `<span class="mu-natur mu-natur--obs">${porParte?.cerrada ? 'Parte' : 'Calendario'}</span> Sin plan por ahora`
          : cerrada ? `<span class="mu-natur mu-natur--obs">${pt.demo ? 'Demo' : 'Parte'}</span> Sin plan por ahora`
          : '<span class="mu-natur mu-natur--obs">Observado</span> Sin plan por ahora')
        : '<span class="mu-natur mu-natur--est">Estimado</span> Propuesta COTA'}</p>
      <h2 class="mu-cap__tit">${esperando ? esc(tituloEspera(cerrada, suelo, pt, temporada))
        : calculando ? 'Calculando el plan…' : esc(ruta?.titular || (fallo ? 'No se ha podido calcular el plan' : 'Sin plan para este día'))}</h2>
    </header></div>`;

  // Las dos alternativas, con objetivos distintos.
  const ALT = { A: 'Plan A: según nieve y tiempo', B: 'Plan B: más kilómetros y sectores',
                C: 'Plan C: con itinerarios' };
  const resumenAlt = (rr, id) => {
    if (!rr?.resumen) return rr ? 'sin plan' : 'calculando…';
    const it = rr.itinerarios;
    if (id === 'C' && it && !it.aptos) return `Hoy no: ${it.motivo}.`;
    if (id === 'C' && it && !it.usados.length) return 'Itinerarios en condiciones, pero no mejoran el plan por pistas.';
    return `${id === 'C' && it ? `${it.usados.join(', ')}. ` : ''}${rr.resumen.orden.map(nombre).join(' → ') || '—'}. ${rr.resumen.puntos != null ? `Nota ${rr.resumen.puntos} de 100, ` : ''}${dec1(rr.resumen.km)} km, ${rr.resumen.subidas} subidas`;
  };
  const alternativas = `<div class="rt-alt${altIds.length > 2 ? ' rt-alt--3' : ''}" role="group" aria-label="Alternativa">${altIds.map(id => {
    const rr = id === x.objetivo ? ruta : otras[id];
    return `<button type="button" class="rt-alt__b" data-objetivo="${id}" aria-pressed="${id === x.objetivo}">
      <b>${ALT[id]}</b><small>${esc(resumenAlt(rr, id))}</small></button>`;
  }).join('')}</div>`;
  // Con itinerarios en el plan, lo que hay que saber antes de meterse.
  const it = x.objetivo === 'C' ? ruta?.itinerarios : null;
  const avisoIt = !it ? '' : `<p class="rt-aviso"><b>Itinerarios.</b> ${it.aptos
    ? `En condiciones según COTA ${it.horas.length ? `de ${it.horas[0]} a ${it.horas.at(-1) + 1} h` : ''}: nieve nueva suelta (unos ${ruta.regimen.cm} cm) y sin viento fuerte, niebla ni lluvia.`
    : `Hoy no entran en el plan: ${esc(it.motivo)}.`}
    No se pisan ni se garantizan: sólo se bajan si la estación los abre ese día (míralo en el parte) y con el boletín de aludes
    (<a href="https://lauegi.report/" target="_blank" rel="noopener">Lauegi</a> o <a href="https://bpa.icgc.cat/" target="_blank" rel="noopener">ICGC</a>).</p>`;

  // Cambios del tiempo en la estación dentro de las horas del plan.
  const cambios = [];
  if (r) {
    let antes = null;
    for (let i = 0; i < doc.horas.length; i++) {
      const p = partes(doc.horas[i]);
      if (p.fecha !== fecha || p.hora * 60 < r.desde - 59 || p.hora * 60 > r.hasta) continue;
      const v = valoraEstacion(normaliza(doc, i));
      if (antes && v.nivel !== antes.nivel) cambios.push(`a las ${p.hora} h, ${v.nivel > antes.nivel ? 'peor' : v.motivo ? 'algo mejor' : 'mejor'}: ${v.motivo || 'buen tiempo para esquiar'}`);
      antes = v;
    }
  }
  // Lo que se gana y se cede frente a las otras alternativas, con cifras; y
  // de qué depende que el plan siga siendo el bueno.
  const frente = [];
  if (r) for (const id of altIds) {
    const o = id === x.objetivo ? null : otras[id]?.resumen;
    if (!o || r.puntos == null || o.puntos == null) continue;
    const dp = r.puntos - o.puntos, dk = r.km - o.km, dm = (r.hasta - r.desde) - (o.hasta - o.desde);
    // Menos de 3 puntos, 3 km y 20 minutos: es el mismo plan con otro nombre.
    if (Math.abs(dp) < 3 && Math.abs(dk) < 3 && Math.abs(dm) < 20) { frente.push(`Plan ${id}: prácticamente el mismo recorrido`); continue; }
    const trozos = [];
    if (Math.abs(dp) >= 3) trozos.push(`${Math.abs(dp)} puntos ${dp > 0 ? 'más' : 'menos'} de nota`);
    if (Math.abs(dk) >= 3) trozos.push(`${dec1(Math.abs(dk))} km ${dk > 0 ? 'más' : 'menos'}`);
    if (Math.abs(dm) >= 20) trozos.push(`${duracion(Math.abs(dm))} ${dm > 0 ? 'más' : 'menos'} de jornada`);
    frente.push(`Frente al plan ${id}: ${trozos.join(', ')}`);
  }
  const depende = [];
  if (r?.flojo && r.puntos != null && r.flojo.puntos < r.puntos - 10) depende.push(`Lo más flojo: ${nombre(r.flojo.sector)} hacia las ${r.flojo.hora} h (${r.flojo.motivo}, ${r.flojo.puntos} de 100)`);
  if (r?.dudosas?.length) depende.push(`Los modelos discrepan ${r.dudosas.length === 1 ? `a las ${r.dudosas[0]} h` : `de ${r.dudosas[0]} a ${r.dudosas.at(-1) + 1} h`}: esa parte puede cambiar con la próxima previsión`);
  if (r && !depende.length) depende.push('Los modelos coinciden en el tiempo de esas horas. El plan sólo cambiará si cambia la próxima previsión (sale cada 6 h)');
  const porques = bloques.filter(e => !e.traslado && e.porque).slice(0, 3)
    .map(e => `<li><b>${esc(nombre(e.sector))}</b>, ${hhmm(e.desde)}–${hhmm(e.hasta)}: ${e.porque}</li>`).join('');
  // La jornada acaba al llegar al coche, no en la última bajada.
  const finPlan = ruta?.items?.find(i => i.tipo === 'fin');
  const tarjeta = !r ? '' : `<section class="rt-tarjeta" aria-label="Recorrido propuesto">
      <p class="rt-tarjeta__orden">${r.orden.map(id => `<b>${esc(nombre(id))}</b>`).join('<span aria-hidden="true"> → </span>')}</p>
      <dl class="rt-tarjeta__datos">
        <div><dt>Horario (aprox.)</dt><dd>${hhmm(r.desde)}–${hhmm(r.hasta + (finPlan?.min || 0))}</dd></div>
        <div><dt>Bajando</dt><dd>${dec1(r.km)} km en ${duracion(r.minEsqui)}</dd></div>
        ${r.puntos != null ? `<div><dt>Nota de las condiciones</dt><dd>${r.puntos} de 100</dd></div>` : ''}
        <div><dt>Subidas</dt><dd>${r.subidas}${r.minRemonte ? `, ${duracion(r.minRemonte + r.minCola)}` : ''}</dd></div>
        <div><dt>Pistas distintas</dt><dd>${r.distintas}</dd></div>
      </dl>
      <div class="rt-tarjeta__porque">
        ${porques ? `<div><h3 class="rt-sub">Por qué este orden</h3><ul class="rt-porque">${porques}</ul></div>` : ''}
        <div><h3 class="rt-sub">Cambios previstos durante la jornada</h3>
          <p class="rt-nota-c">${cambios.length ? esc(`${cambios.join('; ')}.`.replace(/^a/, 'A')) : 'El tiempo no cambia lo bastante para notarlo durante el plan.'}</p></div>
        <div><h3 class="rt-sub">Frente a las otras alternativas</h3>
          <p class="rt-nota-c">${frente.length ? esc(frente.join('. ')) + '.' : 'Calculando las otras alternativas…'}</p></div>
        <div><h3 class="rt-sub">De qué depende</h3>
          <p class="rt-nota-c">${esc(depende.join('. '))}.</p></div>
      </div>
      <p class="rt-aviso">${esc(avisoParte(op.parte, pt, x.soloPisadas))}${!op.parte && doc.nieve_suelo?.parte_url
        ? ` <a href="${esc(doc.nieve_suelo.parte_url)}" target="_blank" rel="noopener">Mira qué está abierto en el parte de la estación</a>.` : ''}</p>
      ${avisoIt}
      ${op.alCompartir ? `<p class="rt-acciones"><button type="button" class="rt-ver" data-compartir="1">Compartir este plan</button>
        <span class="rt-compartido" role="status"></span></p>` : ''}
    </section>`;
  // Los límites y el criterio, juntos al final, después del recorrido.
  const saber = `
      <h3 class="rt-sub">Lo que el plan no sabe</h3>
      <ul class="rt-limites">
        <li>Recorrido sobre la red de pistas, remontes y enlaces de OpenStreetMap, que no es un mapa oficial de la estación.</li>
        <li>Horas, subidas y bajadas estimadas; colas ${op.afluencia ? 'medidas' : 'estimadas, sin datos de afluencia'}; estado de la nieve estimado, sin comprobar en la pista.</li>
        ${ESTACION_PLAN[estacionPlan].aviso ? `<li>${esc(ESTACION_PLAN[estacionPlan].aviso)}</li>` : ''}
        <li>No usa tu ubicación: para rehacerlo desde otro sitio u otra hora, cámbialos arriba. Se rehace solo cuando llega una previsión nueva (cada 6 h)${op.parte ? ' o un parte nuevo de la estación' : '; los cierres de pistas y remontes y lo que está pisado no, porque COTA no tiene el parte'}.</li>
      </ul>`;

  const controles = () => {
    cont.querySelector('.rt-controles').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.config) {
        // Plegar y desplegar no cambia el plan: no se repinta nada.
        configAbierta = !configAbierta;
        b.closest('.rt-config').classList.toggle('is-abierta', configAbierta);
        b.setAttribute('aria-expanded', String(configAbierta));
        b.textContent = configAbierta ? 'Ocultar' : 'Cambiar';
      } else if (b.dataset.fecha) op.alCambiar({ fecha: b.dataset.fecha, sel: 0 });
      else if (b.dataset.inicio) op.alCambiar({ inicio: b.dataset.inicio, sel: 0 });
      else if (b.dataset.nivel) op.alCambiar({ nivel: b.dataset.nivel, sel: 0 });
    };
    cont.querySelector('#rtDesde').onchange = e => op.alCambiar({ desdeMin: Number(e.target.value), sel: 0 });
    cont.querySelector('#rtHasta').onchange = e => {
      const fin = Number(e.target.value);
      op.alCambiar({ durMin: fin >= CIERRA ? null : Math.max(30, fin - desde), sel: 0 });
    };
    cont.querySelector('#rtComida').onchange = e => op.alCambiar({ sinComida: e.target.checked, sel: 0 });
    cont.querySelector('#rtDur').onchange = e => op.alCambiar({ durMin: e.target.value ? Number(e.target.value) : null, sel: 0 });
    cont.querySelector('#rtNegras').onchange = e => op.alCambiar({ sinNegras: e.target.checked, sel: 0 });
    cont.querySelector('#rtPisadas').onchange = e => op.alCambiar({ soloPisadas: e.target.checked, sel: 0 });
    cont.querySelector('.rt-zonas').onchange = () => op.alCambiar({
      zonas: [...cont.querySelectorAll('.rt-zonas input:checked')].map(i => i.dataset.zona), sel: 0 });
    const alt = cont.querySelector('.rt-alt');
    if (alt) alt.onclick = e => {
      const b = e.target.closest('button[data-objetivo]');
      if (b) op.alCambiar({ objetivo: b.dataset.objetivo, sel: 0 });
    };
    const rec = cont.querySelector('[data-recalcula]');
    if (rec) rec.onclick = () => op.alCambiar({ recalcula: true });
    const comp = cont.querySelector('[data-compartir]');
    if (comp) comp.onclick = () => op.alCompartir({ fecha, desdeMin: r?.desde ?? desde,
      aviso: t => { const el = cont.querySelector('.rt-compartido'); if (el) el.textContent = t; } });
    // Las marcas del mapa abren su etapa, como su fila de la lista.
    const mapaEl = cont.querySelector('.rt-mapa');
    if (mapaEl) mapaEl.onclick = e => {
      const m = e.target.closest('.rt-marca');
      if (m && !m.classList.contains('is-sel')) cont.querySelector(`.rt-bloque__cab[data-k="${m.dataset.n}"]`)?.click();
    };
  };

  const foco = focoDe(cont);
  if (esperando) {
    // El primer día de la previsión con la estación abierta y nieve
    // suficiente, si lo hay.
    const conNieve = dias.find(d => d.fecha > fecha && !estadoPorParte(op.estadoParte, d.fecha)?.cerrada
      && (estadoPorParte(op.estadoParte, d.fecha)?.abierta || !cerradaPorTemporada(d.fecha)) && sueloDe(d.fecha).estado === 'hay');
    cont.classList.remove('rt-calculando');
    cont.innerHTML = `${cabecera}
      <div role="tabpanel" id="ruta-panel" aria-labelledby="ruta-dia-${fecha}" class="rt-espera">
        <p class="pv-nota">${esc(notaEspera(cerrada, suelo, pt, dias.find(d => d.fecha === fecha), temporada))}</p>
        ${conNieve ? `<p class="pv-nota">${temporada ? `${mayuscula(conNieve.largo)} ya abre y hay nieve acumulada para esquiar.`
            : `Con la nieve prevista, ${esc(conNieve.largo)} podría haber suficiente.`}</p>
          <p class="rt-acciones"><button type="button" class="rt-ver" data-otrodia="${conNieve.fecha}">Ver el plan ${esc(conNieve.largo.startsWith('el ') ? `del ${conNieve.largo.slice(3)}` : `de ${conNieve.largo}`)}</button></p>` : ''}
      </div>`;
    controles();
    cont.querySelector('[data-otrodia]')?.addEventListener('click', e => op.alCambiar({ fecha: e.currentTarget.dataset.otrodia, sel: 0 }));
    devuelveFoco(cont, foco);
    cont.dataset.pintada = '';
    return;
  }
  // Mientras llega el plan nuevo, el anterior se queda donde está, atenuado:
  // vaciar la sección haría saltar la página entera.
  if (calculando) {
    const panel = cont.querySelector('#ruta-panel');
    const cab = cont.querySelector('.rt-cabecera');
    if (panel && cab) {
      panel.setAttribute('aria-busy', 'true');
      // Los controles, ya con lo elegido (la hora, la duración…): si no,
      // enseñarían lo de antes hasta que llegue el plan nuevo.
      cab.outerHTML = cabecera;
    } else {
      cont.innerHTML = `${cabecera}<div role="tabpanel" id="ruta-panel" aria-labelledby="ruta-dia-${fecha}" aria-busy="true"
        class="rt-espera"><p class="pv-nota">Calculando el plan del día…</p></div>`;
    }
    cont.classList.add('rt-calculando');
    controles();
    devuelveFoco(cont, foco);
    return;
  }
  const vieneDeEspera = cont.classList.contains('rt-calculando');
  cont.classList.remove('rt-calculando');

  // Primero la tarjeta del recorrido, después el detalle cronológico con el
  // mapa al lado (encima en el teléfono) y, al final, los límites: todo a la vista.
  const mapaHtml = bloques.length ? `<div class="rt-mapa-wrap">${mapa(pano, sol, ruta, sel, op.lamina)}
      <p class="rt-mapa__nota">El recorrido de la alternativa elegida: P es donde empiezas; cada número, una etapa
        con sus remontes y bajadas; en discontinua, traslados y vuelta. Trazado de OpenStreetMap: no confirma que esté abierto.</p></div>` : '';
  cont.innerHTML = `${cabecera}
    <div role="tabpanel" id="ruta-panel" aria-labelledby="ruta-dia-${fecha}"${vieneDeEspera ? ' class="rt-aparece"' : ''}>
    ${alternativas}
    ${bloques.length ? tarjeta
      : fallo ? `<p class="pv-nota">El cálculo ha fallado con estos datos. Prueba otro día u otro punto de partida.</p>
        <p class="rt-acciones"><button type="button" class="rt-ver" data-recalcula="1">Volver a calcular</button></p>`
      : ruta?.titular ? '' : '<p class="pv-nota">No hay pistas de este nivel con datos para este día.</p>'}
    ${bloques.length ? `<div class="rt-cuerpo">
      ${mapaHtml}
      <ol class="rt-linea">${ruta.items.map(x => itemHtml(x, sel)).join('')}</ol>
    </div>
    <section class="rt-saber" aria-label="Lo que el plan no sabe">${saber}
    <details class="pv-comoleer rt-criterio"><summary>Cómo se calcula el plan</summary>
    <p class="pv-nota">Criterio COTA, sin validar contra observación. El estado de la nieve se estima con un balance de
      energía en su superficie, hora a hora desde la medianoche: el sol que recibe cada ladera (relieve real del MDT05,
      con la sombra de los picos y las nubes previstas descontadas según lo medido en la XEMA), el frío que irradia la
      nieve hacia el cielo de noche, la temperatura a su altitud y el viento. Así se sabe si la nieve rehiela por la noche
      y cuánto la ablanda el sol después; y con viento:
      tras una nevada, rachas de ${TRANSPORTE_RACHA} km/h o más barren las caras expuestas por encima de
      ${EXPUESTA_DESDE_M.toLocaleString('es-ES')} m y acumulan la nieve detrás. Nadie repite más de ${REPITE} veces la
      misma pista o el mismo remonte salvo con condiciones excepcionales. Tiempos: subida por la longitud y el tipo de
      remonte; bajada a ${NIVELES_ESQUI.map(n => `${Math.round(n.velocidad * 3.6)} km/h`).join(', ')} de media según el nivel;
      colas ${op.afluencia ? 'medidas' : 'estimadas (todavía no se mide la afluencia)'}. Horario supuesto de 9:00 a 16:30; la pausa para comer, de una hora desde las 13:15, sólo en jornadas de cuatro horas o más.
      Primero la nieve sin transformar (polvo y nieve fría); la transformada va detrás, y la derretida o rehelada se
      evita. Después, lo que apetece a tu nivel: el avanzado hace el día en rojas y negras y usa las azules para
      cruzar; el intermedio, en azules y rojas; y para todos cuentan el desnivel y la pendiente, no los caminos llanos.
      Plan B: cuenta la distancia bajada y premia pisar más sectores; sólo evita las horas con tiempo complicado.
      Plan C (avanzado): como el A, y con los itinerarios sólo a las horas con ${ITINERARIO_CM} cm o más de nieve nueva
      suelta y buen tiempo.
      Las acumulaciones de viento fuera de pista son terreno de aludes: consulta el boletín.</p></details>
    <p class="rt-acciones"><button type="button" class="pv-ir__btn" data-recalcula="1">Recalcular con la previsión actual</button></p>
    </section>` : ''}
    </div>`;

  controles();
  devuelveFoco(cont, foco);
  const wa = trabajador(doc, pano, sol);
  if (wa) adelanta(wa, doc, dias, fecha, op);
  const linea = cont.querySelector('.rt-linea');
  cont.dataset.pintada = linea ? pintada : '';
  if (despliegaAlPintar) {
    despliegaAlPintar = false;
    animaCuerpo(linea?.querySelector('.rt-bloque.is-sel .rt-bloque__cuerpo'), true);
  }
  if (linea) enlazaLinea(linea, op);
}

const dec1 = v => (v == null ? '—' : v.toFixed(v < 10 ? 1 : 0).replace('.', ','));

/** Clics en la lista del plan. El tramo abierto se lee de la página: con el
 *  camino rápido de pintaRuta la lista no se rehace al cambiar de tramo. */
function enlazaLinea(linea, op) {
  linea.onclick = e => {
    const ver = e.target.closest('.rt-ver');
    if (ver) { op.alVerHora(Number(ver.dataset.i)); return; }
    const cab = e.target.closest('.rt-bloque__cab');
    if (!cab || plegando) return;
    // Pulsar el tramo abierto lo cierra (-1: ninguno abierto), sea cual sea.
    const k = Number(cab.dataset.k);
    const abierta = linea.querySelector('.rt-bloque.is-sel');
    const sel = abierta ? Number(abierta.querySelector('.rt-bloque__cab').dataset.k) : -1;
    plegando = true;
    animaCuerpo(abierta?.querySelector('.rt-bloque__cuerpo'), false, cab).then(() => {
      plegando = false;
      despliegaAlPintar = k !== sel;
      op.alCambiar({ sel: k === sel ? -1 : k });
    });
  };
}
