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
 * la estación innivada y todo abierto: el estado real necesita el parte.
 */

import { posicionSolar } from './meteo.js';
import { instanteDe } from './datos.js';
import { partes, valoraCota, diasDisponibles, NIVELES, DIA_ESQUI } from './prevision.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RAD = Math.PI / 180;

/* ------------------------------------------------------------ parámetros */

// Orden de los sectores sobre el terreno, de oeste a este.
export const ORDEN = ['beret', 'baciver', 'baqueira', 'bonaigua'];
const NOMBRE_SECTOR = { beret: 'Beret', baciver: 'Baciver', baqueira: 'Baqueira', bonaigua: 'Bonaigua' };

// Dónde se aparca y qué remonte se coge al llegar.
export const ENTRADAS = [
  { id: 'baqueira', etq: 'Baqueira 1500', remonte: 'TC Baqueira I' },
  { id: 'beret', etq: 'Beret 1850', remonte: 'TSD Dera Reina' },
  { id: 'bonaigua', etq: 'Bonaigua', remonte: 'TSD Bonaigua' },
];

/* Cada nivel esquía unas pistas y se mueve de una manera:
 *   · el debutante no sale de su sector y no le importa repetir,
 *   · el intermedio cambia de sector cuando compensa, y a las tres horas en
 *     el mismo remonte empieza a apetecerle otro,
 *   · el experto va a todas partes: le compensa pisar los cuatro sectores.
 * `hora` es lo que cuesta, en puntos de nota, una hora de desplazamiento;
 * `sector`, lo que cuesta además cruzar a un sector vecino; `quieto`, lo que
 * resta cada hora de más en el mismo remonte a partir de `desde`; `explora`,
 * el premio por cada sector nuevo que se pisa en el día. */
export const NIVELES_ESQUI = [
  { id: 'debutante', etq: 'Debutante', dif: ['novice', 'easy'],
    mov: { hora: 3, sector: Infinity, quieto: 0, desde: 9, vertMin: 4, explora: 0 } },
  { id: 'intermedio', etq: 'Intermedio', dif: ['novice', 'easy', 'intermediate'],
    mov: { hora: 1.5, sector: 0.3, quieto: 0.2, desde: 3, vertMin: 100, explora: 0.3 } },
  { id: 'experto', etq: 'Experto', dif: ['easy', 'intermediate', 'advanced', 'expert', 'freeride'],
    mov: { hora: 1, sector: 0, quieto: 0.25, desde: 3, vertMin: 100, explora: 0.7 } },
];

const CARAS = ['norte', 'este', 'sur', 'oeste'];
const cara = ori => CARAS[Math.floor((((ori % 360) + 360 + 45) % 360) / 90)];
const RUMBO = ['norte', 'nordeste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const rumbo = d => RUMBO[Math.round(d / 45) % 8];

// Energía solar directa acumulada en la ladera desde que sale el sol, en
// kWh/m². Una cara al sol recibe ~0,6–0,8 kWh/m² por hora en temporada.
// Nieve primavera: hace falta un rato de sol para que la costra se ablande
// (0,4 ≈ media hora larga) y a partir de unas dos horas y media seguidas,
// con aire templado, se vuelve pesada. Convención COTA.
const ABLANDA_KWH = 0.4;
const PESADA_KWH = 1.8;

// Viento que mueve la nieve recién caída. Con rachas de 50 km/h o viento
// medio de 30 la nieve suelta se transporta: se la lleva de las caras que dan
// al viento (barlovento) y la deja en las de detrás (sotavento). Por encima
// de 2.100 m y fuera del bosque, que es donde el viento pega. Convención COTA.
const TRANSPORTE_RACHA = 50;
const TRANSPORTE_MEDIO = 30;
const EXPUESTA_DESDE_M = 2100;

const ESTADOS = {
  punto: { etq: 'En su punto', nota: 3, clase: 'buena' },
  polvo: { etq: 'Polvo', nota: 3, clase: 'buena' },
  acumulada: { etq: 'Polvo acumulado por el viento', nota: 2.8, clase: 'buena' },
  fria: { etq: 'Fría, buen agarre', nota: 2.4, clase: 'buena' },
  blanda: { etq: 'Blanda', nota: 2, clase: 'regular' },
  irregular: { etq: 'Polvo irregular, con zonas barridas', nota: 1.8, clase: 'regular' },
  apelmazada: { etq: 'Nieve nueva apelmazada', nota: 1.6, clase: 'regular' },
  venteada: { etq: 'Venteada: barrida por el viento', nota: 1.1, clase: 'mala' },
  dura: { etq: 'Dura', nota: 1, clase: 'mala' },
  pesada: { etq: 'Pesada', nota: 1, clase: 'mala' },
};
const POR_TIEMPO = [1, 0.55, 0.15];        // buena, regular, mala

/* ---------------------------------------------------------------- sol */

function horizonte(hz, az) {
  const n = hz.length, pos = (az / 360) * n;
  const i0 = Math.floor(pos) % n, i1 = (i0 + 1) % n, f = pos - Math.floor(pos);
  return hz[i0] * (1 - f) + hz[i1] * f;
}

/** Sol directo sobre un punto de la pista (W/m²), con sombra de relieve
 *  y nubosidad. 0 si el sol está tapado o la ladera mira al otro lado. */
function solDirecto(m, fecha, nubosidad) {
  const s = posicionSolar(fecha, m.lat, m.lon);
  if (s.altitud <= 0 || s.altitud <= horizonte(m.hz, s.azimut)) return 0;
  const a = s.altitud * RAD, p = m.pend * RAD;
  const inc = Math.sin(a) * Math.cos(p) + Math.cos(a) * Math.sin(p) * Math.cos((s.azimut - m.ori) * RAD);
  if (inc <= 0) return 0;
  // Meinel con la transparencia calibrada en Bonaigua (solar.py)
  const masa = 1 / Math.max(0.05, Math.sin(a));
  const claro = 1361 * Math.pow(0.76, Math.pow(masa, 0.678));
  const nubes = 1 - Math.min(0.92, Math.pow((nubosidad ?? 0) / 100, 1.3));
  return claro * inc * nubes;
}

/** Primera y última hora con sol en la parte alta de la pista, cada 10 min,
 *  con cielo despejado: es una propiedad del terreno y de la fecha. */
function horasDeSol(p, fecha) {
  const m = p.muestras[0];
  let entra = null, sale = null;
  for (let min = 6 * 60; min <= 20 * 60; min += 10) {
    const t = instanteDe(`${fecha}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);
    if (solDirecto(m, t, 0) > 50) { if (entra == null) entra = min; sale = min; }
  }
  return { entra, sale };
}

const hhmm = min => (min == null ? '—' : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`);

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
 *  parte media (niebla, precipitación). */
function tiempoEnPista(sec, p) {
  const a = valoraCota(cercana(sec, p.z_alta));
  const m = valoraCota(cercana(sec, (p.z_alta + p.z_baja) / 2));
  return a.nivel >= m.nivel ? a : m;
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

function estadoNieve(reg, p, energia, t) {
  const v = reg.viento[p.sector];
  const expuesta = p.z_alta >= EXPUESTA_DESDE_M && (p.bosque ?? 0) < 0.3;
  if (reg.id === 'nueva') {
    if (v?.transporte && expuesta && v.de != null) {
      const f = frente(p.orientacion, v.de);
      if (f < 60) return 'venteada';
      if (f > 120) return energia >= 0.8 && (t ?? 0) > -2 ? 'apelmazada' : 'acumulada';
      return 'irregular';
    }
    if (energia >= 0.8 && (t ?? 0) > -2) return 'apelmazada';
    return 'polvo';
  }
  if (reg.id === 'fria') {
    // Sin nieve nueva, un vendaval deja las caras expuestas duras y pulidas.
    if (v && v.racha >= 60 && expuesta && v.de != null && frente(p.orientacion, v.de) < 60) return 'venteada';
    return 'fria';
  }
  // primavera
  if ((t ?? 0) >= 9) return 'pesada';
  if (energia < ABLANDA_KWH) return (t ?? 0) < 2 ? 'dura' : 'blanda';
  if (energia < PESADA_KWH) return 'punto';
  return (t ?? 0) > 2 ? 'pesada' : 'punto';
}

/* ------------------------------------------------------------- el grafo */

// Tiempos aproximados. Un telesilla sube ~1 m de desnivel por segundo con
// la subida y la bajada del asiento; se baja a ~18 km/h contando paradas.
const minSubida = r => 2 + Math.max(0, r.z_cima - r.z_base) / 70;
const minBajada = t => 1 + (t.largo_m || 0) / 300;

const metros = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(42.7 * RAD));

function grafoDe(sol) {
  // A pie: bases y llegadas a menos de 200 m y 40 m de desnivel son el mismo
  // núcleo (Baqueira 1800, Pla de Beret): se pasa de una a otra andando.
  const andando = new Map();
  const R = sol.remontes;
  for (const a of R) for (const b of R) {
    if (a.id === b.id) continue;
    if (metros(a.base, b.base) <= 200 && Math.abs(a.z_base - b.z_base) <= 40) (andando.get(`b${a.id}`) || andando.set(`b${a.id}`, []).get(`b${a.id}`)).push(`b${b.id}`);
    if (metros(a.base, b.cima) <= 200 && Math.abs(a.z_base - b.z_cima) <= 40) (andando.get(`b${a.id}`) || andando.set(`b${a.id}`, []).get(`b${a.id}`)).push(`c${b.id}`);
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
      vecinos.push([`c${id}`, minSubida(g.remonte[id])]);
      for (const o of g.andando.get(n) || []) vecinos.push([o, 3]);
    } else if (n[0] === 'c') {
      for (const t of g.salen.get(id) || []) if (permitido(g.tramo[t])) vecinos.push([`t${t}`, 0]);
      // En telecabina también se baja: es como baja el debutante de 1800 a 1500.
      if (g.remonte[id].tipo === 'gondola') vecinos.push([`b${id}`, minSubida(g.remonte[id])]);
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

/** Vueltas en un remonte: subir y bajar por pistas que vuelven a su base. */
function vueltas(g, r, permitido, max = 10) {
  const fuera = [];
  const visita = (t, camino, prof) => {
    if (fuera.length >= max || prof > 5) return;
    const tr = g.tramo[t];
    const c = [...camino, t];
    if (tr.llega.includes(r)) fuera.push(c);
    for (const o of tr.sigue) if (!c.includes(o) && permitido(g.tramo[o])) visita(o, c, prof + 1);
  };
  for (const t of g.salen.get(r) || []) if (permitido(g.tramo[t])) visita(t, [], 0);
  return fuera;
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

/**
 * Plan del día.
 * @returns {{ regimen, items, titular, nivel, grafo }} o null si no hay día.
 *  items: { tipo: 'inicio'|'bloque'|'paso'|'comida'|'fin', … }
 */
export function calculaRuta(doc, pano, sol, normaliza, { fecha, iAhora, nivel, inicio }) {
  const nv = NIVELES_ESQUI.find(n => n.id === nivel) || NIVELES_ESQUI[1];
  const g = grafoDe(sol);
  const conector = t => !t.dif || t.dif === 'desconocida';
  const permitido = t => conector(t) || nv.dif.includes(t.dif);
  const pistas = sol.pistas.filter(p => nv.dif.includes(p.dificultad));
  const entrada = ENTRADAS.find(e => e.id === inicio) || ENTRADAS[0];
  const parking = sol.remontes.find(r => r.nombre === entrada.remonte) ||
    sol.remontes.filter(r => r.sector === entrada.id).sort((a, b) => a.z_base - b.z_base)[0];

  const indices = [];
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    if (p.fecha === fecha && p.hora >= 7 && p.hora <= DIA_ESQUI.hasta) indices.push(i);
  }
  if (!indices.length || !parking) return null;
  const reg = regimen(doc, fecha, normaliza);

  // Nota de cada pista a cada hora de esquí. Desde las 7 se acumula el sol.
  const energia = new Map(pistas.map(p => [p, 0]));
  const porHora = [];                  // [{ i, hora, pista: Map(p -> {...}) }]
  for (const i of indices) {
    const hora = partes(doc.horas[i]).hora;
    const est = normaliza(doc, i);
    const t = new Date(instanteDe(doc.horas[i], doc.zona_horaria).getTime() + 30 * 60000);
    const pista = new Map();
    for (const p of pistas) {
      const sec = est.sectores[p.sector];
      if (!sec) continue;
      const nub = cercana(sec, p.z_alta).nubosidad;
      const w = p.muestras.reduce((a, m) => a + solDirecto(m, t, nub), 0) / p.muestras.length;
      energia.set(p, energia.get(p) + w / 1000);
      if (hora < DIA_ESQUI.desde || hora >= DIA_ESQUI.hasta || i < iAhora) continue;
      const temp = temperaturaA(sec, (p.z_alta + p.z_baja) / 2);
      const e = estadoNieve(reg, p, energia.get(p), temp);
      const tiempo = tiempoEnPista(sec, p);
      let nota = ESTADOS[e].nota * POR_TIEMPO[tiempo.nivel];
      if (reg.id === 'fria' && w > 150) nota += 0.4;            // al sol se está mejor
      // Con niebla o nevando, el bosque da relieve a la luz: se ve dónde se pisa.
      if (tiempo.nivel > 0 && (p.bosque ?? 0) >= 0.3) nota += 0.4;
      pista.set(p, { nota, estado: e, sol: w, tiempo, temp });
    }
    if (hora >= DIA_ESQUI.desde && hora < DIA_ESQUI.hasta && i >= iAhora) porHora.push({ i, hora, pista });
  }
  if (!porHora.length) return null;

  // Zonas: remontes con vueltas posibles para este nivel. El debutante no
  // sale del sector donde aparca. Dos remontes en paralelo (misma base y
  // misma llegada: TC Baqueira II y TSD Bosque, los dos TQ Tuc de la Llança)
  // son UNA zona: saltar de uno a otro no es cambiar de sitio.
  const candidatos = sol.remontes
    .filter(r => r.z_cima - r.z_base >= nv.mov.vertMin &&
                 (nv.mov.sector !== Infinity || r.sector === entrada.id))
    .map(r => ({ r, vueltas: vueltas(g, r.id, permitido).filter(v => v.some(t => {
      const p = g.pistaDe.get(t);
      return p && nv.dif.includes(p.dificultad);
    })) }))
    .filter(z => z.vueltas.length);
  const zonas = [];
  for (const z of candidatos) {
    const gemela = zonas.find(o => metros(o.r.base, z.r.base) <= 250 && metros(o.r.cima, z.r.cima) <= 250);
    if (gemela) { gemela.gemelos.push(z.r); gemela.vueltas.push(...z.vueltas); }
    else zonas.push({ ...z, gemelos: [z.r] });
  }
  if (!zonas.length) return { regimen: reg, items: [], titular: 'No hay pistas de este nivel con datos.', nivel: nv, grafo: g };

  // Nota de una vuelta a una hora: media de sus pistas pesada por longitud.
  const notaVuelta = (h, v) => {
    let s = 0, w = 0;
    for (const t of v) {
      const p = g.pistaDe.get(t);
      const x = p && h.pista.get(p);
      if (!x) continue;
      const l = g.tramo[t].largo_m || 1;
      s += x.nota * l; w += l;
    }
    return w ? s / w : -Infinity;
  };
  const mejor = zonas.map(z => porHora.map(h => Math.max(...z.vueltas.map(v => notaVuelta(h, v)))));
  const nota = (k, j) => mejor[j][k];

  // Desplazamientos: de la llegada de un remonte a la base de otro.
  const memo = new Map();
  const ruta = o => {
    if (!memo.has(o)) memo.set(o, caminos(g, o, permitido));
    return memo.get(o);
  };
  const minutos = (o, d) => ruta(o).dist.get(d);
  const dist = (a, b) => Math.abs(ORDEN.indexOf(a) - ORDEN.indexOf(b));
  // De una zona a otra: el mejor camino entre cualquiera de sus remontes.
  const entre = (A, B) => {
    let mejorM = null;
    for (const a of A.gemelos) for (const b of B.gemelos) {
      const m = minutos(`c${a.id}`, `b${b.id}`);
      if (m != null && (mejorM == null || m < mejorM.m)) mejorM = { m, a, b };
    }
    return mejorM;
  };
  const costes = zonas.map((A, i) => zonas.map((B, j) => {
    if (i === j) return 0;
    const s = dist(A.r.sector, B.r.sector) * nv.mov.sector;
    if (!Number.isFinite(s)) return Infinity;
    // Sin camino en OSM: se estima, y el plan lo dice.
    const m = entre(A, B)?.m ?? 25 + 20 * dist(A.r.sector, B.r.sector);
    return m / 60 * nv.mov.hora + s;
  }));
  const minZ = (o, zona, nodo) => Math.min(...zona.gemelos.map(r => minutos(o, `${nodo}${r.id}`) ?? Infinity));
  const llegada = j => { const m = minZ(`b${parking.id}`, zonas[j], 'b'); return Number.isFinite(m) ? m : 40; };
  const vuelta = j => {
    const m = Math.min(...zonas[j].gemelos.map(r => minutos(`c${r.id}`, `b${parking.id}`) ?? Infinity));
    return Number.isFinite(m) ? m : 40;
  };

  // Programación dinámica. Estado: (zona, horas seguidas en ella hasta 3,
  // sectores ya pisados). Lo último es lo que permite premiar al experto por
  // recorrer la estación en vez de quedarse en el mismo rincón.
  const H = porHora.length, Z = zonas.length, C = 4, M = 1 << ORDEN.length;
  const bit = j => 1 << Math.max(0, ORDEN.indexOf(zonas[j].r.sector));
  const quieto = c => (c >= nv.mov.desde ? nv.mov.quieto : 0);
  const vacio = () => ({ v: -Infinity, de: null });
  const nuevo = () => Array.from({ length: Z }, () => Array.from({ length: C }, () => Array.from({ length: M }, vacio)));
  const primera = nuevo();
  for (let j = 0; j < Z; j++) primera[j][1][bit(j)] = { v: nota(0, j) - llegada(j) / 60 * 0.5, de: null };
  const rastro = [primera];
  for (let k = 1; k < H; k++) {
    const ant = rastro[k - 1], act = nuevo();
    // lo mejor de cada (zona, sectores) en la hora anterior, sea cual sea c
    const mejorAnt = ant.map(f => Array.from({ length: M }, (_, m) =>
      f.reduce((b, col, c) => (col[m].v > b.v ? { v: col[m].v, c } : b), { v: -Infinity, c: 1 })));
    for (let j = 0; j < Z; j++) {
      const nk = nota(k, j);
      if (nk === -Infinity) continue;
      for (let m = 0; m < M; m++) {
        // quedarse
        for (let c = 2; c < C; c++) {
          for (const c2 of (c === C - 1 ? [C - 2, C - 1] : [c - 1])) {
            const v = ant[j][c2][m].v - quieto(c) + nk;
            if (v > act[j][c][m].v) act[j][c][m] = { v, de: [j, c2, m] };
          }
        }
        // llegar desde otra zona
        for (let i = 0; i < Z; i++) {
          if (i === j || !Number.isFinite(costes[i][j]) || mejorAnt[i][m].v === -Infinity) continue;
          const m2 = m | bit(j);
          const premio = m2 !== m ? nv.mov.explora : 0;
          const v = mejorAnt[i][m].v - costes[i][j] + premio + nk;
          if (v > act[j][1][m2].v) act[j][1][m2] = { v, de: [i, mejorAnt[i][m].c, m] };
        }
      }
    }
    rastro.push(act);
  }
  let fin = null, finV = -Infinity;
  rastro[H - 1].forEach((f, j) => f.forEach((col, c) => col.forEach((x, m) => {
    const v = x.v - vuelta(j) / 60 * 0.5;
    if (v > finV) { finV = v; fin = [j, c, m]; }
  })));
  const camino = [];
  for (let k = H - 1, st = fin; k >= 0 && st; k--) { camino.unshift(st[0]); st = rastro[k][st[0]][st[1]][st[2]].de; }

  // La pausa para comer va en la peor hora del mediodía del plan.
  let comida = null;
  const cand = porHora.map((h, k) => ({ h, k })).filter(x => x.h.hora >= 12 && x.h.hora <= 14);
  if (cand.length && H >= 5) {
    const n = x => nota(x.k, camino[x.k]);
    const ref = cand.find(x => x.h.hora === 13) || cand[0];
    const peor = cand.reduce((m, x) => (n(x) < n(m) - 0.05 ? x : m), ref);
    comida = { k: peor.k, peor: cand.some(x => n(x) > n(peor) + 0.05) };
  }

  // Plan: llegada, tramos, pasos entre remontes, comida y vuelta al coche.
  const pasoEntre = (o, d) => {
    const r = ruta(o);
    if (!r.dist.has(d)) return { aprox: true, pasos: [] };
    return { min: r.dist.get(d), pasos: pasosDe(g, reconstruye(r.prev, d)) };
  };
  const items = [];
  // Llegada a la primera zona: al remonte gemelo más a mano
  const z0 = zonas[camino[0]];
  const primero = z0.gemelos.reduce((m, r) => ((minutos(`b${parking.id}`, `b${r.id}`) ?? Infinity) <
    (minutos(`b${parking.id}`, `b${m.id}`) ?? Infinity) ? r : m), z0.gemelos[0]);
  items.push({ tipo: 'inicio', hora: porHora[0].hora, entrada, parking, destino: primero,
               ...(z0.gemelos.some(r => r.id === parking.id) ? { pasos: [] } : pasoEntre(`b${parking.id}`, `b${primero.id}`)) });
  let bloque = null, anterior = null;
  camino.forEach((j, k) => {
    const h = porHora[k];
    if (k === comida?.k) {
      bloque = null;
      items.push({ tipo: 'comida', desde: h.hora, hasta: h.hora + 1, i: h.i, peor: comida.peor });
      return;
    }
    if (bloque && bloque.j === j) { bloque.horas.push(k); return; }
    if (anterior && anterior.j !== j) {
      const e = entre(zonas[anterior.j], zonas[j]);
      const a = e?.a || zonas[anterior.j].r, b = e?.b || zonas[j].r;
      items.push({ tipo: 'paso', hora: h.hora, desde: a, hacia: b,
                   cruza: a.sector !== b.sector, ...pasoEntre(`c${a.id}`, `b${b.id}`) });
    }
    bloque = { tipo: 'bloque', j, horas: [k] };
    anterior = bloque;
    items.push(bloque);
  });
  const zf = zonas[camino.at(-1)];
  const ultimo = zf.gemelos.reduce((m, r) => ((minutos(`c${r.id}`, `b${parking.id}`) ?? Infinity) <
    (minutos(`c${m.id}`, `b${parking.id}`) ?? Infinity) ? r : m), zf.gemelos[0]);
  items.push({ tipo: 'fin', hora: DIA_ESQUI.hasta, entrada, parking, desde: ultimo,
               ...(zf.gemelos.some(r => r.id === parking.id) ? { pasos: [] } : pasoEntre(`c${ultimo.id}`, `b${parking.id}`)) });

  const bloques = items.filter(x => x.tipo === 'bloque');
  bloques.forEach((b, n) => completaBloque(b, n, zonas[b.j], porHora, g, fecha, reg, bloques[n - 1]));
  return { regimen: reg, items, titular: titular(bloques, reg), nivel: nv, grafo: g };
}

// «Dossau» y «Dossau BIS»: la misma bajada para quien elige por dónde ir.
const raiz = n => n.toLowerCase().replace(/[-\s]*(bis|enlace|variante)\b.*$/, '').replace(/\s*\d+$/, '').trim();

function completaBloque(b, n, zona, porHora, g, fecha, reg, anterior) {
  const r = zona.r;
  b.n = n;
  b.remonte = r;
  b.gemelos = zona.gemelos;
  b.nombre = zona.gemelos.map(x => x.nombre).join(' / ');
  b.sector = r.sector;
  b.desde = porHora[b.horas[0]].hora;
  b.hasta = porHora[b.horas.at(-1)].hora + 1;
  b.i = porHora[b.horas[0]].i;
  // Las vueltas que más suman en el bloque, sin repetir bajada
  const suma = new Map();
  for (const k of b.horas) {
    for (const v of zona.vueltas) {
      let s = 0, w = 0;
      for (const t of v) {
        const p = g.pistaDe.get(t), x = p && porHora[k].pista.get(p);
        if (!x) continue;
        const l = g.tramo[t].largo_m || 1;
        s += x.nota * l; w += l;
      }
      if (w) suma.set(v, (suma.get(v) || 0) + s / w);
    }
  }
  const vistas = new Set();
  b.vueltas = [...suma.entries()].sort((a, c) => c[1] - a[1]).map(([v]) => v)
    .filter(v => {
      const clave = v.map(t => raiz(g.tramo[t].nombre || '')).filter(Boolean).join('>');
      if (vistas.has(clave)) return false;
      vistas.add(clave);
      return true;
    }).slice(0, 2);
  b.pasosVueltas = b.vueltas.map(v => {
    const sale = zona.gemelos.find(x => g.tramo[v[0]].sale.includes(x.id)) || r;
    return [{ tipo: 'sube', r: sale }, ...pasosDe(g, v.map(t => `t${t}`))];
  });
  // Pistas del bloque, con su estado y horas de sol
  const pistas = [];
  for (const v of b.vueltas) for (const t of v) {
    const p = g.pistaDe.get(t);
    if (p && !pistas.includes(p) && porHora[b.horas[0]].pista.has(p)) pistas.push(p);
  }
  b.pistas = pistas.slice(0, 4).map(p => ({ ...p, horasSol: horasDeSol(p, fecha) }));
  const estados = [], tiempos = [];
  let alSol = 0, cuenta = 0;
  for (const k of b.horas) for (const p of pistas) {
    const x = porHora[k].pista.get(p);
    if (!x) continue;
    estados.push(x.estado); tiempos.push(x.tiempo);
    alSol += x.sol > 50 ? 1 : 0; cuenta++;
  }
  b.estado = moda(estados) || 'blanda';
  b.alSol = cuenta ? alSol / cuenta : 0;
  b.tiempo = tiempos.reduce((m, t) => (t.nivel > m.nivel ? t : m), { nivel: 0, motivo: null });
  b.cara = cara(circular(pistas.map(p => p.orientacion)));
  b.bosque = pistas.length ? pistas.reduce((a, p) => a + (p.bosque || 0), 0) / pistas.length : 0;
  b.porque = porQue(b, reg, anterior);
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
  if (anterior && anterior.j === b.j) {
    return 'Después de comer, este remonte sigue siendo la mejor opción.' +
      (b.tiempo.nivel > 0 && b.tiempo.motivo ? ` Ojo: ${b.tiempo.motivo}.` : '');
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
      t = sol ? `Nieve fría y ${c} al sol: buena luz y se está a gusto.` : `Nieve fría con buen agarre en ${c}.`;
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
  if (b.tiempo.nivel > 0 && b.tiempo.motivo) t += ` Ojo: ${b.tiempo.motivo}.`;
  return t;
}

function titular(bloques, reg) {
  if (!bloques.length) return '';
  const vientos = Object.values(reg.viento).filter(v => v.transporte && v.de != null);
  let regTxt;
  if (reg.id === 'nueva' && vientos.length >= 2) {
    const de = circular(vientos.map(v => v.de));
    const racha = Math.max(...vientos.map(v => v.racha));
    regTxt = `Ha nevado (unos ${reg.cm} cm), pero el viento del ${rumbo(de)}, con rachas de ${Math.round(racha)} km/h, la ha barrido de las caras expuestas: el polvo bueno está a sotavento, en la cara ${cara((de + 180) % 360)}, y en el bosque.`;
  } else {
    regTxt = reg.id === 'nueva' ? `Ha nevado (unos ${reg.cm} cm arriba): busca las caras que la guardan.`
      : reg.id === 'primavera' ? 'Día de nieve primavera: sigue al sol.'
      : 'Día frío: la nieve aguanta todo el día; mandan el sol y el viento.';
  }
  const sectores = [];
  for (const b of bloques) if (sectores.at(-1) !== b.sector) sectores.push(b.sector);
  const cambios = bloques.filter((b, k) => k && b.j !== bloques[k - 1].j).length;
  const recorrido = sectores.length === 1
    ? `Todo el día en ${NOMBRE_SECTOR[sectores[0]]}${cambios ? `, cambiando de remonte ${cambios === 1 ? 'una vez' : `${cambios} veces`}` : ''}.`
    : `Recorrido: ${sectores.map(s => NOMBRE_SECTOR[s]).join(' → ')}.`;
  return `${regTxt} ${recorrido}`;
}

/* --------------------------------------------------------------- pintado */

const DIF = { novice: 'verde', easy: 'verde', intermediate: 'azul', advanced: 'roja', expert: 'negra', freeride: 'itinerario' };
const DIF_TXT = { novice: 'debutantes', easy: 'fácil', intermediate: 'media', advanced: 'difícil', expert: 'muy difícil', freeride: 'itinerario' };

function textoPasos(pasos) {
  return pasos.map(p => (p.tipo === 'sube' ? `sube en <b>${esc(p.r.nombre)}</b>`
    : p.tipo === 'bajaEn' ? `baja en <b>${esc(p.r.nombre)}</b>`
    : `baja por ${(p.pistas.some(x => x.nombre !== 'enlace') ? p.pistas.filter(x => x.nombre !== 'enlace') : p.pistas).map(x => `<span class="rt-pp"><i class="mu-dif__p mu-dif__t--${DIF[x.dif] || 'sin'}" aria-hidden="true"></i>${esc(x.nombre)}</span>`).join(' → ')}`)).join(' · ');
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

  const bloques = ruta.items.filter(x => x.tipo === 'bloque');
  const capas = bloques.map((b, k) => {
    const tramos = [...new Set(b.vueltas.flat())];
    return `<g class="rt-capa${sel === k ? ' is-sel' : ''}">
      ${b.gemelos.map(r => traza(lineasRem(r), 'rt-remonte')).join('')}
      ${traza(tramos.flatMap(lineasTramo), 'rt-pista')}</g>`;
  }).join('');
  const pasos = ruta.items.filter(x => ['inicio', 'paso', 'fin'].includes(x.tipo)).map(x =>
    (x.pasos || []).map(p => (p.tipo !== 'baja'
      ? traza(lineasRem(p.r), 'rt-paso-remonte')
      : traza(p.tramos.flatMap(lineasTramo), 'rt-paso'))).join('')).join('');

  const anclas = [];
  const marcas = bloques.map((b, k) => {
    let a = cimaRem(b.remonte);
    const prev = anclas.at(-1);
    if (a && prev && Math.hypot(a[0] - prev[0], a[1] - prev[1]) < 30) a = [prev[0] + 40, prev[1]];
    anclas.push(a);
    return a ? `<g class="rt-marca${sel === k ? ' is-sel' : ''}" transform="translate(${a[0]} ${a[1]})"><circle r="17"/><text dy="6">${k + 1}</text></g>` : '';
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
      <g class="rt-fondo">${fondo}</g>${pasos}${capas}${parking}${marcas}
    </svg>
  </div>`;
}

const minTxt = m => (m ? ` <small>· ~${Math.max(5, Math.round(m / 5) * 5)} min</small>` : '');

function itemHtml(x, sel) {
  if (x.tipo === 'comida') {
    return `<li class="rt-nota-linea"><span class="rt-hora">${x.desde}–${x.hasta} h</span>
      <span>Pausa para comer${x.peor ? ': es la hora en que peor está la nieve de tu plan' : ''}.</span></li>`;
  }
  if (x.tipo === 'inicio') {
    const subida = x.aprox ? `ve hasta <b>${esc(x.destino.nombre)}</b> (enlace sin detalle en OpenStreetMap)`
      : x.pasos.length ? textoPasos(x.pasos) : `empieza directamente en <b>${esc(x.destino.nombre)}</b>`;
    return `<li class="rt-nota-linea rt-nota-linea--p"><span class="rt-hora">${x.hora}:00</span>
      <span><b>Aparca en ${esc(x.entrada.etq)}</b> · ${subida}${minTxt(x.min)}</span></li>`;
  }
  if (x.tipo === 'fin') {
    const bajada = x.aprox ? `baja hasta ${esc(x.entrada.etq)} (enlace sin detalle en OpenStreetMap)`
      : x.pasos.length ? textoPasos(x.pasos) : 'ya estás al lado';
    return `<li class="rt-nota-linea rt-nota-linea--p"><span class="rt-hora">~${x.hora}:00</span>
      <span><b>Vuelta a ${esc(x.entrada.etq)}</b> · ${bajada}${minTxt(x.min)}</span></li>`;
  }
  if (x.tipo === 'paso') {
    return `<li class="rt-paso-linea"><span class="rt-hora">${x.hora}:00</span>
      <span><b>${x.cruza ? `Paso a ${NOMBRE_SECTOR[x.hacia.sector]}` : 'Cambio de remonte'}</b> hacia ${esc(x.hacia.nombre)} ·
      ${x.aprox ? 'enlace sin detalle en OpenStreetMap' : textoPasos(x.pasos)}${minTxt(x.min)}</span></li>`;
  }
  const b = x;
  const e = ESTADOS[b.estado] || ESTADOS.blanda;
  const simbolo = NIVELES[e.clase === 'buena' ? 0 : e.clase === 'mala' ? 2 : 1].simbolo;
  const vueltas = b.pasosVueltas.map((p, k) =>
    `<li>${k ? '<small>o</small> ' : ''}${textoPasos(p)}</li>`).join('');
  const pistas = b.pistas.map(p => `<li>
      <i class="mu-dif__p mu-dif__t--${DIF[p.dificultad] || 'sin'}" aria-hidden="true"></i>
      <span class="rt-pista__n">${esc(p.nombre)}</span>
      <span class="rt-pista__d">${esc(DIF_TXT[p.dificultad] || '')} · ${p.z_alta}→${p.z_baja} m · cara ${cara(p.orientacion)}${p.bosque >= 0.3 ? ' · bosque' : ''}</span>
      <span class="rt-pista__s" title="Horas de sol directo en la salida de la pista con cielo despejado">☀ ${hhmm(p.horasSol.entra)}–${hhmm(p.horasSol.sale)}</span>
    </li>`).join('');
  return `<li class="rt-bloque${b.n === sel ? ' is-sel' : ''}">
    <button type="button" class="rt-bloque__cab" data-k="${b.n}" aria-expanded="${b.n === sel}">
      <span class="rt-num" aria-hidden="true">${b.n + 1}</span>
      <span class="rt-hora">${b.desde}–${b.hasta} h</span>
      <span class="rt-donde">${esc(b.nombre)} <small>${esc(NOMBRE_SECTOR[b.sector] || '')} · cara ${esc(b.cara)}</small></span>
      <span class="rt-estado rt-estado--${e.clase}"><i aria-hidden="true">${simbolo}</i>${esc(e.etq)}</span>
    </button>
    <div class="rt-bloque__cuerpo">
      <p class="rt-porque">${esc(b.porque)}</p>
      <p class="rt-sub">Vueltas</p>
      <ul class="rt-vueltas">${vueltas}</ul>
      <ul class="rt-pistas">${pistas}</ul>
      <button type="button" class="rt-ver" data-i="${b.i}">Ver la montaña a las ${b.desde} h</button>
    </div>
  </li>`;
}

// El plan cuesta ~0,3 s: se recalcula sólo si cambia algo que lo afecta,
// no cada vez que se repinta la página por otra cosa.
let memoRuta = { clave: null, ruta: null };

const MOVILIDAD = {
  debutante: 'Debutante: te quedas en el sector donde aparcas, en pistas verdes y fáciles.',
  intermedio: 'Intermedio: hasta azules, y cambias de sector cuando compensa.',
  experto: 'Experto: todas las pistas, y te mueves por toda la estación.',
};

/**
 * opciones: { fecha, iAhora, nivel, inicio, sel, lamina,
 *             alCambiar({fecha?, nivel?, inicio?, sel?}), alVerHora(i) }
 */
export function pintaRuta(cont, doc, pano, sol, normaliza, op) {
  if (!doc || !sol?.tramos) { cont.innerHTML = ''; cont.hidden = true; return; }
  cont.hidden = false;
  const dias = diasDisponibles(doc, op.iAhora);
  if (!dias.length) { cont.innerHTML = ''; return; }
  const fecha = dias.some(d => d.fecha === op.fecha) ? op.fecha : dias[0].fecha;
  const clave = [doc.generado_en, fecha, op.iAhora, op.nivel, op.inicio].join('|');
  if (memoRuta.clave !== clave) memoRuta = { clave, ruta: calculaRuta(doc, pano, sol, normaliza, { ...op, fecha }) };
  const ruta = memoRuta.ruta;
  const bloques = (ruta?.items || []).filter(x => x.tipo === 'bloque');
  const sel = Math.min(op.sel ?? 0, Math.max(0, bloques.length - 1));

  const seg = (grupo, lista, activo, attr) => `<div class="pv-seg" role="group" aria-label="${grupo}">
    ${lista.map(x => `<button type="button" data-${attr}="${x.id}" aria-pressed="${x.id === activo}">${esc(x.etq)}</button>`).join('')}</div>`;

  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--est">Estimado</span> Tu plan del día · recomendación COTA</p>
      <h2 class="mu-cap__tit">${esc(ruta?.titular || 'Sin plan para este día')}</h2>
      <div class="pv-controles rt-controles">
        <div class="pv-dias" role="tablist" aria-label="Día">
          ${dias.map(d => `<button type="button" role="tab" data-fecha="${d.fecha}" aria-selected="${d.fecha === fecha}">${esc(d.corto)}</button>`).join('')}
        </div>
        <div class="rt-grupo"><span class="rt-grupo__etq">Aparco en</span>${seg('Aparco en', ENTRADAS, op.inicio, 'inicio')}</div>
        <div class="rt-grupo"><span class="rt-grupo__etq">Nivel</span>${seg('Nivel', NIVELES_ESQUI, op.nivel, 'nivel')}</div>
      </div>
      <p class="rt-movilidad">${esc(MOVILIDAD[op.nivel] || '')}</p>
    </header>
    ${bloques.length ? `<div class="rt-cuerpo">
      <ol class="rt-linea">${ruta.items.map(x => itemHtml(x, sel)).join('')}</ol>
      <div class="rt-mapa-wrap">${mapa(pano, sol, ruta, sel, op.lamina)}
        <p class="rt-mapa__nota">Tu plan sobre la montaña: P es donde aparcas; cada número, un tramo del día con
          su remonte y sus bajadas; en discontinua, los desplazamientos de un remonte a otro.</p></div>
    </div>` : '<p class="pv-nota">No hay pistas de este nivel con datos para este día.</p>'}
    <p class="pv-nota">Criterio COTA, sin validar contra observación. El estado de la nieve se estima con el sol que
      recibe cada ladera (relieve real del MDT05, con la sombra de los picos), la temperatura a su altitud y el viento:
      tras una nevada, rachas de ${TRANSPORTE_RACHA} km/h o más barren las caras expuestas por encima de
      ${EXPUESTA_DESDE_M.toLocaleString('es-ES')} m y acumulan la nieve detrás. Las conexiones entre pistas salen de
      OpenStreetMap y los tiempos son aproximados. Supone la estación innivada y todo abierto: no es el parte de la
      estación. Las acumulaciones de viento fuera de pista son terreno de aludes: consulta el boletín antes de salir de las pistas.</p>`;

  cont.querySelector('.rt-controles').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fecha) op.alCambiar({ fecha: b.dataset.fecha, sel: 0 });
    else if (b.dataset.inicio) op.alCambiar({ inicio: b.dataset.inicio, sel: 0 });
    else if (b.dataset.nivel) op.alCambiar({ nivel: b.dataset.nivel, sel: 0 });
  };
  const linea = cont.querySelector('.rt-linea');
  if (linea) linea.onclick = e => {
    const ver = e.target.closest('.rt-ver');
    if (ver) { op.alVerHora(Number(ver.dataset.i)); return; }
    const cab = e.target.closest('.rt-bloque__cab');
    if (cab) op.alCambiar({ sel: Number(cab.dataset.k) });
  };
}
