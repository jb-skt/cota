/* COTA · zona de travesía de la estación que se está mirando.
 *
 * Travesía y Planifica tu travesía existen para la Val d'Aran (Baqueira) y,
 * desde el 2026-12-13, para el Valle de Tena (Formigal). Cada estación dice
 * en `datos.js → ESTACIONES[…].travesia` de dónde salen sus datos
 * (construccion/travesia_zona.py los escribe ahí), qué cima se abre al
 * entrar y qué boletín de aludes vale. Sin estación con Travesía, Baqueira.
 *
 * Boletines:
 *   · icgc: el ICGC da grado y zonas en directo (travesia_tiempo.js →
 *     pideBoletin); además, Lauegi para Arán.
 *   · aemet: el del Pirineo aragonés, de AEMET y el Gobierno de Aragón. Lo
 *     lee el pipeline (pipeline/boletin_aludes.py) y lo pinta aludes.js, por
 *     zonas del boletín. Si no está leído o ha caducado, se enlaza.
 */

import { estacionCon, vaSinParametro } from './datos.js';

const A = (url, texto) => `<a href="${url}" target="_blank" rel="noopener">${texto}</a>`;
const AEMET = 'https://www.aemet.es/es/eltiempo/prediccion/montana/boletin_peligro_aludes';
// Sólo la portada: su aviso legal (§7) no admite enlaces a páginas interiores.
const ARAGON = 'https://aludes.aragon.es/';
const METEO_AD = 'https://www.meteo.ad/es/estadonieve/general';

const AEMET_NEVADA = 'https://www.aemet.es/es/eltiempo/prediccion/montana?w=&p=nev1';

export const BOLETINES = {
  icgc: {
    directo: true,
    enlace: `${A('https://bpa.icgc.cat/', 'ICGC')} o ${A('https://lauegi.report/', 'Lauegi')}`,
    aviso: `${A('https://lauegi.report/', 'Centre de Lauegi d’Aran')} (Arán) y ${A('https://bpa.icgc.cat/', 'ICGC')} (Pirineo catalán)`,
    pie: 'Boletín de aludes: ICGC, en directo.',
  },
  aemet: {
    directo: false,
    aragon: true,          // aludes.js
    enlace: `${A(AEMET, 'AEMET')} o ${A(ARAGON, 'aludes.aragon.es')}`,
    aviso: `${A(AEMET, 'AEMET')} y ${A(ARAGON, 'Gobierno de Aragón')} (Pirineo aragonés)`,
    pie: 'Boletín de aludes: AEMET y Gobierno de Aragón.',
  },
  andorra: {
    directo: false,
    quien: 'el del Servei Meteorològic d’Andorra',
    enlace: A(METEO_AD, 'meteo.ad'),
    aviso: `${A(METEO_AD, 'Servei Meteorològic d’Andorra')} (Andorra)`,
    pie: 'Boletín de aludes: Servei Meteorològic d’Andorra, enlazado (COTA no lo lee).',
  },
  // Sierra Nevada (2026-12-14): no hay boletín de aludes oficial. AEMET sólo
  // los publica para el Pirineo, Guadarrama, Picos de Europa y el Cordel.
  // Se dice, y se enlaza su predicción de montaña, que sí la hay.
  ninguno: {
    directo: false,
    enlace: A(AEMET_NEVADA, 'la predicción de montaña de AEMET'),
    frase: `no se publica ninguno oficial para Sierra Nevada. Sin boletín no hay grado: no significa peligro bajo. Antes de salir, mira al menos ${A(AEMET_NEVADA, 'la predicción de montaña de AEMET')}.`,
    aviso: `no se publica ninguno para Sierra Nevada (AEMET sólo los emite para el Pirineo, Guadarrama, Picos de Europa y el Cordel). Mira al menos ${A(AEMET_NEVADA, 'la predicción de montaña de AEMET')}`,
    pie: 'Boletín de aludes: no se publica ninguno oficial para Sierra Nevada.',
  },
};

/** La zona de travesía de esta visita, con sus rutas relativas a web/. */
export function zonaTravesia() {
  const est = estacionCon('travesia');
  const z = est.travesia;
  return {
    ...z,
    estacion: est.id,
    // Las rutas de datos.js son relativas a mundo/; las páginas piden desde web/.
    prevision: `${est.datos.replace(/^\.\.\//, '')}prevision.json`,
    bol: BOLETINES[z.boletin],
    // Para los enlaces entre Travesía y Planifica: fuera de Baqueira llevan
    // la estación, y así valen también en otra pestaña o compartidos.
    q: vaSinParametro(est.id, 'travesia') ? '' : `estacion=${est.id}`,
  };
}

/** Une `?estacion=…` a un enlace interno si la zona no es la de Baqueira. */
export function conEstacion(href, z) {
  if (!z.q) return href;
  return `${href}${href.includes('?') ? '&' : '?'}${z.q}`;
}

/** Lo que cambia en el HTML de la página: el boletín del aviso, el pie, el
 *  subtítulo y las capas que sólo existen con el ICGC. */
export function aplicaZona(z) {
  const aviso = document.getElementById('avisoBoletin');
  if (aviso) aviso.innerHTML = z.bol.aviso;
  const pie = document.getElementById('pieBoletin');
  if (pie) pie.textContent = z.bol.pie;
  const campo = document.getElementById('campoCima');
  if (campo) {
    const ej = z.ejemplos.split(', ');
    campo.placeholder = `Cima, refugio o lugar (${ej.at(-2)}, ${ej.at(-1)}…)`;
  }
  const donde = document.getElementById('zonaNombre');
  if (donde) donde.textContent = z.nombre;
  for (const el of document.querySelectorAll('[data-solo-boletin]')) el.hidden = el.dataset.soloBoletin !== z.boletin;
  for (const a of document.querySelectorAll('a[data-con-estacion]')) a.href = conEstacion(a.getAttribute('href'), z);
  // Sin ortofoto en la zona (Andorra): la capa empieza apagada y lo dice.
  if (z.sinOrtofoto) {
    const orto = document.getElementById('optOrto');
    if (orto) {
      orto.checked = false;
      orto.parentElement.append(`, no cubre ${z.sinOrtofoto}`);
    }
    const sat = document.querySelector('#fondo button[data-fondo="satelite"]');
    if (sat) sat.title = `La ortofoto PNOA no cubre ${z.sinOrtofoto}`;
  }
}
