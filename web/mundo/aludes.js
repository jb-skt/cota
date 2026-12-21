/* COTA · el boletín de aludes del Pirineo aragonés, para Travesía y Planifica.
 *
 * Los datos: datos/aludes_aragon.json, que escribe pipeline/boletin_aludes.py
 * en cada actualización. Qué zonas del boletín toca cada cima, itinerario y
 * tramo viene en su campo `aludes` (construccion/travesia_aludes.py).
 *
 * Es información de seguridad: el grado sólo se enseña si el boletín está en
 * vigor en el momento de mirar. Caducado, ausente o ilegible, se dice y se
 * enlaza el oficial, sin repetir el grado viejo. Una montaña entre dos zonas
 * enseña las dos.
 */

// Escala europea de peligro de aludes (EAWS), con sus colores oficiales: no
// están en el libro de marca, son los del boletín. Siempre con número y nombre.
export const GRADOS = { 1: ['Débil', '#CCFF66'], 2: ['Limitado', '#FFFF00'], 3: ['Notable', '#FF9900'],
                        4: ['Fuerte', '#FF0000'], 5: ['Muy fuerte', '#A50000'] };

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FUERA_MIN = 10;      // % de la montaña o la ruta sin zona a partir del cual se dice

/** El boletín que dejó la última actualización, o { estado: 'error' }. */
export async function pideBoletinAragon() {
  try {
    const r = await fetch('datos/aludes_aragon.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch {
    return { estado: 'error' };
  }
}

/** Qué se puede decir hoy de una zona. Sólo «vigente» lleva grado. */
export function situacion(b, id, ahora = new Date()) {
  if (b?.estado !== 'ok') return 'sin-leer';
  const z = b.zonas?.[id];
  if (!z) return 'ausente';
  const [desde, hasta] = [Date.parse(z.desde), Date.parse(z.hasta)];
  if (z.ilegible || !(desde < hasta)) return 'ilegible';
  if (+ahora >= hasta) return 'caducado';
  if (+ahora < desde) return 'futuro';
  if (!Array.isArray(z.grados) || !z.grados.length) return 'ilegible';
  if (z.grados.some(g => g.grado !== null && !GRADOS[g.grado])) return 'ilegible';
  return z.grados.some(g => g.grado) ? 'vigente' : 'sin-grado';
}

/** El grado más alto de la zona, el que da título al boletín. */
export const gradoMaximo = z => Math.max(...z.grados.map(g => g.grado || 0));

const metros = m => (m === 'bosque' ? 'el límite del bosque' : `${String(m).replace(/\B(?=(\d{3})+$)/, '.')} m`);
function altitud(g) {
  if (g.desde != null && g.hasta != null) return ` entre ${metros(g.desde)} y ${metros(g.hasta)}`;
  if (g.desde != null) return ` por encima de ${metros(g.desde)}`.replace('de el ', 'del ');
  if (g.hasta != null) return ` por debajo de ${metros(g.hasta)}`.replace('de el ', 'del ');
  return '';
}
const nombreGrado = g => (g.grado ? `${g.grado} (${GRADOS[g.grado][0]})` : g.motivo || 'sin grado');

/** «4 (Fuerte) por encima de 2.200 m; 3 (Notable) por debajo de 2.200 m.»
 *  Vacía si hay un solo grado para toda la zona y todo el periodo. */
export function fraseGrados(grados) {
  if (grados.length === 1 && !altitud(grados[0]) && grados[0].periodo === 'todo') return '';
  const de = p => grados.filter(g => g.periodo === p).map(g => nombreGrado(g) + altitud(g)).join('; ');
  const partes = [['todo', ''], ['primero', 'Primera parte del periodo: '], ['despues', 'Más tarde: ']]
    .map(([p, rotulo]) => (de(p) ? `${rotulo}${de(p)}.` : '')).filter(Boolean);
  return partes.join(' ');
}

const FMT = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** «22 dic a las 17:00», hora de Madrid. */
export function cuando(iso) {
  const p = Object.fromEntries(FMT.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.day} ${p.month.replace('.', '')} a las ${p.hour}:${p.minute}`;
}

/** Las zonas de varios tramos, sin repetir (Planifica). */
export function juntaAludes(lista) {
  const zonas = new Map();
  for (const a of lista) for (const z of a?.zonas || []) zonas.set(z.id, z);
  return { zonas: [...zonas.values()], fuera_pct: Math.max(0, ...lista.map(a => a?.fuera_pct ?? 100)) };
}

const lista = zs => zs.map(z => `«${esc(z.nombre)}»`).join(', ').replace(/, ([^,]*)$/, ' y $1');
const SIN = 'no hay grado: no significa peligro bajo.';

/** `zonas`: las que comparten una misma lectura (casi siempre, una). */
function zonaHtml(b, zonas, enlace, ahora) {
  const z = b.zonas?.[zonas[0].id];
  const s = situacion(b, zonas[0].id, ahora);
  const nombres = lista(zonas);
  const caja = texto => `<div class="tr-bpa"><b>Boletín de aludes (${nombres}):</b> ${texto}</div>`;
  if (s === 'ausente') return caja(`el boletín que ha leído COTA no trae ${zonas.length > 1 ? 'estas zonas' : 'esta zona'}, así que ${SIN} Consulta ${enlace}.`);
  if (s === 'ilegible') return caja(`COTA no ha podido leer el grado de ${zonas.length > 1 ? 'estas zonas' : 'esta zona'}. Míralo en ${enlace}. Sin leerlo ${SIN}`);
  if (s === 'caducado') return caja(`caducado. El último que ha leído COTA valía hasta el ${cuando(z.hasta)}. Sin boletín en vigor ${SIN} Consulta el nuevo en ${enlace}.`);
  if (s === 'futuro') return caja(`el que ha leído COTA empieza a valer el ${cuando(z.desde)}. Hasta entonces, consulta ${enlace}.`);
  const datos = `Boletín oficial de AEMET y el Gobierno de Aragón para ${nombres}. Emitido el ${cuando(z.emitido)}. Válido hasta el ${cuando(z.hasta)}.`;
  if (s === 'sin-grado') return caja(`no da grado (${esc(fraseGrados(z.grados).replace(/\.$/, '') || z.grados[0].motivo)}). ${datos} ${enlace}`);
  const g = gradoMaximo(z);
  const [nombre, color] = GRADOS[g];
  const reparto = fraseGrados(z.grados);
  return `<div class="tr-bpa tr-bpa--vigente">
    <span class="tr-grado" style="--c:${color}">${g}</span>
    <div><b>Peligro de aludes ${g} (${nombre})${reparto ? `, el más alto de ${zonas.length > 1 ? 'estas zonas' : 'la zona'}` : ''}</b>
    ${reparto ? `<p>${esc(reparto)}</p>` : ''}
    <small>${datos}</small>
    ${z.frase ? `<p>${esc(z.frase)}</p>` : ''}
    <small>Boletín completo: ${enlace}</small></div></div>`;
}

/** El boletín de una cima, un itinerario o una ruta.
 *  b: lo de pideBoletinAragon (null mientras llega); aludes: { zonas, fuera_pct }. */
export function boletinAragonHtml(b, aludes, enlace, ahora = new Date()) {
  const caja = texto => `<div class="tr-bpa"><b>Boletín de aludes:</b> ${texto}</div>`;
  const zonas = aludes?.zonas || [];
  if (!zonas.length) {
    return caja(`fuera de las zonas del boletín del Pirineo aragonés, así que ${SIN} El lado francés lo cubre el boletín de Météo-France.`);
  }
  if (!b) return '<div class="tr-bpa">Boletín de aludes: cargando…</div>';
  if (b.estado !== 'ok') {
    const donde = zonas.length > 1 ? `las zonas ${lista(zonas)}` : `la zona ${lista(zonas)}`;
    return caja(`${b.estado === 'pendiente' ? 'COTA no lee todavía el de AEMET y el Gobierno de Aragón.' : 'COTA no lo ha podido leer.'}
      Antes de salir, mira ${donde} en ${enlace}. Sin leerlo ${SIN}`);
  }
  const grado = z => (situacion(b, z.id, ahora) === 'vigente' ? gradoMaximo(b.zonas[z.id]) : 0);
  // Las zonas a las que el boletín dice exactamente lo mismo van en una tarjeta.
  const grupos = new Map();
  for (const z of [...zonas].sort((x, y) => grado(y) - grado(x))) {
    const clave = situacion(b, z.id, ahora) + JSON.stringify({ ...b.zonas?.[z.id], nombre: null });
    grupos.set(clave, [...(grupos.get(clave) || []), z]);
  }
  const notas = [
    grupos.size > 1 ? 'Este terreno está repartido entre varias zonas del boletín. Mira el grado de cada una.' : '',
    aludes.fuera_pct >= FUERA_MIN ? 'Una parte queda fuera de las zonas del boletín (Francia o fondo de valle) y no tiene grado.' : '',
  ].filter(Boolean).join(' ');
  return [...grupos.values()].map(zs => zonaHtml(b, zs, enlace, ahora)).join('')
    + (notas ? `<p class="tr-nota">${notas}</p>` : '');
}

/** La línea del pie de página. */
export function pieAragon(b) {
  return b?.estado === 'ok'
    ? `Boletín de aludes: AEMET y Gobierno de Aragón, leído por COTA el ${cuando(b.leido)}.`
    : 'Boletín de aludes: AEMET y Gobierno de Aragón, enlazado (COTA no lo ha leído).';
}

/** Repinta cuando caduca el boletín, por si la página sigue abierta. */
export function alCaducar(b, repinta, ahora = Date.now()) {
  if (b?.estado !== 'ok') return;
  const finales = Object.values(b.zonas || {}).map(z => Date.parse(z.hasta)).filter(t => t > ahora);
  if (finales.length) setTimeout(() => { repinta(); alCaducar(b, repinta); }, Math.min(Math.min(...finales) - ahora + 1000, 2 ** 31 - 1));
}
