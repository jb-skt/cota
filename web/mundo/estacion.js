/* COTA · tu estación en la cabecera.
 *
 * Hasta el 2026-12-14 la cabecera tenía un buscador de estación (lo pidió
 * Javier el 2026-10-28). Desde entonces es un botón con el nombre de la
 * estación que abre la pantalla de elección (eleccion.js), donde también se
 * busca por estación, valle, pueblo o sector. La primera visita a la portada
 * la abre sola (el <script> del <head> de index.html marca
 * `data-eleccion="primera"`).
 */

import { ESTACIONES, PILOTO, estacionActual, estacionCon, vaSinParametro } from './datos.js';

/** Dirección de la portada de una estación, zona y sector. Las zonas con
 *  página propia (`pagina` en ESTACIONES: formigal.html, sierra-nevada.html) van
 *  a ella; Baqueira, a la portada, con `?estacion=` si tu estación es otra
 *  (sin él, la portada abriría tu estación). */
export function urlEstacion(id, zona = null, sector = null) {
  const zonas = ESTACIONES[id].zonas;
  const z = zonas[zona] ? zona : Object.keys(zonas)[0];
  const pagina = zonas[z].pagina || '';
  const q = new URLSearchParams();
  if (!pagina && !vaSinParametro(id)) q.set('estacion', id);
  if (!pagina && zona && Object.keys(zonas).length > 1) q.set('zona', zona);
  if (sector) q.set('sector', sector);
  const s = q.toString();
  return `./${pagina}${s ? `?${s}` : ''}`;
}

const eleccion = () => import('./eleccion.js');

/** El botón de la cabecera: el nombre de la estación que enseña la página.
 *  En plan, webcams y modelos, si tu estación no tiene esa sección la página
 *  enseña Baqueira (datos.js → estacionCon), y el botón también. */
function botonEstacion(boton = document.getElementById('botonEstacion')) {
  if (!boton) return;
  const pagina = location.pathname.split('/').pop();
  const aqui = SECCION[pagina] || (pagina === 'planifica.html' ? 'travesia' : null);
  const est = aqui ? estacionCon(aqui) : estacionActual();
  boton.querySelector('b').textContent = est.zonas[est.zona].nombre;
  boton.addEventListener('click', () => eleccion().then(m => m.abreEleccion()));
}

/** Menú de la cabecera en el teléfono: es una tira que se recorre de lado.
 *  Mientras quede menú a la derecha, el borde se desvanece (CSS, data-fin);
 *  y la sección de la página en la que se está, se lleva a la vista. */
function bordeMenu(nav = document.querySelector('.mu-nav')) {
  if (!nav) return;
  const mira = () => {
    const fin = nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 4;
    nav.toggleAttribute('data-fin', fin);
  };
  const actual = nav.querySelector('[aria-current="page"]');
  if (actual && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft = Math.max(0, actual.offsetLeft - nav.clientWidth / 2 + actual.offsetWidth / 2);
  }
  nav.addEventListener('scroll', mira, { passive: true });
  addEventListener('resize', mira, { passive: true });
  // Fuera de Baqueira se esconden entradas del menú (menuDeEstacion).
  new MutationObserver(mira).observe(nav, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  mira();
}

const SECCION = { 'plan.html': 'plan', 'webcams.html': 'webcams', 'modelos.html': 'modelos', 'travesia.html': 'travesia' };

/** El menú de la estación que se está mirando: fuera las secciones que no
 *  tiene, y las demás con `?estacion=…`, para que el enlace valga también en
 *  otra pestaña. Si la página abierta no existe para esa estación (Travesía,
 *  hoy sólo en la Val d'Aran), enseña Baqueira y el menú se queda igual. */
function menuDeEstacion(nav = document.querySelector('.mu-nav')) {
  const est = estacionActual();
  if (!nav || (est.id === PILOTO && vaSinParametro(PILOTO))) return;
  const aqui = SECCION[nav.querySelector('[aria-current="page"]')?.getAttribute('href')];
  if (aqui && !est.tiene.includes(aqui)) return;
  const portada = urlEstacion(est.id, est.zona);
  for (const a of nav.querySelectorAll('a')) {
    const href = a.getAttribute('href'), seccion = SECCION[href];
    if (seccion && !est.tiene.includes(seccion)) a.hidden = true;
    else if (seccion) a.href = `${href}?estacion=${est.id}`;
    else if (href.startsWith('./#')) a.href = portada + href.slice(2);
  }
  const marca = document.querySelector('.mu-marca[href="./"]');
  if (marca) marca.href = portada;
}

botonEstacion();
bordeMenu();
menuDeEstacion();
if (document.documentElement.dataset.eleccion === 'primera') eleccion().then(m => m.abreEleccion({ primera: true }));
else {
  try { if (sessionStorage.getItem('cota.aviso')) eleccion().then(m => m.avisoGuardada()); } catch { /* sin almacenamiento */ }
}
