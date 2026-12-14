/* COTA · buscador de estación en la cabecera.
 *
 * Lo pidió Javier el 2026-10-28 en lugar del selector segmentado. Es el
 * buscador que la cabecera tuvo hasta el 2026-10-14 (mismo aspecto), ahora
 * con resultados: se escribe una estación, una zona o un sector («Anayet»,
 * «Beret», «Sallent») y se elige con el ratón o con el teclado (flechas,
 * Intro, Esc), como un combobox de ARIA. Al enfocarlo sin escribir enseña
 * todas las estaciones, para que se sepa cuáles hay.
 *
 * Elegir lleva a la portada de esa estación (y abre el sector, si se buscó
 * un sector) y se recuerda mientras dura la visita.
 */

import { ESTACIONES, PILOTO, estacionActual } from './datos.js';

// Sólo mientras dura la visita (sessionStorage): desde el 2026-11-14 la
// portada abre siempre en Baqueira, la estación piloto, y quien eligió otra
// la conserva al pasar de una página a otra, no al volver otro día.
function guarda(clave, valor) {
  try { sessionStorage.setItem(clave, valor); } catch { /* modo privado: sin memoria */ }
}

/** Dirección de la portada de una estación, zona y sector. Las zonas con
 *  página propia (`pagina` en ESTACIONES: formigal.html, sierra-nevada.html) van
 *  a ella; Baqueira, a la portada. */
export function urlEstacion(id, zona = null, sector = null) {
  const zonas = ESTACIONES[id].zonas;
  const z = zonas[zona] ? zona : Object.keys(zonas)[0];
  const pagina = zonas[z].pagina || '';
  const q = new URLSearchParams();
  if (!pagina && id !== PILOTO) q.set('estacion', id);
  if (!pagina && zona && Object.keys(zonas).length > 1) q.set('zona', zona);
  if (sector) q.set('sector', sector);
  const s = q.toString();
  return `./${pagina}${s ? `?${s}` : ''}`;
}

export function vaA(id, zona = null, sector = null) {
  guarda('cota.estacion', id);
  if (zona) guarda(`cota.zona.${id}`, zona);
  location.href = urlEstacion(id, zona, sector);
}

const normal = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Una entrada por zona (panorama) y una por sector. */
function entradas() {
  const lista = [];
  for (const [id, e] of Object.entries(ESTACIONES)) {
    for (const [zona, z] of Object.entries(e.zonas)) {
      const varias = Object.keys(e.zonas).length > 1;
      lista.push({ id, zona, sector: null, nombre: z.nombre, detalle: z.region,
                   claves: [z.nombre, e.nombre, ...(z.alias || [])].map(normal) });
      for (const [sid, snombre] of Object.entries(z.sectores || {})) {
        if (normal(snombre) === normal(z.nombre)) continue;   // «Panticosa · Panticosa»
        lista.push({ id, zona, sector: sid, nombre: snombre,
                     detalle: `Sector de ${varias ? z.nombre : e.nombre}`, claves: [normal(snombre)] });
      }
    }
  }
  return lista;
}

/** Coincidencias de `texto`: primero las que empiezan así, después las que
 *  lo contienen. Sin texto, sólo las estaciones. */
function busca(texto, lista) {
  const q = normal(texto);
  if (!q) return lista.filter(x => !x.sector);
  const empieza = lista.filter(x => x.claves.some(c => c.startsWith(q) || c.split(/[\s·'-]+/).some(p => p.startsWith(q))));
  const contiene = lista.filter(x => !empieza.includes(x) && x.claves.some(c => c.includes(q)));
  return [...empieza, ...contiene].slice(0, 8);
}

export function iniciaBuscador(form = document.getElementById('buscador')) {
  if (!form) return;
  const campo = form.querySelector('input');
  const lista = form.querySelector('[role="listbox"]');
  const todas = entradas();
  let res = [], activa = -1;

  const pinta = () => {
    lista.innerHTML = res.length
      ? res.map((r, k) =>
        `<li role="option" id="buscaOp${k}" aria-selected="${k === activa}" data-k="${k}">` +
        `<b>${r.nombre}</b><small>${r.detalle ?? ''}</small></li>`).join('')
      : '<li class="mu-buscador__nada" role="presentation">Ninguna estación con ese nombre</li>';
    lista.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    if (activa >= 0) campo.setAttribute('aria-activedescendant', `buscaOp${activa}`);
    else campo.removeAttribute('aria-activedescendant');
  };
  const cierra = () => {
    lista.hidden = true; activa = -1;
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  };
  const elige = r => { if (r) vaA(r.id, r.zona, r.sector); };
  const actualiza = () => { res = busca(campo.value, todas); activa = res.length ? 0 : -1; pinta(); };

  campo.addEventListener('focus', actualiza);
  campo.addEventListener('input', actualiza);
  campo.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (lista.hidden) actualiza();
      else if (res.length) {
        activa = (activa + (e.key === 'ArrowDown' ? 1 : res.length - 1)) % res.length;
        pinta();
      }
    } else if (e.key === 'Escape') {
      if (!lista.hidden) { e.preventDefault(); e.stopPropagation(); cierra(); }
    }
  });
  form.addEventListener('submit', e => { e.preventDefault(); elige(res[Math.max(activa, 0)]); });
  // pointerdown y no click: el click llega después del blur del campo.
  lista.addEventListener('pointerdown', e => {
    const li = e.target.closest('[data-k]');
    if (li) { e.preventDefault(); elige(res[+li.dataset.k]); }
  });
  campo.addEventListener('blur', cierra);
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
  if (!nav || est.id === PILOTO) return;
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

iniciaBuscador();
bordeMenu();
menuDeEstacion();
