/* COTA · la vida de la estación sobre el mini mundo.
 *
 * Dos cosas, subordinadas al tiempo, que es el protagonista:
 *   1. Los vehículos de cada remonte (silla, cabina, percha), con los
 *      pictogramas del libro de marca (§05). Libro §15: «los remontes solo se
 *      animan cuando su estado está confirmado como abierto». Sin parte
 *      oficial están quietos: identifican el tipo, no el estado.
 *   2. La infraestructura cede al tiempo: donde nieva, llueve o hay niebla o
 *      nube baja, las líneas de ese sector se apagan para que se vea el cielo.
 *
 * Hasta el 2026-12-14 había también esquiadores diminutos con la afluencia
 * estimada. Javier los quitó («no me gustan»): salían con la estación
 * cerrada, porque sólo miraban una temporada supuesta y el horario.
 *
 * Todo lo que se mueve va en un SVG propio (#muVida): el del relieve tiene
 * capa fija y no se vuelve a rasterizar en cada fotograma. Con
 * prefers-reduced-motion nada se mueve.
 */

import { velocidadLinea } from './afluencia.js';

const NS = 'http://www.w3.org/2000/svg';

/* Pictogramas del libro de marca (§05), sin la línea del cable, que ya es la
 * del remonte. `o` es la pinza: el punto que cuelga del cable. */
const VEHICULO = {
  silla:    { d: 'M12 3v8M6 12h12v4H6zM6 16v3m12-3v3', o: [12, 3] },
  cabina:   { d: 'M12 5v4M6 10h12l2 9H4l2-9ZM8 10v5m8-5v5', o: [12, 5], relleno: 'M6 10h12l2 9H4l2-9Z' },
  arrastre: { d: 'M12 3v12m-6 0h12', o: [12, 3] },
  // Del libro (§05), sin el cable: i-lift-platter e i-lift-jbar.
  platillo: { d: 'M12 3v14M7 19a5 2 0 1 0 10 0 5 2 0 1 0-10 0', o: [12, 3] },
  ancla:    { d: 'M12 3v12h5m-2 0v4', o: [12, 3] },
};
const TIPO = { chair_lift: 'silla', mixed_lift: 'silla', gondola: 'cabina', cable_car: 'cabina',
               drag_lift: 'arrastre', 't-bar': 'arrastre', 'j-bar': 'ancla', platter: 'platillo' };
const ESCALA = 0.55;   // 24 px del icono → 13 unidades del panorama

/* Los vehículos de un remonte abierto van a la velocidad de línea de su tipo
 * (la misma del plan del día: desembragable y telecabina 5 m/s, silla fija
 * 2,3, telesquí 3), con la montaña ACELERA veces más deprisa que la realidad.
 * Convención de COTA: sirve para leer la estación, no es una simulación. */
const ACELERA = 6;

const el = (tag, at, padre) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, v);
  padre.appendChild(e);
  return e;
};

/** Azar reproducible (mulberry32) a partir de un texto: el mismo remonte o
 *  la misma hora dan siempre el mismo dibujo. */
function semilla(texto) {
  let h = 1779033703;
  for (const c of texto) h = Math.imul(h ^ c.charCodeAt(0), 3432918353) >>> 0;
  return () => {
    h = (h + 0x6D2B79F5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------ la capa */

export class Vida {
  constructor(svg, pano) {
    this.svg = svg;
    this.pano = pano;
    this.reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    svg.setAttribute('viewBox', `0 0 ${pano.ancho} ${pano.alto}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
    this.capaVeh = el('g', { class: 'vi-vehiculos' }, svg);
    this.uPorMetro = (pano.proyeccion?.px_por_metro || 0.143) * ACELERA;   // unidades del dibujo por m/s
    this.vehiculos(new Set());
  }

  /** Vehículos de cada remonte: de 2 a 5 por sentido según la longitud,
   *  repartidos con holgura irregular. `abiertos`: nombres de remontes con
   *  parte «abierto» confirmado; sólo esos se mueven (libro, §15). Hoy,
   *  ninguno.
   *
   *  Un remonte abierto gira como un cable de verdad: suben los vehículos por
   *  un lado y bajan vacíos por el otro, a la velocidad de línea de su tipo
   *  (una silla fija tarda más del doble que una desembragable). Parado,
   *  sólo se dibuja la ida: identifica el tipo. */
  vehiculos(abiertos) {
    this.capaVeh.replaceChildren();
    for (const r of this.pano.remontes) {
      const tipo = TIPO[r.tipo];
      if (!tipo) continue;                     // cintas y telecuerdas: sin vehículo
      const [x0, y0] = r.base, [x1, y1] = r.cima;
      const largo = Math.hypot(x1 - x0, y1 - y0);
      if (largo < 25) continue;
      const azar = semilla(r.nombre);
      const n = Math.min(5, Math.max(2, Math.round(largo / 90)));
      const desfase = azar();
      const fases = Array.from({ length: n }, (_, k) => ((k + 0.15 + azar() * 0.7) / n + desfase) % 1);
      // Segundos en recorrer la línea a la escala de la montaña.
      const dur = Math.max(6, largo / (velocidadLinea(r) * this.uPorMetro));
      const mueve = abiertos.has(r.nombre) && !this.reducido;
      // La vuelta va por el otro lado del cable: un par de unidades al lado.
      const k = 2.2 / largo, nx = -(y1 - y0) * k, ny = (x1 - x0) * k;
      for (const [j, fase] of fases.entries()) {
        const v = this.vehiculo(tipo, r.sector);
        if (mueve) {
          el('animateMotion', { dur: `${dur.toFixed(1)}s`, repeatCount: 'indefinite',
            begin: `${(-fase * dur).toFixed(1)}s`, path: `M${x0} ${y0}L${x1} ${y1}` }, v);
          const vuelve = this.vehiculo(tipo, r.sector);
          vuelve.classList.add('vi-veh--vuelta');
          const f2 = (fase + 0.5 / n + j * 0.013) % 1;
          el('animateMotion', { dur: `${dur.toFixed(1)}s`, repeatCount: 'indefinite', begin: `${(-f2 * dur).toFixed(1)}s`,
            path: `M${(x1 + nx).toFixed(1)} ${(y1 + ny).toFixed(1)}L${(x0 + nx).toFixed(1)} ${(y0 + ny).toFixed(1)}` }, vuelve);
        } else {
          v.setAttribute('transform',
            `translate(${(x0 + (x1 - x0) * fase).toFixed(1)} ${(y0 + (y1 - y0) * fase).toFixed(1)})`);
        }
      }
    }
  }

  vehiculo(tipo, sector) {
    const v = VEHICULO[tipo];
    const g = el('g', { class: 'vi-veh', 'data-sector': sector }, this.capaVeh);
    const i = el('g', { transform: `scale(${ESCALA}) translate(${-v.o[0]} ${-v.o[1]})` }, g);
    if (v.relleno) el('path', { class: 'vi-relleno', d: v.relleno }, i);
    el('path', { d: v.d }, i);
    return g;
  }
}

/** ¿Manda el tiempo en este sector? Precipitación, niebla, nube baja o
 *  alguna cota dentro de la nube: lo mismo que dibuja la atmósfera. */
export function mandaElTiempo(sec) {
  const cotas = [sec.cotas.baja, sec.cotas.media, sec.cotas.alta];
  return !!sec.niebla || !!sec.capaBaja ||
         cotas.some(c => c.intensidadPrecip > 0.08 || c.enNube);
}

/** Apaga la infraestructura (pistas, remontes, rótulos y vehículos) de los
 *  sectores donde manda el tiempo. */
export function cedeAlTiempo(escena, estado) {
  for (const [id, sec] of Object.entries(estado.sectores)) {
    const v = mandaElTiempo(sec) ? 'si' : 'no';
    for (const e of escena.querySelectorAll(`.pa-pistas [data-sector="${id}"], .pa-remontes [data-sector="${id}"],
        .pa-rotulo[data-sector="${id}"], #muVida [data-sector="${id}"]`)) e.dataset.cede = v;
  }
}
