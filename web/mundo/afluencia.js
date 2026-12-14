/* COTA · colas en los remontes.
 *
 * Cuánto se espera en cada remonte a cada hora. HOY NO SE MIDE: no hay
 * fuente de afluencia conectada, así que se usa una estimación declarada,
 * pensada para no engañar (minutos pequeños, siempre rotulados como
 * «estimada») y para que el plan del día tenga en cuenta lo evidente: el
 * primer remonte desde el aparcamiento se llena a primera hora, el fin de
 * semana hay más gente y los núcleos (Baqueira 1800) cargan a media mañana.
 *
 * PREPARADO PARA MEDIRLO. Cuando haya una fuente (webcams, tornos, el
 * parte de la estación), el exportador la mete en prevision.json, en el
 * campo `afluencia`, y manda ella. Formato:
 *
 *   "afluencia": {
 *     "generado_en": "2027-01-10T09:40:00Z",
 *     "fuente": "webcams | tornos | parte de la estación | …",
 *     "remontes": { "TSD Dossau": { "09": 4, "10": 7, … }, … },   // min de cola
 *     "sectores": { "beret": 0.6, "baqueira": 0.9, … }            // carga 0..1
 *   }
 *
 * Los minutos por remonte y hora sustituyen a la estimación; la carga por
 * sector, si no hay dato del remonte, la escala (0 = vacío, 1 = a tope).
 */

import { partes } from './prevision.js';

// Remontes que salen de un aparcamiento: los primeros que coge todo el mundo.
const DE_ACCESO = new Set(['TC Baqueira I', 'TC Baqueira II', 'TSD Bosque', 'TSD Dera Reina',
  'TSD Clot de Os', 'TSD Bonaigua', 'TSD Jorge Jordana', 'TSD Jesús Serra',
  // Sierra Nevada: las dos telecabinas de Pradollano y el telesilla de Los Peñones.
  'Telecabina Al-Ándalus', 'Telecabina Borreguiles', 'Telesilla Virgen de las Nieves',
  // Grandvalira: lo que sube de cada pueblo y de cada aparcamiento de puerto.
  'TC Funicamp 1', 'TC8 Canillo', 'TC10 Tarter', 'TSD4 Tarter', 'TC8 Soldeu', 'TSD6 Soldeu',
  'TSD6 Pic Blanc', 'TSD6 Font Negre', 'TSD4 Pas de la Casa', 'TC10 Els Pioners',
  // Astún-Candanchú: lo que sale de los aparcamientos de cada una.
  'Pista Grande I', 'Pista Grande II', 'Tobazo', 'Alto Aragón', 'Reina Sofía',
  'Telesilla Pastores', 'Telesilla Truchas', 'Telesilla Cima Raca',
  // Formigal: Sextas, El Cantal (Sarrios), Anayet y el Portalet.
  'Sallent', 'Furco', 'Collado', 'Lanuza', 'Sarrios', 'Anayet', 'Garmet', 'Espelunciecha',
  // Cerler: la telecabina de Benasque, El Molino en el pueblo y Ampriu.
  'Telecabina Benasque - Cerler', 'Telesilla El Molino', 'Telesilla Ampriu', 'Telesilla Basibé']);
// El núcleo de Baqueira 1800, donde coinciden los que suben de 1500 y los de
// Orri, y el de Borreguiles, donde dejan las dos telecabinas.
const NUCLEO = new Set(['TSD Mirador', 'TSD Pla de Baqueira', 'TSD Era Cabana', 'TSD Jorge Jordana',
  'Telesilla Veleta', 'Telesilla Emile Allais', 'Telesilla Borreguiles I',
  // Grandvalira: Espiolets (Soldeu) y la base de Grau Roig, donde se cruzan los
  // dos lados del dominio.
  'TSD6 Tosa Espiolets', 'TSD6 Solana', 'TSD4 Cubil', 'TSD Coma Blanca',
  // Cerler: Cota 2.000, donde salen el Cogulla y el Sarrau.
  'Telesilla Cogulla', 'Telesilla Sarrau']);

/**
 * Minutos de cola en un remonte.
 * @param r       remonte (de pistas_sol.json)
 * @param minuto  minuto del día (0–1439), hora local de la estación
 * @param fecha   «2027-01-10»
 * @param medida  contenido de afluencia.json, o null
 * @returns {{ min: number, medida: boolean }}
 */
export function espera(r, minuto, fecha, medida) {
  const hh = String(Math.floor(minuto / 60)).padStart(2, '0');
  const dato = medida?.remontes?.[r.nombre]?.[hh];
  if (dato != null) return { min: dato, medida: true };

  let min = 1;
  if (DE_ACCESO.has(r.nombre) && minuto < 10 * 60 + 30) min += 4;
  if (NUCLEO.has(r.nombre) && minuto >= 10 * 60 + 30 && minuto < 12 * 60 + 30) min += 2;
  const p = partes(`${fecha}T00:00`);
  if (p.corto === 'sáb' || p.corto === 'dom') min *= 2;
  const carga = medida?.sectores?.[r.sector];
  if (carga != null) min *= 0.5 + carga;
  return { min: Math.round(min), medida: false };
}

/* Horario: primera subida a las 9:00, última a las 16:30, remontes cerrados
 * a las 17:00. Es el horario habitual de temporada, no el oficial del día.
 * En minutos del día. Los usa el plan (ruta.js). */
export const ABRE = 9 * 60, ULTIMA_SUBIDA = 16 * 60 + 30, CIERRA = 17 * 60;

/* Velocidad de línea de un remonte, m/s, por su tipo: desembragable (TSD) y
 * telecabina 5, telesilla fijo (TS) 2,3, telesquí 3, telecuerda 2, cinta 0,6.
 * Valores habituales, no los del fabricante de cada uno. Donde el nombre no
 * dice el tipo (Sierra Nevada), `rapido` sale de OpenStreetMap. */
export function velocidadLinea(r) {
  if (r.tipo === 'gondola') return 5;
  if (r.tipo === 'chair_lift') return r.rapido || /^TSD/.test(r.nombre) ? 5 : 2.3;
  if (r.tipo === 'magic_carpet') return 0.6;
  if (r.tipo === 'rope_tow') return 2;
  return 3;                                   // telesquís
}
