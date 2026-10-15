/* COTA · dibujo del terreno.
 *
 * Dos cosas:
 *   1. El SVG de líneas (perfiles, curvas, cresta, pistas, remontes, rótulos),
 *      que se construye una sola vez y no se vuelve a tocar.
 *   2. La clase Superficie, que lee el ráster de altitud/orientación/pendiente
 *      generado por panorama.py y responde a las preguntas que necesita el
 *      motor meteorológico: a qué altura del dibujo cae una cota, qué altitud
 *      hay en un píxel, y cuánta luz recibe cada ladera.
 */

const SVGNS = 'http://www.w3.org/2000/svg';

/** Remontes de superficie: telesquís, telecuerdas y cintas. Van con línea
 *  discontinua; los aéreos, continua. */
const ARRASTRE = new Set(['platter', 't-bar', 'drag_lift', 'rope_tow',
                          'magic_carpet', 'j-bar', 'tow']);

/* ------------------------------------------------------------- el dibujo */

const d = pts => {
  let s = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) s += `L${pts[i][0]} ${pts[i][1]}`;
  return s;
};

export function construyeSVG(pano, svg) {
  svg.setAttribute('viewBox', `0 0 ${pano.ancho} ${pano.alto}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');

  const partes = [];

  // Perfiles del relieve. La opacidad baja con la distancia: es perspectiva
  // atmosférica, y es lo que da profundidad sin recurrir a sombras falsas.
  partes.push('<g class="pa-perfiles">');
  for (const f of pano.perfiles) {
    const op = (0.17 - 0.11 * f.p).toFixed(3);
    const w = (0.95 - 0.35 * f.p).toFixed(2);
    partes.push(`<g opacity="${op}" stroke-width="${w}">`);
    for (const l of f.l) partes.push(`<path d="${d(l)}"/>`);
    partes.push('</g>');
  }
  partes.push('</g>');

  // Curvas de nivel seleccionadas, sólo donde el terreno se ve.
  partes.push('<g class="pa-curvas">');
  for (const c of pano.curvas) {
    for (const l of c.l) partes.push(`<path d="${d(l)}"/>`);
  }
  partes.push('</g>');

  // La silueta contra el cielo manda sobre todo lo demás.
  partes.push(`<g class="pa-cresta"><path d="${d(pano.cresta)}"/></g>`);

  // Pistas: trazo deliberadamente discreto, sin color de dificultad.
  partes.push('<g class="pa-pistas">');
  for (const p of pano.pistas) {
    // La dificultad viaja en el trazo, pero sólo se PINTA cuando se activa la
    // capa: el libro de marca manda gris de bajo contraste en el mini mundo.
    for (const l of p.l) {
      partes.push(`<path data-sector="${p.sector}" data-dif="${p.dificultad || ''}" d="${d(l)}"/>`);
    }
  }
  partes.push('</g>');

  // Remontes: una recta de estación a estación. El cable va tendido en el
  // aire; seguir el terreno nodo a nodo lo hundía en cada vaguada. Los
  // vehículos (silla, cabina, percha) van en la capa de vida (vida.js).
  partes.push('<g class="pa-remontes">');
  for (const r of pano.remontes) {
    // Gramática del libro de marca: aéreo con línea continua, arrastre con
    // línea discontinua. El tipo nunca cambia por su estado operativo.
    const arrastre = ARRASTRE.has(r.tipo) ? 'si' : 'no';
    partes.push(`<g data-remonte="${r.nombre}" data-sector="${r.sector}" data-arrastre="${arrastre}">`);
    partes.push(`<path class="pa-cable" d="M${r.base[0]} ${r.base[1]}L${r.cima[0]} ${r.cima[1]}"/>`);
    partes.push(`<circle class="pa-estacion" cx="${r.base[0]}" cy="${r.base[1]}" r="2.4"/>`);
    partes.push(`<circle class="pa-estacion pa-estacion--cima" cx="${r.cima[0]}" cy="${r.cima[1]}" r="2.4"/>`);
    partes.push('</g>');
  }
  partes.push('</g>');

  // Rótulos: cimas y puertos, subordinados al relieve (libro de marca §10:
  // los nombres de sector van por encima de los picos). Una sola línea,
  // nombre y cota, en gris piedra y con un filete fino.
  partes.push('<g class="pa-rotulos">');
  for (const lu of pano.lugares) {
    if (lu.tipo !== 'cima' && lu.tipo !== 'puerto') continue;
    const [x, y] = lu.p;
    const izq = x > pano.ancho * 0.62;
    const ax = izq ? x - 6 : x + 6;
    // Arriba del todo va la capa de resúmenes por sector; un rótulo de cima
    // ahí se pisa con ella, así que esos cuelgan por debajo de su punto.
    const ty = y < pano.alto * 0.30 ? y + 15 : y - 6;
    const sector = pano.sectores.find(s => x >= s.bx0 && x < s.bx1)?.id || '';
    partes.push(`<g class="pa-rotulo" data-sector="${sector}" text-anchor="${izq ? 'end' : 'start'}">`);
    partes.push(`<circle cx="${x}" cy="${y}" r="1.8"/>`);
    partes.push(`<text x="${ax}" y="${ty}">${lu.nombre} <tspan class="pa-cota">${lu.ele} m</tspan></text>`);
    partes.push('</g>');
  }
  partes.push('</g>');

  svg.innerHTML = partes.join('');
}

/** Capa de interacción: una zona por sector, accesible con ratón y teclado. */
export function construyeZonas(pano, contenedor, alSeleccionar, alPasar) {
  contenedor.innerHTML = '';
  for (const s of pano.sectores) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mu-zona';
    b.dataset.sector = s.id;
    b.style.left = `${(s.bx0 / pano.ancho) * 100}%`;
    b.style.width = `${((s.bx1 - s.bx0) / pano.ancho) * 100}%`;
    b.setAttribute('aria-label', `Sector ${s.nombre}`);
    b.setAttribute('aria-controls', 'panelSector');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => alSeleccionar(s.id));
    b.addEventListener('pointerenter', () => alPasar(s.id));
    b.addEventListener('focus', () => alPasar(s.id));
    b.addEventListener('pointerleave', () => alPasar(null));
    b.addEventListener('blur', () => alPasar(null));
    contenedor.appendChild(b);
  }
}

/* ----------------------------------------------------------- la superficie */

export class Superficie {
  constructor(pano) {
    this.pano = pano;
    this.r = pano.raster;
    this.escalaX = this.r.ancho / pano.ancho;
    this.escalaY = this.r.alto / pano.alto;
    // Metros de altitud por píxel de pantalla en el aire, exacto a partir de
    // los parámetros de la proyección: no es una aproximación visual.
    this.mPorPx = 1 / (pano.proyeccion.exageracion_vertical *
                       pano.proyeccion.px_por_metro);
  }

  /** Profundidad (0 = primer plano, 1 = fondo) de cada píxel con terreno.
   *
   *  No hace falta exportarla: la proyección es
   *     y = ((v_max − v)·K + (z_max − z)·E)·s + margen
   *  y como del ráster ya sabemos z en cada píxel, se despeja v. Exacto, sin
   *  un canal más que cargar. Sirve para la perspectiva aérea: sin ella todas
   *  las crestas pesan igual y la panorámica se lee como una pared. */
  profundidad() {
    if (this._prof) return this._prof;
    const { ancho, alto } = this.r;
    const pr = this.pano.proyeccion;
    const s = pr.px_por_metro, K = pr.acortamiento_profundidad;
    const E = pr.exageracion_vertical, margen = pr.margen_cielo;
    const vMin = pr.v_min, vMax = pr.v_max, zMax = pr.z_max;
    const out = new Float32Array(ancho * alto);
    for (let y = 0; y < alto; y++) {
      // y del ráster -> y del dibujo
      const yd = (y + 0.5) / this.escalaY;
      for (let x = 0; x < ancho; x++) {
        const i = y * ancho + x;
        const v8 = this.datos[i * 4];
        if (v8 === 0) { out[i] = 1; continue; }
        const z = this.r.base_m + v8 * this.r.paso_m;
        const v = vMax - (((yd - margen) / s) - (zMax - z) * E) / K;
        out[i] = Math.min(1, Math.max(0, (v - vMin) / (vMax - vMin)));
      }
    }
    this._prof = out;
    return out;
  }

  async carga(ruta) {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((ok, mal) => {
      img.onload = ok; img.onerror = () => mal(new Error('ráster de superficie'));
      img.src = ruta;
    });
    // Si el navegador sirve una versión cacheada de otro tamaño, el dibujo
    // sale en una esquina del lienzo y el resto queda vacío, sin ningún
    // error. Pasó. Ahora se comprueba.
    if (img.naturalWidth !== this.r.ancho || img.naturalHeight !== this.r.alto) {
      throw new Error(`ráster de superficie ${img.naturalWidth}×${img.naturalHeight}, ` +
                      `se esperaba ${this.r.ancho}×${this.r.alto}`);
    }
    const c = document.createElement('canvas');
    c.width = this.r.ancho; c.height = this.r.alto;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    this.datos = g.getImageData(0, 0, this.r.ancho, this.r.alto).data;

    // Precálculo por columna: fila de la cresta y altitud en ella.
    const n = this.r.ancho;
    this.crestaY = new Int16Array(n);
    this.crestaAlt = new Float32Array(n);
    for (let x = 0; x < n; x++) {
      this.crestaY[x] = -1;
      for (let y = 0; y < this.r.alto; y++) {
        const v = this.datos[(y * n + x) * 4];
        if (v > 0) { this.crestaY[x] = y; this.crestaAlt[x] = this.r.base_m + v * this.r.paso_m; break; }
      }
    }
    return this;
  }

  /** Altitud del terreno en un píxel del ráster, o 0 si es cielo. */
  altitud(rx, ry) {
    if (rx < 0 || ry < 0 || rx >= this.r.ancho || ry >= this.r.alto) return 0;
    const v = this.datos[((ry | 0) * this.r.ancho + (rx | 0)) * 4];
    return v === 0 ? 0 : this.r.base_m + v * this.r.paso_m;
  }

  /** Fila del ráster donde una altitud dada corta la superficie visible.
   *  Por encima de la cresta extrapola con la escala real de la proyección,
   *  que es lo que coloca las nubes a su altura y no "por ahí arriba". */
  filaDeAltitud(rx, metros) {
    const x = Math.max(0, Math.min(this.r.ancho - 1, rx | 0));
    const cy = this.crestaY[x];
    if (cy < 0) return this.r.alto;            // columna sin terreno
    if (metros >= this.crestaAlt[x]) {
      const dz = metros - this.crestaAlt[x];
      return cy - (dz / this.mPorPx) * this.escalaY;
    }
    for (let y = cy; y < this.r.alto; y++) {
      if (this.altitud(x, y) <= metros) return y;
    }
    return this.r.alto;
  }

  /** Cuánto está hundido cada punto respecto a su entorno (0 = cresta o
   *  ladera abierta, 1 = fondo de circo). Es una oclusión ambiental barata:
   *  compara la altitud del píxel con la media de un entorno amplio. Da
   *  cuerpo a los valles, que con sólo sombreado salen planos. */
  hundimiento() {
    if (this._hund) return this._hund;
    const { ancho, alto } = this.r;
    const z = new Float32Array(ancho * alto);
    for (let i = 0; i < z.length; i++) {
      const v = this.datos[i * 4];
      z[i] = v === 0 ? NaN : this.r.base_m + v * this.r.paso_m;
    }
    // media móvil separable, radio 11 px
    const R = 11;
    const tmp = new Float32Array(z.length);
    const out = new Float32Array(z.length);
    for (let y = 0; y < alto; y++) {
      for (let x = 0; x < ancho; x++) {
        let s = 0, n = 0;
        for (let k = -R; k <= R; k++) {
          const j = x + k;
          if (j < 0 || j >= ancho) continue;
          const v = z[y * ancho + j];
          if (!Number.isNaN(v)) { s += v; n++; }
        }
        tmp[y * ancho + x] = n ? s / n : NaN;
      }
    }
    for (let x = 0; x < ancho; x++) {
      for (let y = 0; y < alto; y++) {
        let s = 0, n = 0;
        for (let k = -R; k <= R; k++) {
          const j = y + k;
          if (j < 0 || j >= alto) continue;
          const v = tmp[j * ancho + x];
          if (!Number.isNaN(v)) { s += v; n++; }
        }
        const i = y * ancho + x;
        const entorno = n ? s / n : z[i];
        out[i] = Number.isNaN(z[i]) ? 0
               : Math.min(1, Math.max(0, (entorno - z[i]) / 90));
      }
    }
    this._hund = out;
    return out;
  }

  /** Iluminación de cada ladera desde una dirección dada.
   *
   *  Ojo con el canal G: guarda el azimut de MÁXIMA PENDIENTE ASCENDENTE. La
   *  orientación de la ladera (lo que mira) es ese azimut más 180°. Usar uno
   *  por otro invierte luces y sombras.
   *
   *  Devuelve el coseno del ángulo de incidencia, 0 donde no da. */
  sombreado(altGrados, azGrados, destino) {
    const n = this.r.ancho * this.r.alto;
    const s = destino && destino.length === n ? destino : new Float32Array(n);
    const RAD = Math.PI / 180;
    const sa = Math.max(0, altGrados) * RAD;
    const sz = azGrados * RAD;
    const sinA = Math.sin(sa), cosA = Math.cos(sa);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      if (this.datos[p] === 0) { s[i] = 0; continue; }
      const orienta = ((this.datos[p + 1] / 255) * 360 + 180) * RAD;
      const pend = (this.datos[p + 2] / 255) * 90 * RAD;
      const v = Math.cos(pend) * sinA + Math.sin(pend) * cosA * Math.cos(sz - orienta);
      s[i] = v > 0 ? v : 0;
    }
    return s;
  }

  /** Sombreado cartográfico: luz de convención, no luz real. Hace legible la
   *  forma del terreno a cualquier hora.
   *
   *  Dos decisiones que importan, y que no son las del manual:
   *  - Luz baja (28°) y casi perpendicular a la mirada (325°). En una vista
   *    oblicua sólo se ven las laderas que miran al observador, así que una
   *    luz cenital clásica a 45° las ilumina a todas por igual y el relieve
   *    sale plano. Medido: el 50 % de los píxeles caían en 24 niveles de gris.
   *  - El resultado se estira entre sus percentiles 2 y 98, para usar todo el
   *    rango disponible sea cual sea la geometría.
   *  Se calcula una sola vez. */
  sombreadoCarto() {
    if (this._carto) return this._carto;
    const s = this.sombreado(28, 325);
    const vivos = [];
    for (let i = 0; i < s.length; i++) if (this.datos[i * 4] !== 0) vivos.push(s[i]);
    vivos.sort((a, b) => a - b);
    const lo = vivos[(vivos.length * 0.02) | 0];
    const hi = vivos[(vivos.length * 0.98) | 0];
    const k = hi - lo > 1e-4 ? 1 / (hi - lo) : 1;
    for (let i = 0; i < s.length; i++) {
      s[i] = Math.min(1, Math.max(0, (s[i] - lo) * k));
    }
    this._carto = s;
    return s;
  }
}
