/* COTA · selector de estación en la cabecera.
 *
 * Control segmentado del libro de marca (§12, «selector temporal»: el mismo
 * `.mu-seg` de «Por tramos | Hora a hora»). Se pinta en `#selEstacion` de
 * cada página, con una opción por panorama: Baqueira Beret | Formigal |
 * Panticosa (las dos últimas son la misma estación y la misma previsión, con
 * un panorama por dominio). La elección se recuerda en el navegador y lleva
 * a la portada de esa estación. En las páginas que sólo existen para Baqueira (plan,
 * modelos, travesía) el contenedor lleva `data-fija`: marca Baqueira, que es
 * lo que enseñan, y elegir otra lleva a su portada.
 */

import { ESTACIONES, PILOTO, estacionActual } from './datos.js';

function guarda(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* modo privado: sin memoria */ }
}

/** Dirección de la portada de una estación (y zona, si tiene varias). */
export function urlEstacion(id, zona = null) {
  const q = new URLSearchParams();
  if (id !== PILOTO) q.set('estacion', id);
  if (zona) q.set('zona', zona);
  const s = q.toString();
  return `./${s ? `?${s}` : ''}`;
}

export function vaA(id, zona = null) {
  guarda('cota.estacion', id);
  if (zona) guarda(`cota.zona.${id}`, zona);
  location.href = urlEstacion(id, zona);
}

export function pintaSelector(cont = document.getElementById('selEstacion')) {
  if (!cont) return;
  const est = estacionActual(cont.dataset.fija || null);
  cont.classList.add('mu-seg', 'mu-estaciones');
  cont.setAttribute('role', 'group');
  cont.setAttribute('aria-label', 'Estación');
  const opciones = Object.entries(ESTACIONES).flatMap(([id, e]) => {
    const zonas = Object.entries(e.zonas);
    return zonas.length > 1
      ? zonas.map(([zona, z]) => ({ id, zona, nombre: z.nombre, titulo: `${z.nombre} (${e.nombre})` }))
      : [{ id, zona: null, nombre: e.nombre, titulo: e.nombre }];
  });
  const marcada = o => o.id === est.id && (o.zona == null || o.zona === est.zona);
  cont.innerHTML = opciones.map(o =>
    `<button type="button" data-estacion="${o.id}"${o.zona ? ` data-zona="${o.zona}"` : ''}` +
    ` title="${o.titulo}" aria-pressed="${marcada(o)}">${o.nombre}</button>`).join('');
  cont.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-estacion]');
    if (!b || b.getAttribute('aria-pressed') === 'true') return;
    vaA(b.dataset.estacion, b.dataset.zona || null);
  });
}

pintaSelector();
