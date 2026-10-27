/* COTA · estaciones.
 *
 * El selector de la cabecera sale de aquí. Hoy hay una sola estación con
 * datos: Baqueira Beret. Añadir otra exige su MDT, su OSM, su proyección del
 * panorama y sus puntos del motor (docs/ROADMAP.md, paso 7); hasta entonces
 * no se lista ninguna más, para no prometer datos que no existen.
 */
export const ESTACIONES = [
  { id: 'baqueira-beret', nombre: 'Baqueira Beret' },
];

export const ESTACION_ACTUAL = ESTACIONES[0].id;

/** Rellena un <select> con las estaciones disponibles. */
export function pintaSelectorEstacion(sel) {
  sel.innerHTML = ESTACIONES.map(e =>
    `<option value="${e.id}"${e.id === ESTACION_ACTUAL ? ' selected' : ''}>${e.nombre}</option>`).join('');
  // Con una sola estación no hay a dónde cambiar: el control dice cuál es y,
  // al pasar por encima, por qué no hay más.
  sel.title = ESTACIONES.length < 2 ? 'Por ahora COTA sólo tiene datos de Baqueira Beret' : '';
}
