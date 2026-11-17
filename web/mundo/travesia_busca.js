/* COTA · buscador de Travesía (sin DOM).
 *
 * Se escribe una cima, un refugio o un lugar («Beret», «Vielha», «Orri») y
 * se elige entre lo que coincide, en tres grupos: zonas (salidas de
 * camptocamp y pueblos), cimas y refugios.
 *
 * Una zona son las salidas de itinerarios que hay cerca del lugar y las
 * cimas a las que llegan sus itinerarios reseñados
 * (datos/travesia_zonas.json, de construccion/travesia_zonas.py). Si de
 * ninguna sale un itinerario conocido, las cimas cercanas en línea recta, y
 * la página lo dice así.
 */

/** Minúsculas, sin acentos ni signos: «Pòrt d'Aulà» → «port d aula». */
export const normal = t => String(t ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function distM(a, b) {
  const R = 6371000, f = Math.PI / 180;
  const dLa = (b.lat - a.lat) * f, dLo = (b.lon - a.lon) * f;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * f) * Math.cos(b.lat * f) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Radio de una zona: alrededor de una salida, las otras salidas del mismo
 *  sitio (Plan de Beret y l'Orri están a 2,5 km); alrededor de un pueblo,
 *  las salidas a las que se llega desde él. Convención COTA. */
export const RADIO_SALIDA_M = 2600;
export const RADIO_PUEBLO_M = 4000;
export const RADIO_CIMAS_M = 5000;      // sólo si no sale ningún itinerario conocido

const nombreCima = c => (c.alias ? `${c.nombre} (${c.alias})` : c.nombre);
const miles = n => Math.round(n).toLocaleString('es-ES');
const TIPO_REF = { guardado: 'Refugio guardado', libre: 'Refugio libre', cabana: 'Cabaña o abrigo' };

/** Todo lo que se puede buscar, con el texto normalizado por el que se busca. */
export function indiceBusqueda({ cimas = [], refugios = [], salidas = [], pueblos = [] }) {
  const ind = [];
  for (const s of salidas) {
    const n = s.cimas.length;
    ind.push({ tipo: 'zona', clave: `salida:${s.id}`, nombre: s.nombre,
               detalle: `Salida, ${miles(s.z)} m. ${n ? `${n} ${n === 1 ? 'cima' : 'cimas'} con itinerario` : 'Sin cimas de Travesía reseñadas'}`,
               texto: normal(s.nombre) });
  }
  // Un pueblo con una salida del mismo nombre al lado es la misma zona: queda la salida.
  const vistos = new Set();
  for (const p of pueblos) {
    const t = normal(p.nombre);
    if (vistos.has(t)) continue;
    vistos.add(t);
    if (salidas.some(s => distM(s, p) < 1500 && (normal(s.nombre).includes(t) || t.includes(normal(s.nombre))))) continue;
    ind.push({ tipo: 'zona', clave: `pueblo:${p.nombre}`, nombre: p.nombre, detalle: 'Pueblo', texto: t });
  }
  for (const c of cimas) {
    ind.push({ tipo: 'cima', clave: c.nombre, nombre: nombreCima(c), detalle: `Cima, ${miles(c.z)} m`,
               texto: normal(`${c.nombre} ${c.alias || ''}`) });
  }
  for (const r of refugios) {
    if (!r.nombre) continue;
    ind.push({ tipo: 'refugio', clave: r.id, nombre: r.nombre,
               detalle: `${TIPO_REF[r.tipo] || 'Refugio'}${r.ele ? `, ${miles(r.ele)} m` : ''}`,
               texto: normal(r.nombre) });
  }
  return ind;
}

/** 0: empieza por lo escrito; 1: cada palabra escrita empieza una palabra
 *  del nombre; 2: está dentro de alguna; null: no coincide. */
function nota(texto, palabras, q) {
  if (texto.startsWith(q)) return 0;
  const suyas = texto.split(' ');
  let prefijo = true;
  for (const p of palabras) {
    if (suyas.some(w => w.startsWith(p))) continue;
    if (p.length >= 3 && texto.includes(p)) { prefijo = false; continue; }
    return null;
  }
  return prefijo ? 1 : 2;
}

export const GRUPOS = [['zona', 'Zonas y salidas'], ['cima', 'Cimas'], ['refugio', 'Refugios']];

/** Lo que coincide con `texto`, por grupos: [{ tipo, titulo, items }]. */
export function busca(ind, texto, { porGrupo = 6 } = {}) {
  const q = normal(texto);
  if (!q) return [];
  const palabras = q.split(' ');
  const hits = [];
  for (const it of ind) {
    const n = nota(it.texto, palabras, q);
    if (n != null) hits.push({ it, n });
  }
  hits.sort((a, b) => a.n - b.n || a.it.texto.length - b.it.texto.length || a.it.nombre.localeCompare(b.it.nombre, 'es'));
  return GRUPOS.map(([tipo, titulo]) => {
    const todos = hits.filter(h => h.it.tipo === tipo);
    return { tipo, titulo, items: todos.slice(0, porGrupo).map(h => h.it), mas: Math.max(0, todos.length - porGrupo) };
  }).filter(g => g.items.length);
}

/** La zona de una clave del índice: el lugar, sus salidas cercanas (cada una
 *  con sus cimas) y, si ninguna lleva a una cima, las cimas en línea recta. */
export function zonaDe(clave, { salidas = [], pueblos = [], cimas = [] }) {
  const [tipo, ...resto] = String(clave).split(':');
  const id = resto.join(':');
  const centro = tipo === 'salida' ? salidas.find(s => s.id === id)
    : tipo === 'pueblo' ? pueblos.find(p => p.nombre === id) : null;
  if (!centro) return null;
  const radio = tipo === 'salida' ? RADIO_SALIDA_M : RADIO_PUEBLO_M;
  const cerca = salidas.map(s => ({ s, d: distM(centro, s) }))
    .filter(x => x.d <= radio)
    .sort((a, b) => (b.s === centro) - (a.s === centro) || (b.s.cimas.length > 0) - (a.s.cimas.length > 0) || a.d - b.d);
  const conCimas = new Set(cerca.flatMap(x => x.s.cimas.map(c => c.nombre)));
  const enRecta = conCimas.size ? [] : cimas.map(c => ({ c, d: distM(centro, c) }))
    .filter(x => x.d <= RADIO_CIMAS_M).sort((a, b) => a.d - b.d).slice(0, 8);
  return {
    clave, tipo, nombre: centro.nombre, z: centro.z ?? null, lat: centro.lat, lon: centro.lon,
    salidas: cerca, cimas: [...conCimas], enRecta,
  };
}

/** Las salidas desde las que algún itinerario reseñado llega a esta cima. */
export function salidasDeCima(nombre, salidas = []) {
  return salidas.filter(s => s.cimas.some(c => c.nombre === nombre))
    .map(s => ({ s, itinerarios: s.cimas.find(c => c.nombre === nombre).itinerarios }))
    .sort((a, b) => b.itinerarios - a.itinerarios || a.s.nombre.localeCompare(b.s.nombre, 'es'));
}
