/* COTA · la ruta del día.
 *
 * «¿Por dónde empiezo y adónde voy después?» Es la pregunta que se hace
 * cualquiera que conoce una estación, y la respuesta clásica es seguir al
 * sol: la nieve de cada ladera tiene su hora buena, y esa hora cambia a lo
 * largo del día según hacia dónde mira la pista.
 *
 * Tres ingredientes, todos de datos reales:
 *   · el tiempo hora a hora en cada sector y cota (motor COTA, el mismo que
 *     pinta la montaña y las fichas),
 *   · el sol en cada pista: ladera, pendiente y horizonte real sobre el MDT05
 *     (rutas_sol.py, con el modelo solar validado contra Bonaigua),
 *   · el inventario de pistas y remontes de OpenStreetMap.
 *
 * Lo que NO es dato, y se dice en pantalla: cómo se traduce el sol
 * acumulado en estado de la nieve (umbrales de abajo) y la ruta en sí. Es un
 * criterio COTA, no está validado contra observación y no es el parte de la
 * estación. Supone la estación innivada: el espesor real necesita el parte.
 */

import { posicionSolar } from './meteo.js';
import { instanteDe } from './datos.js';
import { partes, valoraCota, diasDisponibles, NIVELES, DIA_ESQUI } from './prevision.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RAD = Math.PI / 180;

/* ------------------------------------------------------------ parámetros */

// Orden de los sectores sobre el terreno, de oeste a este. Pasar de uno a
// otro cuesta tiempo de remonte; cuanto más lejos, más.
export const ORDEN = ['beret', 'baciver', 'baqueira', 'bonaigua'];
export const ENTRADAS = [
  { id: 'baqueira', etq: 'Baqueira 1500' },
  { id: 'beret', etq: 'Beret 1850' },
  { id: 'bonaigua', etq: 'Bonaigua' },
];
export const NIVELES_ESQUI = [
  { id: 'debutante', etq: 'Debutante', dif: ['novice', 'easy'] },
  { id: 'intermedio', etq: 'Intermedio', dif: ['easy', 'intermediate'] },
  { id: 'experto', etq: 'Experto', dif: ['intermediate', 'advanced', 'expert', 'freeride'] },
];

const CARAS = ['norte', 'este', 'sur', 'oeste'];
const cara = ori => CARAS[Math.floor(((ori + 45) % 360) / 90)];

// Energía solar directa acumulada en la ladera desde que sale el sol, en
// kWh/m². Una cara al sol recibe ~0,6–0,8 kWh/m² por hora en temporada.
// Umbrales de la nieve primavera: hace falta un rato de sol para que la
// costra se ablande (0,4 ≈ media hora larga) y a partir de unas dos horas y
// media seguidas, con aire templado, se vuelve pesada. Convención COTA.
const ABLANDA_KWH = 0.4;
const PESADA_KWH = 1.8;

const ESTADOS = {
  punto: { etq: 'En su punto', nota: 3 },
  polvo: { etq: 'Polvo', nota: 3 },
  fria: { etq: 'Fría, buen agarre', nota: 2.4 },
  blanda: { etq: 'Blanda', nota: 2 },
  apelmazada: { etq: 'Nieve nueva apelmazada', nota: 1.6 },
  dura: { etq: 'Dura', nota: 1 },
  pesada: { etq: 'Pesada', nota: 1 },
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

const hhmm = min => (min == null ? '—' : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);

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

/** Qué tipo de día de nieve es. Manda sobre todo lo demás: con nieve nueva
 *  se busca la sombra que la conserva; en primavera, el sol que la ablanda;
 *  con frío, el sol sólo aporta luz y comodidad. */
function regimen(doc, fecha, normaliza) {
  let nueva = 0, tmax = -Infinity, n = 0;
  const ayer = partes(doc.horas[0]).fecha;
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    const est = normaliza(doc, i);
    const secs = Object.values(est.sectores);
    // Nieve caída desde la víspera a las 18 h hasta las 9 h del día
    const antes = (p.fecha === fecha && p.hora < DIA_ESQUI.desde) ||
                  (p.fecha < fecha && p.hora >= 18 && p.fecha >= ayer);
    if (antes) nueva += Math.max(...secs.map(s => s.cotas.alta.nieve ?? 0));
    if (p.fecha === fecha && p.hora >= DIA_ESQUI.desde && p.hora <= DIA_ESQUI.hasta) {
      const t = secs.map(s => s.cotas.media.temperatura).filter(v => v != null);
      if (t.length) { tmax = Math.max(tmax, ...t); n++; }
    }
  }
  if (nueva >= 3) return { id: 'nueva', cm: Math.round(nueva), tmax };
  if (tmax > 1) return { id: 'primavera', tmax };
  return { id: 'fria', tmax };
}

function estadoNieve(reg, energia, sol, t) {
  if (reg.id === 'nueva') {
    if (energia >= 0.8 && (t ?? 0) > -2) return 'apelmazada';
    return 'polvo';
  }
  if (reg.id === 'fria') return 'fria';
  // primavera
  if ((t ?? 0) >= 9) return 'pesada';
  if (energia < ABLANDA_KWH) return (t ?? 0) < 2 ? 'dura' : 'blanda';
  if (energia < PESADA_KWH) return 'punto';
  return (t ?? 0) > 2 ? 'pesada' : 'punto';
}

/* ------------------------------------------------------------ el cálculo */

/**
 * Ruta del día.
 * @returns {{ regimen, horas, bloques: Array, titular }} o null si no hay día.
 */
export function calculaRuta(doc, pano, sol, normaliza, { fecha, iAhora, nivel, inicio }) {
  const nv = NIVELES_ESQUI.find(n => n.id === nivel) || NIVELES_ESQUI[1];
  const pistas = sol.pistas.filter(p => nv.dif.includes(p.dificultad));
  const indices = [];
  for (let i = 0; i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    if (p.fecha === fecha && p.hora >= 7 && p.hora <= DIA_ESQUI.hasta) indices.push(i);
  }
  if (!indices.length) return null;
  const reg = regimen(doc, fecha, normaliza);

  // Hora a hora, desde las 7 para acumular el sol de primera hora.
  const energia = new Map(pistas.map(p => [p, 0]));
  const porHora = [];            // [{ i, hora, zonas: Map(zona -> {nota, pistas}) }]
  for (const i of indices) {
    const hora = partes(doc.horas[i]).hora;
    const est = normaliza(doc, i);
    const t0 = instanteDe(doc.horas[i], doc.zona_horaria);
    const zonas = new Map();
    for (const p of pistas) {
      const sec = est.sectores[p.sector];
      if (!sec) continue;
      const nub = cercana(sec, p.z_alta).nubosidad;
      // media hora después: el sol de esa hora es el de su centro
      const t = new Date(t0.getTime() + 30 * 60000);
      const w = p.muestras.reduce((a, m) => a + solDirecto(m, t, nub), 0) / p.muestras.length;
      energia.set(p, energia.get(p) + w / 1000);
      if (hora < DIA_ESQUI.desde || hora >= DIA_ESQUI.hasta || i < iAhora) continue;
      const temp = temperaturaA(sec, (p.z_alta + p.z_baja) / 2);
      const e = estadoNieve(reg, energia.get(p), w, temp);
      const tiempo = tiempoEnPista(sec, p);
      let nota = ESTADOS[e].nota * POR_TIEMPO[tiempo.nivel];
      if (reg.id === 'fria' && w > 150) nota += 0.4;   // al sol se está mejor
      const z = `${p.sector}·${cara(p.orientacion)}`;
      if (!zonas.has(z)) zonas.set(z, []);
      zonas.get(z).push({ p, nota, estado: e, sol: w, tiempo, temp });
    }
    if (hora >= DIA_ESQUI.desde && hora < DIA_ESQUI.hasta && i >= iAhora) porHora.push({ i, hora, zonas });
  }
  if (!porHora.length) return null;

  // Nota de una zona a una hora: la media de sus tres mejores pistas para
  // este nivel. Una zona con una sola pista no sostiene un bloque de ruta.
  const nota = (h, z) => {
    const l = (h.zonas.get(z) || []).map(x => x.nota).sort((a, b) => b - a).slice(0, 3);
    return l.length >= 2 ? l.reduce((a, b) => a + b, 0) / l.length : -Infinity;
  };
  const zonas = [...new Set(porHora.flatMap(h => [...h.zonas.keys()]))]
    .filter(z => porHora.some(h => nota(h, z) > -Infinity));
  if (!zonas.length) return { regimen: reg, bloques: [], titular: 'No hay pistas de este nivel con datos.' };

  const sectorDe = z => z.split('·')[0];
  const dist = (a, b) => Math.abs(ORDEN.indexOf(a) - ORDEN.indexOf(b));
  const cambio = (a, b) => (a === b ? 0
    : sectorDe(a) === sectorDe(b) ? 0.5 : 0.8 * dist(sectorDe(a), sectorDe(b)));

  // Programación dinámica: la secuencia de zonas que más nota suma, pagando
  // cada cambio, saliendo de donde se aparca y acabando cerca.
  let fila = zonas.map(z => ({ v: nota(porHora[0], z) - 0.8 * dist(inicio, sectorDe(z)), de: null }));
  const rastro = [fila];
  for (let k = 1; k < porHora.length; k++) {
    fila = zonas.map((z, j) => {
      let mejor = { v: -Infinity, de: null };
      zonas.forEach((y, m) => {
        const v = rastro[k - 1][m].v - cambio(y, z);
        if (v > mejor.v) mejor = { v, de: m };
      });
      return { v: mejor.v + nota(porHora[k], z), de: mejor.de };
    });
    rastro.push(fila);
  }
  const ultimo = rastro.at(-1).map((c, j) => c.v - 0.4 * dist(sectorDe(zonas[j]), inicio));
  let j = ultimo.indexOf(Math.max(...ultimo));
  const camino = [];
  for (let k = porHora.length - 1; k >= 0; k--) { camino.unshift(zonas[j]); j = rastro[k][j].de; }

  // La pausa para comer va en la PEOR hora del mediodía de la ruta: con nieve
  // primavera, cuando al sol ya está pesada; si todas son iguales, a las 13.
  let comida = null;
  const cand = porHora.map((h, k) => ({ h, k })).filter(x => x.h.hora >= 12 && x.h.hora <= 14);
  if (cand.length && porHora.length >= 5) {
    const ref = cand.find(x => x.h.hora === 13) || cand[0];
    const peor = cand.reduce((m, x) => (nota(x.h, camino[x.k]) < nota(m.h, camino[m.k]) - 0.05 ? x : m), ref);
    // Sólo se dice «es la peor hora» si de verdad hay otra mejor en la franja.
    const n = x => nota(x.h, camino[x.k]);
    comida = { k: peor.k, peor: cand.some(x => n(x) > n(peor) + 0.05) };
  }

  // Bloques: horas seguidas en la misma zona; la comida corta el bloque.
  const bloques = [];
  camino.forEach((z, k) => {
    const h = porHora[k];
    if (k === comida?.k) { bloques.push({ comida: true, peor: comida.peor, desde: h.hora, hasta: h.hora + 1, i: h.i }); return; }
    const b = bloques.at(-1);
    if (b && !b.comida && b.zona === z) { b.horas.push(h); return; }
    bloques.push({ zona: z, horas: [h] });
  });
  for (const b of bloques) if (!b.comida) completaBloque(b, pano, sol, fecha);
  const esqui = bloques.filter(b => !b.comida);
  return { regimen: reg, bloques, titular: titular(esqui, reg, inicio), nivel: nv };
}

// «Dossau» y «Dossau BIS», «Pales deth Miei» y «Pales deth Miei-enlace»: son
// la misma bajada para quien elige por dónde ir.
const raiz = n => n.toLowerCase().replace(/[-\s]*(bis|enlace|variante)\b.*$/, '').replace(/\s*\d+$/, '').trim();

function completaBloque(b, pano, sol, fecha) {
  const [sector, c] = b.zona.split('·');
  b.sector = sector;
  b.cara = c;
  b.nombre = pano.sectores.find(s => s.id === sector)?.nombre || sector;
  b.desde = b.horas[0].hora;
  b.hasta = b.horas.at(-1).hora + 1;
  b.i = b.horas[0].i;
  // Pistas: las que más nota suman en el bloque
  const suma = new Map();
  for (const h of b.horas) {
    for (const x of h.zonas.get(b.zona) || []) {
      const s = suma.get(x.p) || { p: x.p, nota: 0, estados: [], sol: 0, tiempo: [] };
      s.nota += x.nota; s.estados.push(x.estado); s.sol += x.sol > 50 ? 1 : 0;
      s.tiempo.push(x.tiempo);
      suma.set(x.p, s);
    }
  }
  const vistas = new Set();
  const orden = [...suma.values()].sort((a, b2) => b2.nota - a.nota)
    .filter(s => (vistas.has(raiz(s.p.nombre)) ? false : (vistas.add(raiz(s.p.nombre)), true)));
  b.pistas = orden.slice(0, 3).map(s => ({ ...s.p, horasSol: horasDeSol(s.p, fecha) }));
  const todos = orden.flatMap(s => s.estados);
  b.estado = moda(todos);
  b.alSol = orden.slice(0, 3).reduce((a, s) => a + s.sol, 0) / Math.max(1, Math.min(3, orden.length) * b.horas.length);
  const peor = orden.slice(0, 3).flatMap(s => s.tiempo).reduce((m, t) => (t.nivel > m.nivel ? t : m), { nivel: 0, motivo: null });
  b.tiempo = peor;
  const rem = moda(b.pistas.map(p => p.remonte).filter(r => r != null));
  b.remonte = rem != null ? sol.remontes.find(r => r.i === rem) : null;
  b.nota = orden.slice(0, 3).reduce((a, s) => a + s.nota, 0) / Math.max(1, Math.min(3, orden.length) * b.horas.length);
}

function moda(l) {
  const n = new Map();
  for (const x of l) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/* ------------------------------------------------------------------ texto */

function porQue(b, reg, k, total, anterior) {
  if (anterior && anterior.zona === b.zona) {
    return `Después de comer, la misma cara sigue siendo la mejor opción${b.estado !== anterior.estado ? `: la nieve ahora está ${(ESTADOS[b.estado]?.etq || '').toLowerCase()}` : ''}.` +
      (b.tiempo.nivel > 0 && b.tiempo.motivo ? ` Ojo: ${b.tiempo.motivo}.` : '');
  }
  const sol = b.alSol >= 0.5;
  const c = `la cara ${b.cara}`;
  let t;
  if (reg.id === 'nueva') {
    t = b.estado === 'polvo'
      ? `${cap(c)} guarda la nieve nueva suelta: ${sol ? 'aún no la ha castigado el sol' : 'el sol apenas le llega'}.`
      : `La nieve nueva al sol ya se apelmaza; aquí es donde mejor aguanta a esta hora.`;
  } else if (reg.id === 'fria') {
    t = sol ? `Nieve fría y ${c} al sol: buena luz y se está a gusto.`
            : `Nieve fría con buen agarre en ${c}, protegida del viento.`;
  } else if (b.estado === 'punto') {
    t = k === 0 ? `${cap(c)} es la primera que recibe sol: su nieve es la que antes se ablanda.`
                : `${cap(c)} ya ha tenido su rato de sol y la nieve está en su punto.`;
  } else if (b.estado === 'dura') {
    t = `A primera hora la nieve aún está dura en todas partes; ${c} es la que antes coge sol.`;
  } else if (b.estado === 'pesada') {
    t = k === total - 1 ? `Al sol la nieve ya está pesada en toda la estación; ${c} es la que mejor la conserva.`
                        : `La nieve se está poniendo pesada; ${c} aguanta mejor que las demás.`;
  } else {
    t = `La nieve está blanda en ${c}.`;
  }
  if (b.tiempo.nivel > 0 && b.tiempo.motivo) t += ` Ojo: ${b.tiempo.motivo}.`;
  return t;
}

const cap = s => s[0].toUpperCase() + s.slice(1);

function titular(bloques, reg, inicio) {
  if (!bloques.length) return '';
  const regTxt = reg.id === 'nueva' ? `Ha nevado (unos ${reg.cm} cm arriba): busca las caras que la guardan.`
    : reg.id === 'primavera' ? 'Día de nieve primavera: sigue al sol.'
    : 'Día frío: la nieve aguanta todo el día; mandan el sol y el viento.';
  // Pasos distintos de la ruta, sin repetir los que sólo corta la comida
  const pasos = bloques.filter((b, k) => k === 0 || b.zona !== bloques[k - 1].zona);
  const sectores = [...new Set(pasos.map(b => b.nombre))];
  const primero = pasos[0], ultimo = pasos.at(-1);
  const aparcado = ultimo.sector === inicio && pasos.length > 1 ? ', cerca de donde has aparcado' : '';
  if (pasos.length === 1) return `${regTxt} Todo el día en ${primero.nombre}, cara ${primero.cara}.`;
  if (sectores.length === 1) {
    const caras = [...new Set(pasos.map(b => b.cara))];
    return `${regTxt} Todo el día en ${primero.nombre}: empieza por la cara ${caras[0]} y sigue por la ${caras.slice(1).join(' y la ')}.`;
  }
  const medio = sectores.length > 2 ? `, pasa por ${sectores.slice(1, -1).join(' y ')}` : '';
  return `${regTxt} Empieza en ${primero.nombre} (cara ${primero.cara})${medio} y acaba en ${ultimo.nombre} (cara ${ultimo.cara})${aparcado}.`;
}

/* --------------------------------------------------------------- pintado */

const DIF = { novice: 'verde', easy: 'verde', intermediate: 'azul', advanced: 'roja', expert: 'negra', freeride: 'itinerario' };
const DIF_TXT = { novice: 'debutantes', easy: 'fácil', intermediate: 'media', advanced: 'difícil', expert: 'muy difícil', freeride: 'itinerario' };
const ESTADO_CLASE = { punto: 'buena', polvo: 'buena', fria: 'buena', blanda: 'regular', apelmazada: 'regular', dura: 'mala', pesada: 'mala' };

function mapa(pano, ruta, sel, lamina) {
  const W = pano.ancho, H = pano.alto;
  const d = l => l.map((pt, k) => `${k ? 'L' : 'M'}${pt[0]} ${pt[1]}`).join('');
  const fondo = pano.pistas.map(p => p.l.map(l => `<path d="${d(l)}"/>`).join('')).join('');
  const anclas = [];
  const puntos = [];
  const esqui = ruta.bloques.filter(b => !b.comida);
  const capas = esqui.map((b, k) => {
    const lineas = b.pistas.flatMap(p => p.idx.flatMap(i => pano.pistas[i].l));
    // ancla: la llegada del remonte, o el punto más alto de sus pistas
    let a = null;
    for (const l of lineas) for (const pt of l) { puntos.push(pt); if (!a || pt[1] < a[1]) a = pt; }
    const rem = b.remonte ? pano.remontes[b.remonte.i] : null;
    if (rem?.cima) a = [rem.cima[0], rem.cima[1]];
    if (rem) for (const l of rem.l) puntos.push(...l);
    // Dos tramos seguidos con la misma llegada (antes y después de comer):
    // el número se desplaza para que no tape al anterior.
    const prev = anclas.at(-1);
    if (a && prev && Math.hypot(a[0] - prev[0], a[1] - prev[1]) < 30) a = [prev[0] + 40, prev[1]];
    anclas.push(a);
    return `<g class="rt-capa${sel === k ? ' is-sel' : ''}" data-k="${k}">
      ${rem ? rem.l.map(l => `<path class="rt-remonte" d="${d(l)}"/>`).join('') : ''}
      ${lineas.map(l => `<path class="rt-pista" d="${d(l)}"/>`).join('')}
    </g>`;
  }).join('');
  const enlaces = anclas.slice(1).map((a, k) => {
    const b = anclas[k];
    if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) < 60) return '';
    const mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - 60;
    return `<path class="rt-enlace" d="M${b[0]} ${b[1]}Q${mx} ${my} ${a[0]} ${a[1]}"/>`;
  }).join('');
  const marcas = anclas.map((a, k) => (a ? `<g class="rt-marca${sel === k ? ' is-sel' : ''}" transform="translate(${a[0]} ${a[1]})">
      <circle r="17"/><text dy="6">${k + 1}</text></g>` : '')).join('');

  // Encuadre: la zona de la ruta con margen, nunca más estrecho que un
  // 45 % de la estación y con proporción 16:10. Así la ruta se lee, y el
  // relieve de alrededor sigue dando contexto.
  puntos.push(...anclas.filter(Boolean));
  let x0 = Math.min(...puntos.map(p => p[0])), x1 = Math.max(...puntos.map(p => p[0]));
  let y0 = Math.min(...puntos.map(p => p[1])), y1 = Math.max(...puntos.map(p => p[1]));
  const m = 90;
  x0 -= m; x1 += m; y0 -= m; y1 += m;
  let w = Math.max(x1 - x0, W / 2.2), h = Math.max(y1 - y0, w / 1.6);
  w = Math.max(w, h * 1.6);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  w = Math.min(w, W); h = Math.min(h, H);
  const vx = Math.max(0, Math.min(W - w, cx - w / 2)), vy = Math.max(0, Math.min(H - h, cy - h / 2));
  const vb = `${vx.toFixed(0)} ${vy.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`;
  return `<div class="rt-mapa" style="aspect-ratio:${w.toFixed(0)} / ${h.toFixed(0)}">
    <svg viewBox="${vb}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      ${lamina ? `<image href="${lamina}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>` : ''}
      <g class="rt-fondo">${fondo}</g>${capas}${enlaces}${marcas}
    </svg>
  </div>`;
}

/**
 * opciones: { fecha, iAhora, nivel, inicio, sel, lamina,
 *             alCambiar({fecha?, nivel?, inicio?, sel?}), alVerHora(i) }
 */
export function pintaRuta(cont, doc, pano, sol, normaliza, op) {
  if (!doc || !sol) { cont.innerHTML = ''; cont.hidden = true; return; }
  cont.hidden = false;
  const dias = diasDisponibles(doc, op.iAhora);
  if (!dias.length) { cont.innerHTML = ''; return; }
  const fecha = dias.some(d => d.fecha === op.fecha) ? op.fecha : dias[0].fecha;
  const ruta = calculaRuta(doc, pano, sol, normaliza, { ...op, fecha });
  const nEsqui = (ruta?.bloques || []).filter(b => !b.comida).length;
  const sel = Math.min(op.sel ?? 0, Math.max(0, nEsqui - 1));

  const seg = (grupo, lista, activo, attr) => `<div class="pv-seg" role="group" aria-label="${grupo}">
    ${lista.map(x => `<button type="button" data-${attr}="${x.id}" aria-pressed="${x.id === activo}">${esc(x.etq)}</button>`).join('')}</div>`;

  let n = 0;
  const esqui = (ruta?.bloques || []).filter(b => !b.comida);
  const bloques = (ruta?.bloques || []).map(b => {
    if (b.comida) {
      return `<li class="rt-comida"><span class="rt-hora">${b.desde}–${b.hasta} h</span>
        <span>Pausa para comer${b.peor ? ': es la hora en que peor está la nieve de tu ruta' : ''}.</span></li>`;
    }
    const k = n++;
    const e = ESTADOS[b.estado] || ESTADOS.blanda;
    const pistas = b.pistas.map(p => `<li>
      <i class="mu-dif__p mu-dif__t--${DIF[p.dificultad] || 'sin'}" aria-hidden="true"></i>
      <span class="rt-pista__n">${esc(p.nombre)}</span>
      <span class="rt-pista__d">${esc(DIF_TXT[p.dificultad] || '')} · ${p.z_alta}→${p.z_baja} m</span>
      <span class="rt-pista__s" title="Horas de sol directo en la salida de la pista con cielo despejado">☀ ${hhmm(p.horasSol.entra)}–${hhmm(p.horasSol.sale)}</span>
    </li>`).join('');
    return `<li class="rt-bloque${k === sel ? ' is-sel' : ''}" data-k="${k}">
      <button type="button" class="rt-bloque__cab" data-k="${k}" aria-expanded="${k === sel}">
        <span class="rt-num" aria-hidden="true">${k + 1}</span>
        <span class="rt-hora">${b.desde}–${b.hasta} h</span>
        <span class="rt-donde">${esc(b.nombre)} <small>cara ${esc(b.cara)}</small></span>
        <span class="rt-estado rt-estado--${ESTADO_CLASE[b.estado] || 'regular'}"><i aria-hidden="true">${NIVELES[ESTADO_CLASE[b.estado] === 'buena' ? 0 : ESTADO_CLASE[b.estado] === 'mala' ? 2 : 1].simbolo}</i>${esc(e.etq)}</span>
      </button>
      <div class="rt-bloque__cuerpo">
        <p class="rt-porque">${esc(porQue(b, ruta.regimen, k, esqui.length, esqui[k - 1]))}</p>
        ${b.remonte ? `<p class="rt-sube">Sube por <b>${esc(b.remonte.nombre)}</b> · ${b.remonte.z_base}→${b.remonte.z_cima} m</p>` : ''}
        <ul class="rt-pistas">${pistas}</ul>
        <button type="button" class="rt-ver" data-i="${b.i}">Ver la montaña a las ${b.desde} h</button>
      </div>
    </li>`;
  }).join('');

  cont.innerHTML = `
    <header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--est">Estimado</span> Recomendación COTA</p>
      <h2 class="mu-cap__tit">${esc(ruta?.titular || 'Sin ruta para este día')}</h2>
      <div class="pv-controles rt-controles">
        <div class="pv-dias" role="tablist" aria-label="Día">
          ${dias.map(d => `<button type="button" role="tab" data-fecha="${d.fecha}" aria-selected="${d.fecha === fecha}">${esc(d.corto)}</button>`).join('')}
        </div>
        <div class="rt-grupo"><span class="rt-grupo__etq">Empiezo en</span>${seg('Empiezo en', ENTRADAS, op.inicio, 'inicio')}</div>
        <div class="rt-grupo"><span class="rt-grupo__etq">Nivel</span>${seg('Nivel', NIVELES_ESQUI, op.nivel, 'nivel')}</div>
      </div>
    </header>
    ${nEsqui ? `<div class="rt-cuerpo">
      <ol class="rt-linea">${bloques}</ol>
      <div class="rt-mapa-wrap">${mapa(pano, ruta, sel, op.lamina)}
        <p class="rt-mapa__nota">La ruta sobre la montaña: cada número es un tramo del día y
          su remonte; la línea discontinua, el paso de uno a otro.</p></div>
    </div>` : '<p class="pv-nota">No hay pistas de este nivel con datos para este día.</p>'}
    <p class="pv-nota">Criterio COTA, sin validar contra observación: el estado de la nieve se estima con el sol
      que recibe cada ladera (relieve real del MDT05, sombra de los picos incluida) y la temperatura a su
      altitud. Supone la estación innivada. No es el parte de la estación ni evalúa el riesgo de aludes.</p>`;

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
