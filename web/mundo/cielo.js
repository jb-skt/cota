/* COTA · motor visual atmosférico.
 *
 * Capas, de atrás a delante:
 *   1. cielo      · degradado, estrellas, sol o luna, nubosidad alta
 *                   y media, que viajan con el viento               (animado)
 *   2. terreno    · sombreado por la posición real del sol          (estático)
 *   3. SVG        · perfiles, curvas, pistas, remontes, rótulos     (estático)
 *   4. atmósfera  · sombra de nube, velo de visibilidad, nube baja,
 *                   niebla de valle, ventisca, precipitación        (animado)
 *
 * Las capas estáticas sólo se redibujan cuando cambia la hora o el escenario.
 * En cada fotograma se mueven dos lienzos y poco más: la portada tiene que ir
 * fluida, y eso se consigue no repintando lo que no cambia.
 *
 * Todo lo que se pinta sale del estado derivado en meteo.js. No hay ningún
 * efecto "decorativo" que no responda a un dato.
 */

import { rutaZona } from './datos.js';

const COLOR = {
  noche: '#071729', navy: '#0B1F33', tecnico: '#176CE9',
  glaciar: '#67C8EB', hielo: '#F4F8FB', pizarra: '#7893A8', naranja: '#FF6B2C',
  // Libro de marca, §02: «Niebla · capas atmosféricas», Acero y Piedra.
  niebla: '#C4D2DD', acero: '#587083', piedra: '#37465B',
};

const RAD = Math.PI / 180;
const FUNDE_MS = 650;

const rgbDe = c => typeof c === 'string'
  ? [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
  : c;
const mezclaRGB = (a, b, t) => {
  const pa = rgbDe(a), pb = rgbDe(b);
  return pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
};
const mezclaColor = (a, b, t) => `rgb(${mezclaRGB(a, b, t).join(',')})`;

/* --------------------------------------------------- textura de las nubes
 *
 * Ruido de valor con semilla sumado en octavas (fBm), la base de las nubes
 * de las skills de efectos atmosféricos (feTurbulence en SVG hace lo mismo).
 * Con semilla, cada carga dibuja las mismas nubes: antes eran borrones al
 * azar y la montaña cambiaba de aspecto al recargar sin que cambiara el dato.
 */
function hash(ix, iy, s) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function ruidoValor(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s);
  const c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, s, octavas = 5) {
  let v = 0, amp = 0.5, f = 1, tot = 0;
  for (let i = 0; i < octavas; i++) {
    v += amp * ruidoValor(x * f, y * f, s + i * 17);
    tot += amp; amp *= 0.5; f *= 2;
  }
  return v / tot;
}

const suave = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Forma de una nube: cuánto tapa cada píxel (`forma`) y cuánta luz le llega
 *  (`luz`). Tres tipos, por la altura a la que viven:
 *    cúmulo  · bancos de niebla y capa baja: base plana, cima en coliflor
 *    estrato · nube media: lámina estirada en horizontal
 *    cirro   · nube alta: hebras finas
 *  La luz viene de arriba: lo que tiene nube encima queda en sombra, que es
 *  lo que da volumen (las nubes nunca son blancas planas). */
function formaNube(tipo, semilla) {
  const [w, h] = tipo === 'cumulo' ? [128, 96] : tipo === 'estrato' ? [192, 64] : [256, 48];
  const dens = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.55) * 2;
      let d;
      if (tipo === 'cumulo') {
        const r = Math.hypot(dx, dy > 0 ? dy * 1.7 : dy * 0.95);
        d = fbm(x / w * 4, y / h * 3, semilla) - r * 0.62 + 0.18;
      } else if (tipo === 'estrato') {
        const r = Math.hypot(dx * 0.95, dy * 1.25);
        d = fbm(x / w * 5, y / h * 1.6, semilla) - r * 0.6 + 0.16;
      } else {
        const torsion = fbm(x / w * 2, y / h * 2, semilla + 5) * 1.4;
        const hebra = fbm(x / w * 1.4 + torsion, y / h * 7, semilla);
        d = hebra - Math.hypot(dx * 0.9, dy * 1.1) * 0.55 + 0.05;
      }
      dens[y * w + x] = d;
    }
  }
  const forma = new Float32Array(w * h), luz = new Float32Array(w * h);
  const [a0, a1] = tipo === 'cirro' ? [0.36, 0.62] : [0.3, 0.52];
  const sube = Math.round(h * 0.1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      forma[i] = suave(a0, a1, dens[i]) * (tipo === 'cirro' ? 0.7 : 1);
      // nube por encima de este píxel = sombra propia; más la caída general
      // de la cima a la base
      const encima = y >= sube ? dens[i - sube * w] : 0;
      luz[i] = Math.max(0, Math.min(1, 0.92 - (y / h) * 0.55 - Math.max(0, encima - 0.4) * 0.9));
    }
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { w, h, forma, luz, canvas: c };
}

/** Pinta una forma con los colores del momento: lo iluminado en `claro`, la
 *  base en `sombra`. */
function tiñe(f, tono) {
  const g = f.canvas.getContext('2d');
  const img = g.createImageData(f.w, f.h);
  const d = img.data, [r1, g1, b1] = tono.sombra, [r2, g2, b2] = tono.claro;
  for (let i = 0; i < f.forma.length; i++) {
    const l = f.luz[i], k = i * 4;
    d[k] = r1 + (r2 - r1) * l;
    d[k + 1] = g1 + (g2 - g1) * l;
    d[k + 2] = b1 + (b2 - b1) * l;
    d[k + 3] = f.forma[i] * 255;
  }
  g.putImageData(img, 0, 0);
}

/** Colores de la atmósfera según la luz, con los tokens del libro de marca.
 *  Una nube a mediodía es blanca arriba y gris azulado en la base; al
 *  atardecer coge el tono cálido del sol bajo; de noche no brilla: es una
 *  masa oscura que sólo aclara la luna. Antes la niebla salía casi blanca
 *  también de noche, como si estuviera iluminada. */
function tonoAtmos(luz) {
  const nub = Math.min(1, luz.nubosidadMedia / 100);
  const plomo = nub * nub * 0.5;              // cielo cerrado: bases plomizas
  // `gota`: la lluvia se ve más oscura que el fondo claro de nube y niebla
  // contra el que cae; en blanco, como el copo, desaparecía.
  let claro, sombra, velo, copo, gota;
  if (luz.esNoche) {
    const lunar = luz.lunaVisible ? 0.35 * luz.luna.iluminacion : 0;
    claro = mezclaRGB(COLOR.piedra, COLOR.pizarra, lunar);
    sombra = mezclaRGB(COLOR.navy, COLOR.noche, 0.4);
    velo = mezclaRGB(COLOR.piedra, COLOR.navy, 0.4 - lunar * 0.5);
    copo = mezclaRGB(COLOR.niebla, COLOR.pizarra, 0.5 - lunar);
    gota = mezclaRGB(COLOR.pizarra, COLOR.niebla, 0.3);
  } else if (luz.crepusculo) {
    claro = mezclaRGB(COLOR.hielo, COLOR.naranja, 0.3 * (1 - nub * 0.7));
    sombra = mezclaRGB(COLOR.niebla, COLOR.piedra, 0.4 + plomo * 0.4);
    velo = mezclaRGB(COLOR.niebla, COLOR.acero, 0.3);
    copo = mezclaRGB(COLOR.hielo, COLOR.niebla, 0.4);
    gota = mezclaRGB(COLOR.acero, COLOR.piedra, 0.3);
  } else {
    claro = rgbDe(COLOR.hielo);
    sombra = mezclaRGB(COLOR.niebla, COLOR.acero, 0.15 + plomo);
    velo = mezclaRGB(COLOR.hielo, COLOR.niebla, 0.3 + nub * 0.45);
    copo = rgbDe(COLOR.hielo);
    gota = mezclaRGB(COLOR.niebla, COLOR.acero, 0.65);
  }
  return { claro, sombra, velo, copo, gota, clave: [claro, sombra, copo, gota].join('|') };
}

/** Campo de densidad para las sombras de nube que cruzan la montaña: fBm que
 *  se repite sin costura (se mezcla con su copia desplazada un periodo en cada
 *  eje), para poder desplazarlo sin fin. El umbral se aplica al cambiar de
 *  estado, según cuánta nube hay (_preparaSombraNube). */
function campoSombra(semilla, w = 256, h = 128) {
  const dens = new Float32Array(w * h);
  const f = (x, y) => fbm(x / w * 5, y / h * 3.2, semilla, 4);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      dens[y * w + x] =
        (f(x, y) * (1 - u) + f(x - w, y) * u) * (1 - v) +
        (f(x, y - h) * (1 - u) + f(x - w, y - h) * u) * v;
    }
  }
  return { w, h, dens };
}

/** Punto blando: la nieve que levanta el viento y cada copo. Un copo nunca
 *  se ve como un disco de borde duro; a distancia de paisaje es una mancha
 *  difusa. */
function punto(tam, rgb = [255, 255, 255]) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  const g = c.getContext('2d');
  const col = rgb.join(',');
  const grad = g.createRadialGradient(tam / 2, tam / 2, 0, tam / 2, tam / 2, tam / 2);
  grad.addColorStop(0, `rgba(${col},0.9)`);
  grad.addColorStop(0.45, `rgba(${col},0.35)`);
  grad.addColorStop(1, `rgba(${col},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, tam, tam);
  return c;
}

/** Textura de la cortina de precipitación, repetible en vertical. De lejos
 *  una nevada no son copos sueltos: es un grano fino, cada copo alargado por
 *  su propio movimiento, que cuelga de la base de la nube. La lluvia, hebras
 *  largas y finas. Cada trazo se dibuja también una altura más arriba y más
 *  abajo para que el mosaico no tenga costura. Con semilla: siempre igual. */
const LADO_CORTINA = 256;
function texturaCortina(tipo, semilla, rgb, escala, inc) {
  const T = Math.max(32, Math.round(LADO_CORTINA * escala));
  const c = document.createElement('canvas');
  c.width = c.height = T;
  const g = c.getContext('2d');
  const nieve = tipo === 'nieve';
  const n = Math.round((nieve ? 650 : 260) * escala * escala);
  const col = rgb.join(',');
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = hash(i, 1, semilla) * T, y = hash(i, 2, semilla) * T;
    // el copo, apenas alargado: si no, el grano se lee como lluvia
    const largo = (nieve ? 0.3 + hash(i, 4, semilla) * 1.3 : 10 + hash(i, 4, semilla) * 18) * escala;
    g.strokeStyle = `rgba(${col},${0.25 + hash(i, 3, semilla) * (nieve ? 0.45 : 0.55)})`;
    g.lineWidth = (nieve ? 0.6 + hash(i, 5, semilla) * 0.9 : 0.6 + hash(i, 5, semilla) * 0.5) * Math.max(0.7, escala);
    // inclinado por el viento y repetido en las ocho casillas vecinas: el
    // mosaico no tiene costura ni en vertical ni en horizontal
    for (const dx of [-T, 0, T]) {
      for (const dy of [-T, 0, T]) {
        g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx + inc * largo, y + dy + largo); g.stroke();
      }
    }
  }
  return c;
}

/** Capas de cortina: escala del grano, velocidad de caída (altos de lienzo
 *  por segundo) y opacidad. Dos capas a distinta escala y velocidad dan la
 *  profundidad: el grano lejano es más fino y cae más despacio. */
const CAPAS_CORTINA = {
  nieve: [{ escala: 0.55, vel: 0.022, alfa: 0.4 }, { escala: 1, vel: 0.045, alfa: 0.55 }],
  lluvia: [{ escala: 0.7, vel: 0.55, alfa: 0.45 }, { escala: 1, vel: 0.85, alfa: 0.6 }],
};

/* ------------------------------------------------- viento y fase del agua */

/** Velocidades de caída (m/s): un copo cae a ~1 m/s, el aguanieve a ~2,5 y
 *  la lluvia a 6–7. Con el mismo viento, la nieve viaja de lado y la lluvia
 *  casi no se inclina: por eso una nevada con viento se ve tan distinta. */
const CAIDA = { nieve: 1.0, agua: 2.5, lluvia: 6.5 };

/** Componente del viento sobre el eje de la pantalla, en m/s; positiva hacia
 *  la derecha. `direccion` es de dónde VIENE (convenio meteorológico): el
 *  aire va hacia direccion + 180°. La componente hacia el fondo no se ve en
 *  una vista de frente y no se dibuja. */
function vientoEnPantalla(c, azDer) {
  if (!c || c.viento == null || c.direccion == null) return null;
  return (c.viento / 3.6) * Math.cos((c.direccion + 180 - azDer) * RAD);
}

/** Altitud a la que la precipitación cambia de nieve a lluvia en un sector,
 *  según la fase que el motor da en cada cota (la misma que leen las fichas):
 *  a medio camino entre la última cota con nieve y la primera con lluvia.
 *  Todo nieve o todo lluvia: la línea queda fuera del dibujo. */
function cotaDeFase(s) {
  if (!s) return null;
  const c = ['alta', 'media', 'baja'].map(n => s.cotas[n]).filter(x => x.tipoPrecip !== 'ninguna');
  if (!c.length) return null;
  let nieve = null;
  for (const x of c) {
    if (x.tipoPrecip === 'nieve') { nieve = x; continue; }
    if (x.tipoPrecip === 'aguanieve') return x.m;
    return nieve ? (nieve.m + x.m) / 2 : 9000;
  }
  return -1000;
}

/** Interpolación suave de un valor por sector a lo largo del eje horizontal.
 *  Evita las fronteras duras: el tiempo no cambia de golpe en una línea. */
function porColumna(sectores, valor, nCols, ancho) {
  // Un sector que devuelve null queda FUERA de la interpolación en vez de
  // entrar como cero. Si no, al pasar de un sector con niebla a 2.000 m a
  // otro sin niebla, las columnas intermedias recibían un techo de 1.000 m
  // que caía por debajo del terreno y la niebla se cortaba en vertical.
  const ptos = sectores.map(s => ({ x: (s.cx / ancho) * nCols, v: valor(s.id) }))
                       .filter(p => p.v != null)
                       .sort((a, b) => a.x - b.x);
  const salida = new Float32Array(nCols);
  if (!ptos.length) return salida;
  for (let i = 0; i < nCols; i++) {
    if (i <= ptos[0].x) { salida[i] = ptos[0].v; continue; }
    if (i >= ptos[ptos.length - 1].x) { salida[i] = ptos[ptos.length - 1].v; continue; }
    let k = 0;
    while (k < ptos.length - 2 && ptos[k + 1].x < i) k++;
    const a = ptos[k], b = ptos[k + 1];
    let t = (i - a.x) / Math.max(1e-6, b.x - a.x);
    t = t * t * (3 - 2 * t);                    // suavizado de Hermite
    salida[i] = a.v + (b.v - a.v) * t;
  }
  return salida;
}

export class Mundo {
  constructor(escena, pano, superficie, laminas) {
    this.escena = escena;
    this.pano = pano;
    this.sup = superficie;
    this.cielo = escena.querySelector('#muCielo');
    this.atmos = escena.querySelector('#muAtmos');
    this.gCielo = this.cielo.getContext('2d');
    this.gAtmos = this.atmos.getContext('2d');
    // El relieve ya no se pinta aquí: son láminas cocidas por
    // relieve_render.py, una por posición del sol. La montaña es SIEMPRE la
    // misma; entre láminas sólo cambia la luz. Dos <img> superpuestas para
    // fundir de una a otra sin saltos.
    this.laminas = laminas;
    this.imgs = [...escena.querySelectorAll('.mu-lamina')];
    this.imgActiva = 0;
    this.laminaActual = null;
    this.formas = {
      cumulo: [formaNube('cumulo', 11), formaNube('cumulo', 23), formaNube('cumulo', 37)],
      estrato: [formaNube('estrato', 41), formaNube('estrato', 53)],
      cirro: [formaNube('cirro', 61), formaNube('cirro', 73)],
    };
    this.sprites = this.formas.cumulo.map(f => f.canvas);
    this._campoSombra = campoSombra(91);
    this.punto = punto(32);
    this.particulas = [];
    this.ventisca = [];
    // Un cubo por tipo (nieve, agua, lluvia) × profundidad × nivel de alfa:
    // se rellenan en cada fotograma sin crear nada y se pintan de una vez.
    this._cubos = Array.from({ length: 3 * 3 * 4 }, () => []);
    this._estrellas = Array.from({ length: 160 }, (_, i) => ({
      x: hash(i, 1, 7), y: Math.pow(hash(i, 2, 7), 1.4) * 0.72,
      r: 0.5 + hash(i, 3, 7) * 0.9, b: 0.35 + hash(i, 4, 7) * 0.65, f: hash(i, 5, 7) * 6.28,
    }));
    this.animando = false;
    this.reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.t0 = 0;
    this._redimensiona();
    // Fuera de pantalla no se pinta, como los esquiadores (vida.js): seguía
    // gastando un fotograma de cada dos mientras se leía el resto de la página.
    this.visible = true;
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(escena);
    addEventListener('resize', () => { this._redimensiona(); this._pinta(0); }, { passive: true });
  }

  _redimensiona() {
    const r = this.escena.getBoundingClientRect();
    if (!r.width) return;
    const k = Math.min(0.7, 1100 / Math.max(1, r.width));
    for (const c of [this.cielo, this.atmos]) {
      c.width = Math.max(2, Math.round(r.width * k));
      c.height = Math.max(2, Math.round(r.height * k));
    }
    this.escalaX = this.cielo.width / this.pano.ancho;
    this.escalaY = this.cielo.height / this.pano.alto;
    if (this.estado) this._prepara();
  }

  /** Nuevo estado meteorológico: recalcula capas estáticas y los campos que
   *  usará la animación. Es el único punto de entrada desde la aplicación. */
  aplica(estado, luz, contexto = {}) {
    const hayAntes = !!this.estado;
    this.estado = estado;
    this.luz = luz;
    // Nieve acumulada medida (cm) o null si no hay dato: sin dato no se
    // dibuja nieve levantada por el viento salvo que esté nevando.
    this.nieveAcumulada = contexto.nieveAcumuladaCm ?? null;
    this.tono = tonoAtmos(luz);
    if (this.tono.clave !== this._claveTono) {
      this._claveTono = this.tono.clave;
      for (const lista of Object.values(this.formas)) lista.forEach(f => tiñe(f, this.tono));
    }
    // Fundido entre momentos: al cambiar de hora el cielo y la atmósfera no
    // saltan; lo que había se desvanece sobre lo nuevo en FUNDE_MS, a la vez
    // que la lámina del relieve (700 ms en mundo.css). Sólo si se está
    // animando a la vista: en una imagen fija la copia se quedaría encima.
    this._fundeDesde = null;
    if (hayAntes && this.animando && this.visible && !this.reducido) {
      for (const [nombre, c] of [['_antesCielo', this.cielo], ['_antesAtmos', this.atmos]]) {
        this._lienzo(nombre, c.width, c.height).getContext('2d').drawImage(c, 0, 0);
      }
      this._fundeDesde = performance.now();
    }
    this._eligeLamina(luz);
    this._prepara();
    this._pinta(performance.now());
  }

  /** Lo que queda del fundido (1 → 0), con salida suave. */
  _resto(ts) {
    if (this._fundeDesde == null) return 0;
    const q = (ts - this._fundeDesde) / FUNDE_MS;
    if (q >= 1) { this._fundeDesde = null; return 0; }
    const u = 1 - Math.max(0, q);
    return u * u * (3 - 2 * u);
  }

  /* -------------------------------------------------------- capa relieve */

  /** Elige la lámina que corresponde a la posición real del sol.
   *
   *  Se busca por AZIMUT, que es lo que decide qué ladera queda en sombra.
   *  La altura solar de la lámina puede diferir unos grados fuera de la fecha
   *  de referencia, y así está documentado en laminas.json.
   *
   *  El cambio se hace con fundido entre dos <img>: el encargo pide
   *  transiciones continuas, y un cambio de src a secas parpadea. */
  _eligeLamina(luz) {
    if (!this.laminas?.laminas?.length) return;
    let elegida;
    if (luz.esNoche) {
      elegida = this.laminas.laminas.find(l => l.noche);
    } else {
      let dmin = Infinity;
      for (const l of this.laminas.laminas) {
        if (l.noche) continue;
        const d = Math.abs(((l.az - luz.sol.azimut + 540) % 360) - 180);
        if (d < dmin) { dmin = d; elegida = l; }
      }
      // Antes del amanecer o después del ocaso, con el sol aún alto sobre el
      // horizonte pero fuera del arco cubierto, vale la lámina más extrema.
      if (!elegida) elegida = this.laminas.laminas[0];
    }
    if (!elegida || elegida.fichero === this.laminaActual) return;
    this.laminaActual = elegida.fichero;
    const entra = this.imgs[1 - this.imgActiva];
    const sale = this.imgs[this.imgActiva];
    // Con la versión en la dirección la lámina se guarda para siempre (sw.js
    // y vercel.json): al regenerarlas cambia la versión y se piden de nuevo.
    const url = new URL(rutaZona(`relieve/${elegida.fichero}?v=${encodeURIComponent(this.laminas.generado_en || '1')}`), import.meta.url).href;
    const pintar = () => {
      entra.style.opacity = '1';
      sale.style.opacity = '0';
      this.imgActiva = 1 - this.imgActiva;
    };
    if (entra.getAttribute('src') === url) { pintar(); return; }
    entra.onload = pintar;
    entra.src = url;
  }

  /* ------------------------------------------- preparación de lo animado */

  _prepara() {
    const est = this.estado, luz = this.luz;
    const sectores = this.pano.sectores;
    const nc = this.pano.raster.ancho;
    const A = this.pano.ancho;
    const S = id => est.sectores[id];
    const azDer = this.pano.proyeccion.azimut_pantalla_derecha;

    this.campos = {
      nubAlta: porColumna(sectores, id => S(id)?.cotas.alta.nubosidadAlta ?? 0, nc, A),
      nubMedia: porColumna(sectores, id => S(id)?.cotas.alta.nubosidadMedia ?? 0, nc, A),
      nubBaja: porColumna(sectores, id => S(id)?.capaBaja?.cobertura ?? 0, nc, A),
      capaBase: porColumna(sectores, id => S(id)?.capaBaja?.base ?? null, nc, A),
      capaTecho: porColumna(sectores, id => S(id)?.capaBaja?.techo ?? null, nc, A),
      nieblaTecho: porColumna(sectores, id => S(id)?.niebla?.techo ?? null, nc, A),
      nieblaDens: porColumna(sectores, id => S(id)?.niebla?.densidad ?? 0, nc, A),
      nubTotal: porColumna(sectores, id => S(id)?.cotas.alta.nubosidad ?? 0, nc, A),
      // Intensidad: la mayor de las cotas donde precipita. La fase ya no va
      // por columna sino por altura (cotaFase): en el mismo sector puede
      // nevar arriba y llover abajo.
      precip: porColumna(sectores, id => {
        const s = S(id); if (!s) return 0;
        return Math.max(...['alta', 'media', 'baja'].map(n =>
          s.cotas[n].tipoPrecip !== 'ninguna' ? s.cotas[n].intensidadPrecip : 0));
      }, nc, A),
      cotaFase: porColumna(sectores, id => cotaDeFase(S(id)), nc, A),
      vientoU: porColumna(sectores, id => vientoEnPantalla(S(id)?.cotas.media, azDer), nc, A),
      vientoUAlta: porColumna(sectores, id => vientoEnPantalla(S(id)?.cotas.alta, azDer), nc, A),
      // racha por encima del medio, m/s: cuánto se agita lo que cae
      racheo: porColumna(sectores, id => {
        const c = S(id)?.cotas.media;
        return c?.rachas != null && c?.viento != null ? Math.max(0, c.rachas - c.viento) / 3.6 : null;
      }, nc, A),
      // fuerza efectiva en la cresta, la misma regla de vientoEnCristiano
      fuerzaAlta: porColumna(sectores, id => {
        const c = S(id)?.cotas.alta;
        return c?.viento != null ? Math.max(c.viento, (c.rachas ?? 0) * 0.72) : null;
      }, nc, A),
      nevandoAlta: porColumna(sectores, id => S(id)?.cotas.alta.tipoPrecip === 'nieve' ? 1 : 0, nc, A),
      // La mejor visibilidad del sector: la niebla y la capa ya se dibujan
      // aparte; esto es lo que la nevada o la calima quitan a todo el sector.
      visibilidad: porColumna(sectores, id => {
        const v = ['alta', 'media', 'baja'].map(n => S(id)?.cotas[n].visibilidad).filter(x => x != null);
        return v.length ? Math.max(...v) : null;
      }, nc, A),
    };
    const nf = this.pano.raster.alto;
    const fila = new Float32Array(nc);
    for (let x = 0; x < nc; x++) {
      const m = this.campos.cotaFase[x];
      fila[x] = m >= 8000 ? -1 : m <= 0 ? 2 : this.sup.filaDeAltitud(x, m) / nf;
    }
    this.faseFila = this._suaviza(this._mediana(fila, 9), 8);
    const ua = this.campos.vientoUAlta;
    this.vientoAlto = ua.reduce((a, b) => a + b, 0) / Math.max(1, ua.length);

    this._preparaSombraNube();
    this._preparaVelo();
    this._preparaNiebla();
    this._preparaCapa();
    this._preparaCortina();
    this._preparaParticulas();
    this._preparaVentisca();
  }

  /** Dónde cuelga la cortina de cada fase: en las columnas donde precipita,
   *  desde la base de la nube hacia abajo, nieve por encima de la línea de
   *  fase y lluvia por debajo, con un paso suave entre las dos (aguanieve).
   *  Y la inclinación media que le da el viento. */
  _preparaCortina() {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const { precip, capaBase } = this.campos;
    this.hayCortina = { nieve: false, lluvia: false };
    this.incCortina = { nieve: 0, lluvia: 0 };
    if (!precip.some(v => v > 0.03)) return;
    const mN = this._lienzo('_mascNieve', nc, nf), mL = this._lienzo('_mascLluvia', nc, nf);
    const gN = mN.getContext('2d'), gL = mL.getContext('2d');
    const iN = gN.createImageData(nc, nf), iL = gL.createImageData(nc, nf);
    const peso = { nieve: 0, lluvia: 0 };
    // Fila de la base de la nube por columna, con mediana y suavizado como
    // los bordes de la niebla: el cruce con el relieve salta entre una loma
    // cercana y otra lejana, y la cortina salía en pilares de lados rectos.
    const crudo = new Float32Array(nc);
    for (let x = 0; x < nc; x++) {
      crudo[x] = capaBase[x] > 0 ? this.sup.filaDeAltitud(x, capaBase[x]) / nf : 0;
    }
    const bases = this._suaviza(this._mediana(crudo, 15), 14);
    for (let x = 0; x < nc; x++) {
      // Tope 0,75: a través de la nevada más cerrada se sigue adivinando la
      // montaña; la visibilidad ya la quita el velo.
      const p = Math.min(0.75, precip[x] * 1.1);
      if (p < 0.02) continue;
      const base = bases[x];
      const f = this.faseFila[x];
      for (let y = 0; y < nf; y++) {
        const yn = y / nf;
        const nube = suave(base - 0.02, base + 0.08, yn);
        if (!nube) continue;
        const enNieve = 1 - suave(f - 0.015, f + 0.025, yn);
        const o = (y * nc + x) * 4 + 3;
        iN.data[o] = p * nube * enNieve * 255;
        iL.data[o] = p * nube * (1 - enNieve) * 255;
        peso.nieve += enNieve * p; peso.lluvia += (1 - enNieve) * p;
      }
      // pesada por intensidad, para que mande donde más precipita
      this.incCortina.nieve += this._inclinacion(x, 'nieve') * p;
      this.incCortina.lluvia += this._inclinacion(x, 'lluvia') * p;
    }
    const total = precip.reduce((a, v) => a + Math.min(0.75, v * 1.1), 0) || 1;
    this.incCortina.nieve /= total; this.incCortina.lluvia /= total;
    // Texturas con la escala y la inclinación ya cocidas: muestrear un
    // patrón con cizalla o escala en cada fotograma no tiene camino rápido
    // y costaba 3 ms. Sólo se rehacen si cambia el color o el viento.
    const clave = [this.tono.clave, this.incCortina.nieve.toFixed(2), this.incCortina.lluvia.toFixed(2)].join('|');
    if (clave !== this._claveTexturas) {
      this._claveTexturas = clave;
      // El grano de la nevada, gris blanquecino: en blanco puro desaparece
      // sobre las laderas nevadas, y una nevada sobre nieve se ve así, gris.
      const grano = mezclaRGB(this.tono.copo, COLOR.acero, this.luz.esNoche ? 0 : 0.32);
      this._texturas = {
        nieve: CAPAS_CORTINA.nieve.map((c, i) => texturaCortina('nieve', 101 + i, grano, c.escala / 3, this.incCortina.nieve)),
        lluvia: CAPAS_CORTINA.lluvia.map((c, i) => texturaCortina('lluvia', 201 + i, this.tono.gota, c.escala / 3, this.incCortina.lluvia)),
      };
      this._patrones = null;          // se crean contra el lienzo de la cortina
    }
    gN.putImageData(iN, 0, 0); gL.putImageData(iL, 0, 0);
    this._versionCortina = (this._versionCortina || 0) + 1;
    this.hayCortina = { nieve: peso.nieve > nf * 0.5, lluvia: peso.lluvia > nf * 0.5 };
  }

  /** Lienzo de una capa, limpio y del tamaño del relieve. Se reutiliza:
   *  asignar `width` reserva el lienzo entero otra vez aunque no cambie de
   *  tamaño, y eso, tres capas en cada cambio de hora, costaba decenas de
   *  milisegundos aun sin niebla ni nubes. */
  _lienzo(nombre, nc, nf) {
    const c = this[nombre] || (this[nombre] = document.createElement('canvas'));
    if (c.width !== nc || c.height !== nf) { c.width = nc; c.height = nf; }
    else c.getContext('2d').clearRect(0, 0, nc, nf);
    return c;
  }

  /** Mediana móvil. El borde de la niebla lo marca la columna donde el
   *  terreno visible cruza una altitud, y en el primer plano ese cruce salta
   *  entre una loma cercana y otra lejana: aparecían franjas verticales. La
   *  media no las quita (promedia el salto); la mediana sí. */
  _mediana(arr, radio = 5) {
    const n = arr.length, out = new Float32Array(n);
    const buf = [];
    for (let i = 0; i < n; i++) {
      buf.length = 0;
      for (let k = -radio; k <= radio; k++) {
        const j = i + k;
        if (j >= 0 && j < n) buf.push(arr[j]);
      }
      buf.sort((a, b) => a - b);
      out[i] = buf[buf.length >> 1];
    }
    return out;
  }

  /** Máximo móvil de la fila (la cima más BAJA del entorno). El techo de
   *  una niebla corta el relieve visible a alturas que saltan: en una
   *  columna cae sobre una cresta lejana y en la de al lado sobre la ladera
   *  de delante. La mediana deja pasar los saltos anchos, que salían como
   *  pilares de niebla; esto los recorta a la altura de sus vecinas. */
  _maxMovil(arr, radio) {
    const n = arr.length, out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = -Infinity;
      for (let k = Math.max(0, i - radio); k <= Math.min(n - 1, i + radio); k++) if (arr[k] > m) m = arr[k];
      out[i] = m;
    }
    return out;
  }

  _minMovil(arr, radio) {
    return this._maxMovil(arr.map(v => -v), radio).map(v => -v);
  }

  /** Suaviza un borde columna a columna. Sin esto, los saltos que deja la
   *  ocultación del relieve se ven como escalones en la niebla. */
  _suaviza(arr, radio = 6) {
    const n = arr.length, out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = -radio; k <= radio; k++) {
        const j = i + k;
        if (j >= 0 && j < n) { s += arr[j]; c++; }
      }
      out[i] = s / c;
    }
    return out;
  }

  /** Rellena la región entre dos bordes con un degradado vertical y luego la
   *  recorta horizontalmente según la intensidad por columna. Dos pasadas,
   *  ninguna banda vertical. */
  _rellena(g, nc, nf, bordeSup, bordeInf, paradas, intensidad, maxAlfa) {
    // El degradado vertical va de la cima a la base de CADA columna. Antes
    // era uno solo para toda la capa (de su punto más alto al más bajo): en
    // las columnas donde la banda caía más arriba o más abajo que en las de
    // al lado le tocaba otro tramo del degradado, y salían pilares claros de
    // lados rectos.
    const pa = paradas.map(([q, col]) => {
      const v = col.match(/[\d.]+/g).map(Number);
      return [q, v[0], v[1], v[2], v[3]];
    });
    const img = g.createImageData(nc, nf), d = img.data;
    for (let x = 0; x < nc; x++) {
      const s = bordeSup[x], i = bordeInf[x], alto = Math.max(1, i - s);
      // Una banda que se estrecha a unos píxeles se desvanece: comprimir el
      // degradado entero en ella la convertía en una raya brillante.
      const dens = Math.min(maxAlfa, Math.max(0, intensidad[x])) * suave(0, nf * 0.06, alto);
      if (dens <= 0) continue;
      const y0 = Math.max(0, Math.floor(s)), y1 = Math.min(nf, Math.ceil(i));
      for (let y = y0; y < y1; y++) {
        const q = (y + 0.5 - s) / alto;
        let k = 1;
        while (k < pa.length - 1 && pa[k][0] < q) k++;
        const A = pa[k - 1], B = pa[k];
        const u = Math.max(0, Math.min(1, (q - A[0]) / Math.max(1e-6, B[0] - A[0])));
        const o = (y * nc + x) * 4;
        d[o] = A[1] + (B[1] - A[1]) * u;
        d[o + 1] = A[2] + (B[2] - A[2]) * u;
        d[o + 2] = A[3] + (B[3] - A[3]) * u;
        d[o + 3] = (A[4] + (B[4] - A[4]) * u) * dens * 255;
      }
    }
    const tmp = this._lienzo('_rellenoTmp', nc, nf);
    tmp.getContext('2d').putImageData(img, 0, 0);
    g.drawImage(tmp, 0, 0);
  }

  /** Sombra de nube sobre el terreno.
   *
   *  La lámina de relieve está cocida con cielo despejado. Si encima hay
   *  nubosidad densa, esa parte de la montaña tiene que recibir menos luz:
   *  si no, una zona cubierta luce con el mismo contraste que una despejada,
   *  que es justo una de las contradicciones prohibidas. Se oscurece por
   *  columna, con la misma interpolación suave que el resto de campos. */
  _preparaSombraNube() {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const c = this._lienzo('_sombraOff', nc, nf);
    const g = c.getContext('2d');
    const nub = this._suaviza(this.campos.nubTotal, 9);
    this._preparaSombraViajera(nub);
    this.haySombraNube = nub.some(v => v > 45);
    if (!this.haySombraNube) return;
    const cresta = this.sup.crestaY;
    g.beginPath();
    g.moveTo(0, nf);
    for (let x = 0; x < nc; x++) {
      const y = cresta[x] >= 0 ? cresta[x] : nf;
      g.lineTo(x, y);
    }
    g.lineTo(nc - 1, nf);
    g.closePath();
    g.fillStyle = '#22354a';
    g.fill();
    g.globalCompositeOperation = 'destination-in';
    const mask = g.createLinearGradient(0, 0, nc, 0);
    const paso = Math.max(1, Math.floor(nc / 160));
    const alfa = x => {
      const v = Math.max(0, (nub[Math.min(nc - 1, x)] - 45) / 55);
      return (v * v * 0.3).toFixed(3);
    };
    for (let x = 0; x < nc; x += paso) {
      mask.addColorStop(Math.min(1, x / nc), `rgba(0,0,0,${alfa(x)})`);
    }
    mask.addColorStop(1, `rgba(0,0,0,${alfa(nc - 1)})`);
    g.fillStyle = mask;
    g.fillRect(0, 0, nc, nf);
    g.globalCompositeOperation = 'source-over';
  }

  /** Sombras de nube que cruzan la montaña. Con intervalos de nube y sol
   *  directo, el suelo es un mosaico de luz y sombra que viaja con el viento
   *  de arriba: es lo que más se ve en la montaña un día así, y la sombra fija
   *  de arriba (pensada para el cielo cubierto) no lo contaba.
   *
   *  Cuánta sombra hay sale del dato (la nubosidad de cada sector: el umbral
   *  de la textura deja en sombra esa fracción del suelo) y hacia dónde va,
   *  del viento de la cota alta. DÓNDE cae cada sombra no es dato: es una
   *  textura con semilla, como las nubes. Convención: sólo de día, con
   *  nubosidad entre ~12 y ~90 % y componente directa del sol. */
  _preparaSombraViajera(nub) {
    const luz = this.luz;
    const peso = x => suave(12, 32, nub[x]) * (1 - suave(78, 92, nub[x]));
    let hay = false, suma = 0, n = 0;
    for (let x = 0; x < nub.length; x += 8) {
      const p = peso(x);
      if (p > 0.05) { hay = true; suma += nub[x]; n++; }
    }
    this.sombraViajera = 0;
    if (!hay || luz.esNoche || luz.directa < 0.1) return;
    // Opacidad: más marcada cuanto más sol directo hay para tapar.
    this.sombraViajera = 0.2 + 0.26 * Math.min(1, luz.directa * 1.4);

    // 1. La tesela, con el umbral de la nubosidad media de donde hay claros.
    const { w, h, dens } = this._campoSombra;
    const cob = suma / n / 100;
    const umbral = 0.69 - 0.4 * cob;        // el fBm vive entre ~0,25 y ~0,75
    const tes = this._lienzo('_sombraTesela', w, h);
    const gt = tes.getContext('2d');
    const img = gt.createImageData(w, h), d = img.data;
    const [r, g, b] = luz.crepusculo ? [38, 40, 66] : [24, 44, 70];
    for (let i = 0; i < dens.length; i++) {
      const o = i * 4;
      d[o] = r; d[o + 1] = g; d[o + 2] = b;
      d[o + 3] = suave(umbral - 0.07, umbral + 0.07, dens[i]) * 255;
    }
    gt.putImageData(img, 0, 0);
    this._sombraPatron = null;              // la tesela ha cambiado

    // 2. La máscara: sólo sobre el terreno y, por columna, donde hay claros.
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const mw = Math.round(nc / 2), mh = Math.round(nf / 2);
    const m = this._lienzo('_sombraMasc', mw, mh);
    const gm = m.getContext('2d');
    const cresta = this.sup.crestaY;
    gm.beginPath();
    gm.moveTo(0, mh);
    for (let x = 0; x < nc; x += 2) gm.lineTo(x / 2, (cresta[x] >= 0 ? cresta[x] : nf) / 2);
    gm.lineTo(mw, mh);
    gm.closePath();
    gm.fillStyle = '#000';
    gm.fill();
    gm.globalCompositeOperation = 'destination-in';
    const grad = gm.createLinearGradient(0, 0, mw, 0);
    for (let k = 0; k <= 48; k++) {
      const x = Math.min(nc - 1, Math.round(k / 48 * (nc - 1)));
      grad.addColorStop(k / 48, `rgba(0,0,0,${peso(x).toFixed(3)})`);
    }
    gm.fillStyle = grad;
    gm.fillRect(0, 0, mw, mh);
    gm.globalCompositeOperation = 'source-over';
    this._lienzo('_sombraMov', mw, mh);
  }

  /** Pinta las sombras viajeras del fotograma: la tesela repetida y
   *  desplazada, recortada por la máscara, a media resolución (una sombra de
   *  nube tiene el borde blando). */
  _pintaSombraViajera(g, W, H, t) {
    const c = this._sombraMov, gc = c.getContext('2d');
    const w = c.width, h = c.height, tes = this._sombraTesela;
    if (!this._sombraPatron) this._sombraPatron = gc.createPattern(tes, 'repeat');
    // Una tesela ocupa ~0,6 del ancho y, por el acortamiento de la vista
    // oblicua, la mitad de alto en proporción: sombras tendidas sobre la ladera.
    const ex = (w * 0.62) / tes.width, ey = (h * 0.5) / tes.height;
    const sentido = this.vientoAlto < 0 ? -1 : 1;
    const ritmo = 0.4 + Math.min(1.6, Math.abs(this.vientoAlto) / 8);
    const dx = t * 0.009 * ritmo * sentido * w, dy = t * 0.0016 * h;
    gc.globalCompositeOperation = 'copy';
    gc.setTransform(ex, 0, 0, ey, dx % (tes.width * ex), dy % (tes.height * ey));
    gc.fillStyle = this._sombraPatron;
    gc.fillRect(-tes.width, -tes.height, w / ex + 2 * tes.width, h / ey + 2 * tes.height);
    gc.setTransform(1, 0, 0, 1, 0, 0);
    gc.globalCompositeOperation = 'destination-in';
    gc.drawImage(this._sombraMasc, 0, 0);
    gc.globalCompositeOperation = 'source-over';
    g.globalAlpha = this.sombraViajera;
    g.drawImage(c, 0, 0, W, H);
    g.globalAlpha = 1;
  }

  /** Velo de visibilidad. Con 40 km de visibilidad se ve todo; con 3 km, en
   *  plena nevada, las crestas del fondo desaparecen y el primer plano
   *  aguanta. Es la ley de Koschmieder: el contraste cae como
   *  exp(−3,912 · d / V), con d la distancia y V la visibilidad. La distancia
   *  sale de la profundidad de cada píxel (Superficie.profundidad), medida
   *  desde el borde delantero del dibujo. Por encima de 15 km no se pinta
   *  nada: la lámina ya lleva su perspectiva aérea de día claro, y se resta
   *  para no contarla dos veces. Tope de opacidad 0,6, convención: es una
   *  vista para leer la montaña, y el primer plano tiene que seguir ahí. */
  _preparaVelo() {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const VIS_LIMPIA = 15000;
    const vis = this.campos.visibilidad;
    this.hayVelo = vis.some(v => v > 0 && v < VIS_LIMPIA * 0.95);
    if (!this.hayVelo) return;
    const c = this._lienzo('_veloOff', nc, nf);
    const g = c.getContext('2d');
    const prof = this.sup.profundidad();
    const pr = this.pano.proyeccion;
    const fondo = pr.v_max - pr.v_min;
    const img = g.createImageData(nc, nf);
    const d = img.data, [r, gg, b] = this.tono.velo;
    const k = new Float32Array(nc);
    for (let x = 0; x < nc; x++) {
      const v = vis[x] > 0 ? vis[x] : VIS_LIMPIA;
      k[x] = Math.max(0, 3.912 * (1 / Math.max(150, v) - 1 / VIS_LIMPIA));
    }
    for (let y = 0; y < nf; y++) {
      for (let x = 0; x < nc; x++) {
        const i = y * nc + x;
        if (!k[x] || this.sup.datos[i * 4] === 0) continue;     // cielo
        const dist = prof[i] * fondo;
        const a = Math.min(0.6, 1 - Math.exp(-k[x] * dist));
        if (a < 0.01) continue;
        const o = i * 4;
        d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  /** Banco de nubes apoyado en una línea de altitud.
   *
   *  La primera versión rellenaba de blanco todo lo que quedaba por debajo
   *  del techo de niebla. Resultado: un muro que tapaba la montaña entera y
   *  dejaba la portada ilegible. Una niebla de valle real se ve como un banco
   *  de nubes del que asoman las lomas, no como una sábana. Así que esto
   *  dibuja borrones blandos a lo largo de la línea, con el relieve visible
   *  entre ellos y por debajo.
   *
   *  `intens` manda por columna: donde el dato no da niebla, no hay nube. */
  _nubesEnLinea(g, nc, nf, borde, intens, o) {
    const paso = Math.max(6, Math.round(nc / o.cuantas));
    const anchoNube = nc / o.cuantas * o.solape;
    const altoNube = nf * o.alto;
    for (let i = 0, k = 0; i < nc; i += paso, k++) {
      const x = i + (k % 2 ? paso * 0.4 : 0);
      const col = Math.min(nc - 1, Math.round(x));
      const a = Math.max(0, Math.min(o.alfaMax, intens[col] * o.alfaMax));
      if (a < 0.03) continue;
      const y = borde[col];
      if (y < -altoNube || y > nf + altoNube) continue;
      const sprite = this.sprites[k % this.sprites.length];
      // dos pasadas con tamaños distintos: el borde superior queda deshecho
      g.globalAlpha = a;
      g.drawImage(sprite, x - anchoNube / 2, y - altoNube * 0.45,
                  anchoNube, altoNube);
      g.globalAlpha = a * 0.7;
      g.drawImage(sprite, x - anchoNube * 0.35, y - altoNube * 0.1,
                  anchoNube * 0.7, altoNube * 0.75);
    }
    g.globalAlpha = 1;
  }

  /** La niebla se dibuja a su altura real: para cada columna se busca dónde
   *  corta el techo de niebla la superficie visible. Por eso puede dejar las
   *  cumbres fuera y ocupar sólo el valle. */
  _preparaNiebla() {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const c = this._lienzo('_nieblaOff', nc, nf);
    const g = c.getContext('2d');
    const { nieblaTecho, nieblaDens } = this.campos;
    this.hayNiebla = nieblaTecho.some(v => v > 0) && nieblaDens.some(v => v > 0.03);
    if (!this.hayNiebla) return;
    const crudo = new Float32Array(nc);
    for (let x = 0; x < nc; x++) {
      crudo[x] = nieblaTecho[x] > 0 ? this.sup.filaDeAltitud(x, nieblaTecho[x]) : nf + 30;
    }
    const borde = this._suaviza(this._maxMovil(this._mediana(crudo, 9), 18), 14);
    const dens = this._suaviza(nieblaDens, 10);
    // Velo tenue por debajo de la línea: el fondo del valle pierde contraste,
    // pero se sigue viendo. Tope de opacidad 0,46, no 1.
    const inf = new Float32Array(nc).fill(nf + 6);
    const v = this.tono.velo.join(',');
    this._rellena(g, nc, nf, borde, inf, [
      [0, `rgba(${v},0)`],
      [0.2, `rgba(${v},0.55)`],
      [1, `rgba(${v},0.8)`],
    ], dens, 0.46);
    // Y encima el banco de nubes propiamente dicho.
    this._nubesEnLinea(g, nc, nf, borde, dens,
      { cuantas: 26, solape: 2.2, alto: 0.2, alfaMax: 0.72 });
  }

  /** Banda de nube baja entre la base y el techo estimados de la capa. */
  _preparaCapa() {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    const c = this._lienzo('_capaOff', nc, nf);
    const g = c.getContext('2d');
    const { nubBaja, capaBase, capaTecho } = this.campos;
    this.hayCapa = nubBaja.some((v, i) => v >= 18 && capaBase[i] > 0);
    if (!this.hayCapa) return;
    const sup = new Float32Array(nc), inf = new Float32Array(nc);
    for (let x = 0; x < nc; x++) {
      const hayCapa = nubBaja[x] >= 12 && capaBase[x] > 0;
      sup[x] = hayCapa ? this.sup.filaDeAltitud(x, capaTecho[x]) : -40;
      inf[x] = hayCapa ? this.sup.filaDeAltitud(x, capaBase[x]) : -40;
      if (inf[x] <= sup[x]) inf[x] = sup[x] + 2;
    }
    const intens = new Float32Array(nc);
    for (let x = 0; x < nc; x++) intens[x] = Math.min(0.62, (nubBaja[x] / 100) * 0.7);
    const bordeSup = this._suaviza(this._maxMovil(this._mediana(sup, 7), 18), 14);
    // Primero el velo y luego las nubes, que van encima.
    // Arriba la cara iluminada de la capa, abajo su base en sombra.
    const cl = this.tono.claro.join(','), so = mezclaRGB(this.tono.claro, this.tono.sombra, 0.6).join(',');
    // La base, con el mínimo móvil: las mismas puntas que el techo, hacia
    // abajo, que dejaban rayas claras colgando de la capa.
    this._rellena(g, nc, nf, bordeSup,
      this._suaviza(this._minMovil(this._mediana(inf, 7), 18), 14), [
      [0, `rgba(${cl},0)`],
      [0.3, `rgba(${cl},0.8)`],
      [0.75, `rgba(${so},0.6)`],
      [1, `rgba(${so},0)`],
    ], this._suaviza(intens, 9), 0.8);
    this._nubesEnLinea(g, nc, nf, bordeSup, this._suaviza(intens, 8),
      { cuantas: 22, solape: 2.4, alto: 0.16, alfaMax: 0.56 });
  }

  _preparaParticulas() {
    const { precip } = this.campos;
    const nc = this.pano.raster.ancho;
    const total = precip.reduce((a, b) => a + b, 0) / nc;
    // Menos partículas que antes: el grueso de la nevada es la cortina; las
    // partículas son los copos que se distinguen uno a uno, cerca.
    const n = Math.round(Math.min(170, total * 150));
    // Se reutilizan los objetos: crear y tirar cientos en cada cambio de
    // hora es presión de memoria que se nota en el Mac de 2017.
    while (this.particulas.length < n) this.particulas.push({});
    this.particulas.length = n;
    for (const p of this.particulas) this._nuevaParticula(p, true);
  }

  /** Inclinación de lo que cae: píxeles de desplazamiento lateral por píxel
   *  de caída. Viento entre velocidad de caída, y entre la exageración
   *  vertical del dibujo, que estira la caída pero no el viento. */
  _inclinacion(col, tipo) {
    const u = this.campos.vientoU[col] || 0;
    const e = this.pano.proyeccion.exageracion_vertical;
    // Tope de 1,4 (unos 55°), convención: con la física a secas un copo a
    // 1 m/s con 28 km/h de viento viaja casi en horizontal, y a escala de
    // paisaje eso se lee como ventisca aunque sólo sea «Viento notable».
    return Math.max(-1.4, Math.min(1.4, u / CAIDA[tipo] / e));
  }

  _faseEn(p, col) {
    const f = this.faseFila[col];
    return p.y < f ? 'nieve' : p.y < f + 0.03 ? 'agua' : 'lluvia';
  }

  _nuevaParticula(p, inicial) {
    const nc = this.pano.raster.ancho;
    const { precip } = this.campos;
    // Se sortea la columna con probabilidad proporcional a la intensidad:
    // así la precipitación cae donde el dato dice que cae.
    let x = 0, intento = 0;
    do { x = Math.floor(Math.random() * nc); intento++; }
    while (intento < 24 && Math.random() > precip[x]);
    const techo = this.campos.capaBase[x] > 0
      ? this.sup.filaDeAltitud(x, this.campos.capaBase[x]) : 0;
    const y0 = Math.max(0, Math.min(0.9, techo / this.pano.raster.alto));
    p.y0 = y0;
    // Al poblar por primera vez se reparten ENTRE la base de la nube y el
    // suelo, no por todo el alto: si no, el primer medio segundo salían
    // copos cayendo por encima de las cumbres, fuera de la nube.
    p.y = inicial ? y0 + Math.random() * (1 - y0) : y0;
    // Con viento, el copo nace a barlovento: la mitad de su caída queda
    // encima de la columna sorteada y no se va entera al sector de al lado.
    const aspecto = this.atmos.height / Math.max(1, this.atmos.width);
    const inc = this._inclinacion(x, this._faseEn(p, x));
    p.x = x / nc - (inicial ? 0 : inc * (1 - y0) * aspecto * 0.5);
    // Tres planos: cerca (grande, rápido), medio y lejos (pequeño, lento y
    // velado). Sin profundidad, la nevada es una cortina plana.
    const r = Math.random();
    p.k = r < 0.25 ? 0 : r < 0.7 ? 1 : 2;
    p.vNieve = 0.035 + Math.random() * 0.04;
    p.vLluvia = 0.18 + Math.random() * 0.1;
    p.r = 1.1 + Math.random() * 1.3;
    p.fase = Math.random() * 6.28;
    return p;
  }

  /** Nieve levantada por el viento en las crestas (ventisca). Hace falta
   *  viento fuerte en la cota alta (≥ 40 km/h, el umbral de «Viento fuerte»
   *  de vientoEnCristiano) y nieve suelta: que esté nevando arriba o que el
   *  sensor mida nieve acumulada (≥ 10 cm, el ruido del sensor). Sin dato de
   *  nieve acumulada no se supone que la haya. El umbral de arrastre es
   *  convención: en la realidad depende de lo reciente y suelta que esté. */
  _preparaVentisca() {
    const nc = this.pano.raster.ancho;
    const { fuerzaAlta, nevandoAlta } = this.campos;
    const suelo = this.nieveAcumulada != null && this.nieveAcumulada >= 10;
    const peso = new Float32Array(nc);
    let suma = 0;
    for (let x = 0; x < nc; x++) {
      if (this.sup.crestaY[x] < 0) continue;
      const suelta = suelo || nevandoAlta[x] > 0.5;
      const f = fuerzaAlta[x] - 40;
      if (!suelta || f < 0) continue;
      peso[x] = Math.min(1, 0.25 + f / 40);
      suma += peso[x];
    }
    this.pesoVentisca = peso;
    const n = suma ? Math.round(Math.min(110, 20 + (suma / nc) * 160)) : 0;
    while (this.ventisca.length < n) this.ventisca.push({});
    this.ventisca.length = n;
    for (const p of this.ventisca) this._nuevaVentisca(p, true);
  }

  _nuevaVentisca(p, inicial) {
    const nc = this.pano.raster.ancho, nf = this.pano.raster.alto;
    let x = 0, intento = 0;
    do { x = Math.floor(Math.random() * nc); intento++; }
    while (intento < 40 && Math.random() > this.pesoVentisca[x]);
    const f = this.pesoVentisca[x];
    const u = this.campos.vientoUAlta[x] || 0;
    const fuerza = Math.max(1, this.campos.fuerzaAlta[x] / 3.6);
    // Sale a sotavento de la cresta, en la dirección del viento en pantalla;
    // si el viento sopla hacia el fondo, la nube de nieve sube.
    const lado = u / fuerza;
    p.x = x / nc; p.y = (this.sup.crestaY[x] + 1) / nf;
    // Hasta ~0,1 del ancho (algo más de 1 km) antes de deshacerse.
    p.vx = lado * (0.014 + f * 0.022) + (Math.random() - 0.5) * 0.004;
    p.vy = -(0.006 + Math.random() * 0.014) * (1.2 - Math.abs(lado) * 0.6);
    p.max = 1.3 + Math.random() * 1.5;
    p.vida = inicial ? Math.random() * p.max : 0;
    p.f = f;
    return p;
  }

  /* --------------------------------------------------------- fotogramas */

  arranca() {
    if (this.animando || this.reducido) { this._pinta(performance.now()); return; }
    this.animando = true;
    // Unos 30 fotogramas por segundo, con margen: los fotogramas de la
    // pantalla no llegan exactos (16,6 ms ± algo) y con un corte justo a
    // 33,3 ms a veces se saltaba uno más; la nieve caía a trompicones.
    const paso = ts => {
      if (!this.animando) return;
      if (this.visible && ts - (this._ultimo || 0) >= 1000 / 30 - 4) { this._ultimo = ts; this._pinta(ts); }
      this._raf = requestAnimationFrame(paso);
    };
    this._raf = requestAnimationFrame(paso);
  }

  para() {
    this.animando = false;
    if (this._raf) cancelAnimationFrame(this._raf);
  }

  _pinta(ts) {
    if (!this.estado) return;
    this._pintaCielo(ts);
    this._pintaAtmosfera(ts);
  }

  _pintaCielo(ts) {
    const g = this.gCielo, W = this.cielo.width, H = this.cielo.height;
    const luz = this.luz;
    const horizonte = H * 0.82;
    g.clearRect(0, 0, W, H);

    // Degradado base según el momento del día y la nubosidad media.
    const nub = Math.min(1, luz.nubosidadMedia / 100);
    let arriba, abajo;
    if (luz.esNoche) {
      arriba = mezclaColor(COLOR.noche, '#121d2c', nub * 0.6);
      abajo = mezclaColor('#16314b', '#2a3744', nub * 0.5);
    } else if (luz.crepusculo) {
      arriba = mezclaColor('#2f5680', '#5a6a7a', nub * 0.7);
      abajo = mezclaColor('#e3a173', '#b8b2ac', nub * 0.8);
    } else {
      arriba = mezclaColor('#2E6FB0', '#7C8E9E', nub);
      abajo = mezclaColor('#D6E9F6', '#CBD6DE', nub);
    }
    const grad = g.createLinearGradient(0, 0, 0, horizonte);
    grad.addColorStop(0, arriba);
    grad.addColorStop(1, abajo);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Oscurecimiento por sectores: donde hay más nube, el cielo es más plomo.
    const sectores = this.pano.sectores;
    const gh = g.createLinearGradient(0, 0, W, 0);
    for (const s of sectores) {
      const v = this.estado.sectores[s.id]?.cotas.alta.nubosidad ?? 0;
      const a = Math.min(0.34, (v / 100) ** 1.6 * 0.34);
      gh.addColorStop(Math.max(0, Math.min(1, s.cx / this.pano.ancho)),
                      `rgba(104,120,134,${a})`);
    }
    g.fillStyle = gh;
    g.fillRect(0, 0, W, horizonte);

    if (luz.esNoche) this._pintaEstrellas(g, W, horizonte, ts);

    // Sol o luna. El azimut real se mapea sobre el eje de la panorámica; es
    // una aproximación declarada: en una proyección paralela el sol no tiene
    // una posición exacta en pantalla.
    const astro = luz.esNoche ? luz.luna : luz.sol;
    const visible = luz.esNoche ? luz.lunaVisible : luz.sol.altitud > -1;
    if (visible) {
      // El borde izquierdo de la panorámica mira al azimut (derecha − 180°) y
      // el derecho al azimut de la derecha: media vuelta de horizonte repartida
      // a lo ancho. Antes esto se anclaba al centro y además dividía entre 190,
      // así que el sol de media mañana se iba fuera del lienzo y no se veía.
      const azDer = this.pano.proyeccion.azimut_pantalla_derecha;
      const azIzq = (azDer - 180 + 360) % 360;
      const x = W * (((astro.azimut - azIzq + 360) % 360) / 180);
      const y = horizonte - (Math.min(62, Math.max(0, astro.altitud)) / 62) * (horizonte - H * 0.06);
      if (x > -W * 0.15 && x < W * 1.15) {
        const r = luz.esNoche ? W * 0.013 : W * 0.016;
        const brillo = luz.esNoche ? 0.55 * (0.3 + luz.luna.iluminacion * 0.7)
                                   : 0.5 + 0.5 * luz.directa;
        const col = luz.esNoche ? '233,241,250' : (luz.crepusculo ? '255,196,138' : '255,246,214');
        // El cielo no es igual de claro en todas partes: hacia el sol la luz
        // dispersada lo aclara (y lo calienta con el sol bajo). Proporcional
        // a la componente directa: con el cielo cubierto no hay resplandor.
        if (!luz.esNoche && luz.directa > 0.04) {
          const R = W * (luz.crepusculo ? 0.6 : 0.46);
          const amplio = g.createRadialGradient(x, y, 0, x, y, R);
          const a = (luz.crepusculo ? 0.42 : 0.26) * luz.directa;
          amplio.addColorStop(0, `rgba(${col},${a})`);
          amplio.addColorStop(0.45, `rgba(${col},${a * 0.32})`);
          amplio.addColorStop(1, `rgba(${col},0)`);
          g.fillStyle = amplio;
          g.fillRect(0, 0, W, horizonte);
        }
        const halo = g.createRadialGradient(x, y, 0, x, y, r * 9);
        halo.addColorStop(0, `rgba(${col},${0.5 * brillo})`);
        halo.addColorStop(0.35, `rgba(${col},${0.14 * brillo})`);
        halo.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = halo;
        g.beginPath(); g.arc(x, y, r * 9, 0, 7); g.fill();
        g.fillStyle = `rgba(${col},${Math.min(1, 0.72 + brillo * 0.28)})`;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        if (luz.esNoche) {           // fase: se recorta la parte no iluminada
          g.globalCompositeOperation = 'destination-out';
          const desf = (luz.luna.fase < 0.5 ? 1 : -1) * r * 2 * (1 - luz.luna.iluminacion);
          g.beginPath(); g.arc(x + desf, y, r * 1.02, 0, 7); g.fill();
          g.globalCompositeOperation = 'source-over';
        }
        this.astroPantalla = { x: x / W, y: y / H };
      }
    } else this.astroPantalla = null;

    // Nubosidad alta y media: jirones lentos sobre la franja de cielo.
    this._pintaNubesAltas(g, W, horizonte, ts);
    const resto = this._resto(ts);
    if (resto > 0 && this._antesCielo?.width === W) {
      g.globalAlpha = resto;
      g.drawImage(this._antesCielo, 0, 0);
      g.globalAlpha = 1;
    }
  }

  /** Estrellas con el cielo despejado. Se apagan donde hay nube (por
   *  columna, el mismo dato que oscurece el cielo) y con luna llena se ven
   *  menos, como en la montaña de verdad. Fijas por semilla. */
  _pintaEstrellas(g, W, horizonte, ts) {
    const { nubTotal } = this.campos;
    const nc = nubTotal.length;
    const luna = this.luz.lunaVisible ? 1 - 0.6 * this.luz.luna.iluminacion : 1;
    const t = this.reducido ? 0 : ts * 0.001;
    g.fillStyle = COLOR.hielo;
    for (const e of this._estrellas) {
      const nub = nubTotal[Math.min(nc - 1, Math.floor(e.x * nc))];
      const a = Math.max(0, 1 - nub / 45) * luna * e.b * (0.8 + 0.2 * Math.sin(t * 1.3 + e.f));
      if (a < 0.04) continue;
      g.globalAlpha = a;
      // nunca por debajo de un píxel del lienzo, que va a ~0,6 de la pantalla
      const s = Math.max(1, e.r * W / 700);
      g.fillRect(e.x * W - s / 2, e.y * horizonte - s / 2, s, s);
    }
    g.globalAlpha = 1;
  }

  _pintaNubesAltas(g, W, horizonte, ts) {
    const { nubAlta, nubMedia } = this.campos;
    const nc = nubAlta.length;
    // Las nubes viajan con el viento de arriba, hacia donde sopla en
    // pantalla y más deprisa cuanto más sopla. Antes iban siempre a la
    // derecha, a la misma velocidad.
    const sentido = this.vientoAlto < 0 ? -1 : 1;
    const ritmo = 0.4 + Math.min(1.6, Math.abs(this.vientoAlto) / 8);
    const t = this.reducido ? 0 : ts * 0.000006 * ritmo * sentido;
    g.save();
    for (let capa = 0; capa < 2; capa++) {
      const campo = capa === 0 ? nubAlta : nubMedia;
      const vel = capa === 0 ? 0.55 : 1.0;
      const base = capa === 0 ? horizonte * 0.22 : horizonte * 0.46;
      const formas = capa === 0 ? this.formas.cirro : this.formas.estrato;
      for (let k = 0; k < 16; k++) {
        const u = ((k / 16 + t * vel) % 1 + 1) % 1;
        const col = Math.min(nc - 1, Math.floor(u * nc));
        const cob = campo[col] / 100;
        if (cob < 0.08) continue;
        const f = formas[k % formas.length];
        const x = u * (W * 1.2) - W * 0.1;
        const y = base + Math.sin(k * 2.4) * horizonte * 0.08;
        const s = W * (capa === 0 ? 0.22 : 0.24) * (0.7 + cob * 0.7);
        const alto = s * f.h / f.w;
        g.globalAlpha = Math.min(0.75, cob * (capa === 0 ? 0.6 : 0.8));
        g.drawImage(f.canvas, x - s / 2, y - alto / 2, s, alto);
      }
    }
    g.restore();
  }

  _pintaAtmosfera(ts) {
    const g = this.gAtmos, W = this.atmos.width, H = this.atmos.height;
    g.clearRect(0, 0, W, H);
    const t = this.reducido ? 0 : ts * 0.001;

    if (this.haySombraNube) g.drawImage(this._sombraOff, 0, 0, W, H);
    if (this.sombraViajera) this._pintaSombraViajera(g, W, H, t);
    if (this.hayVelo) g.drawImage(this._veloOff, 0, 0, W, H);
    if (this.hayCapa) {
      // deriva lenta y respiración vertical: la capa está viva, no vibra
      const dx = Math.sin(t * 0.05) * W * 0.012;
      const dy = Math.sin(t * 0.08) * H * 0.006;
      g.globalAlpha = 0.74;
      g.drawImage(this._capaOff, dx, dy, W, H);
      g.globalAlpha = 0.30;
      g.drawImage(this._capaOff, -dx * 1.7, -dy, W, H);
      g.globalAlpha = 1;
    }
    if (this.hayNiebla) {
      const dy = Math.sin(t * 0.06) * H * 0.004;
      g.drawImage(this._nieblaOff, 0, dy, W, H);
    }
    if (this.hayCortina?.nieve || this.hayCortina?.lluvia) this._pintaCortinas(g, W, H, t);
    if (this.ventisca.length) this._pintaVentisca(g, W, H);
    if (this.particulas.length) this._pintaPrecipitacion(g, W, H, t);
    const resto = this._resto(ts);
    if (resto > 0 && this._antesAtmos?.width === W) {
      g.globalAlpha = resto;
      g.drawImage(this._antesAtmos, 0, 0);
      g.globalAlpha = 1;
    }
  }

  /** La cortina: el grano de la textura (ya inclinado por el viento, ver
   *  _preparaCortina) cae a su velocidad en la dirección de caída y se
   *  recorta por la máscara de su fase. Se pinta a
   *  un tercio de resolución: el grano queda más blando, que es como se ve
   *  una nevada a kilómetros, y cuesta la novena parte. Las máscaras se
   *  escalan una vez a ese tamaño, no en cada fotograma. */
  _pintaCortinas(g, W, H, t) {
    const W2 = Math.max(2, Math.round(W / 3)), H2 = Math.max(2, Math.round(H / 3));
    const c = this._cortina || (this._cortina = document.createElement('canvas'));
    if (c.width !== W2 || c.height !== H2) { c.width = W2; c.height = H2; this._patrones = null; }
    const gc = c.getContext('2d');
    if (this._mascEscalada?.origen !== this._mascNieve || this._mascEscalada.w !== W2 || this._mascEscalada.v !== this._versionCortina) {
      const escala = fuente => {
        const m = document.createElement('canvas');
        m.width = W2; m.height = H2;
        m.getContext('2d').drawImage(fuente, 0, 0, W2, H2);
        return m;
      };
      this._mascEscalada = { origen: this._mascNieve, w: W2, v: this._versionCortina,
                             nieve: escala(this._mascNieve), lluvia: escala(this._mascLluvia) };
    }
    if (!this._patrones) {
      this._patrones = {};
      for (const fase of ['nieve', 'lluvia']) {
        this._patrones[fase] = this._texturas[fase].map(tx => gc.createPattern(tx, 'repeat'));
      }
    }
    for (const fase of ['nieve', 'lluvia']) {
      if (!this.hayCortina[fase]) continue;
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.globalCompositeOperation = 'source-over';
      gc.globalAlpha = 1;
      gc.clearRect(0, 0, W2, H2);
      const inc = this.incCortina[fase];
      CAPAS_CORTINA[fase].forEach((capa, i) => {
        const pat = this._patrones[fase][i];
        const lado = this._texturas[fase][i].width;
        const baja = t * capa.vel * H2;
        // el copo no cae recto ni en calma: un vaivén lento de la cortina
        const vaiven = fase === 'nieve' ? Math.sin(t * 0.4 + i * 2) * 1.5 : 0;
        const mod = v => ((v % lado) + lado) % lado;
        pat.setTransform(new DOMMatrix([1, 0, 0, 1, mod(baja * inc + vaiven + i * 23), mod(baja)]));
        gc.globalAlpha = capa.alfa;
        gc.fillStyle = pat;
        gc.fillRect(0, 0, W2, H2);
      });
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.globalAlpha = 1;
      gc.globalCompositeOperation = 'destination-in';
      gc.drawImage(this._mascEscalada[fase], 0, 0);
      gc.globalCompositeOperation = 'source-over';
      g.drawImage(c, 0, 0, W, H);
    }
  }

  _pintaVentisca(g, W, H) {
    const dt = this.reducido ? 0 : 0.016 * 2;
    const tam = W / 70;
    for (const p of this.ventisca) {
      p.vida += dt;
      if (p.vida > p.max) this._nuevaVentisca(p, false);
      const e = p.vida / p.max;
      // sube con el remolino y vuelve a caer: la nieve pesa
      const x = (p.x + p.vx * p.vida) * W;
      const y = (p.y + p.vy * p.vida + 0.012 * p.vida * p.vida) * H;
      const s = tam * (0.35 + e * 1.4);
      g.globalAlpha = 0.3 * p.f * Math.sin(Math.PI * Math.min(1, e * 1.15));
      g.drawImage(this.punto, x - s / 2, y - s / 2, s, s);
    }
    g.globalAlpha = 1;
  }

  /** Nieve, aguanieve y lluvia. Cada partícula cae con la velocidad de su
   *  fase y el viento de su columna la inclina; al cruzar la cota donde el
   *  motor cambia de fase, el copo se funde y cae como gota. Fuera del área
   *  donde precipita se desvanece: el viento la puede sacar del sector, pero
   *  el dato no dice que allí precipite. */
  _pintaPrecipitacion(g, W, H, t) {
    const nc = this.pano.raster.ancho;
    const { precip, racheo } = this.campos;
    const aspecto = H / W;
    const cubos = this._cubos;
    for (const c of cubos) c.length = 0;
    const PROF = [1.35, 1, 0.68];
    for (const p of this.particulas) {
      const col = Math.max(0, Math.min(nc - 1, Math.round(p.x * nc)));
      const fase = this._faseEn(p, col);
      const vy = (fase === 'nieve' ? p.vNieve : fase === 'agua' ? p.vLluvia * 0.5 : p.vLluvia) * PROF[p.k];
      const inc = this._inclinacion(col, fase);
      if (!this.reducido) {
        p.y += vy * 0.016;
        p.x += vy * 0.016 * inc * aspecto;
        if (p.y > 1.02 || p.x < -0.06 || p.x > 1.06) { this._nuevaParticula(p, false); continue; }
      }
      const alfa = Math.min(1, precip[col] * 3);
      const q = Math.round(alfa * 3);
      if (!q) continue;
      p._inc = inc; p._vy = vy; p._fase = fase;
      const tipo = fase === 'nieve' ? 0 : fase === 'agua' ? 1 : 2;
      cubos[(tipo * 3 + p.k) * 4 + q].push(p);
    }
    const velo = this.tono.velo;
    const grosor = Math.max(1, W / 700);
    for (let tipo = 0; tipo < 3; tipo++) {
      const propio = tipo === 0 ? this.tono.copo : tipo === 1 ? mezclaRGB(this.tono.copo, this.tono.gota, 0.5) : this.tono.gota;
      for (let k = 0; k < 3; k++) {
        // lo lejano se tiñe del velo del aire, como el relieve
        const col = (k === 2 ? mezclaRGB(propio, velo, 0.45) : propio).join(',');
        const base = [0.9, 0.8, 0.55][k];
        for (let q = 1; q < 4; q++) {
          const lista = cubos[(tipo * 3 + k) * 4 + q];
          if (!lista.length) continue;
          const a = base * q / 3;
          if (tipo === 0) {
            // Copos: manchas blandas, no discos. Cerca son grandes, pocos y
            // desenfocados (poca opacidad); lejos, puntos finos. Con viento
            // dejan estela en la dirección en que viajan.
            // Cada copo, un núcleo y un halo tenue, en dos trazados por grupo
            // (con una imagen por copo costaba 4 ms por fotograma).
            const tam = [1.7, 0.85, 0.55][k] * grosor;
            const [aNucleo, aHalo] = [[0.22, 0.12], [0.75, 0.2], [0.6, 0.15]][k];
            for (const [factor, alfaCapa] of [[2.4, aHalo], [1, aNucleo]]) {
              g.fillStyle = `rgba(${col},${a * alfaCapa})`;
              g.beginPath();
              for (const p of lista) {
                // el remolino crece con las rachas
                const giro = 0.004 + Math.min(0.012, (racheo[Math.round(p.x * (nc - 1))] || 0) * 0.0012);
                const x = (p.x + Math.sin(t * 0.7 + p.fase) * giro) * W;
                const y = p.y * H, r = tam * p.r * factor;
                g.moveTo(x + r, y);
                g.arc(x, y, r, 0, 7);
                if (factor > 1 && Math.abs(p._inc) > 0.5 && k > 0) {
                  // estela en la dirección en que viaja
                  const n = Math.hypot(1, p._inc), e = r * 0.8;
                  const xe = x - (p._inc / n) * e, ye = y - e / n;
                  g.moveTo(xe + r * 0.8, ye);
                  g.arc(xe, ye, r * 0.8, 0, 7);
                }
              }
              g.fill();
            }
          } else {
            // La gota se ve como un trazo: lo que recorre mientras el ojo la
            // mira. Va en la dirección real de caída, inclinada por el viento.
            g.strokeStyle = `rgba(${col},${a * (tipo === 1 ? 0.6 : 0.5)})`;
            g.lineWidth = [1, 0.8, 0.6][k] * grosor;
            g.beginPath();
            for (const p of lista) {
              const x = p.x * W, y = p.y * H;
              const largo = H * (tipo === 1 ? 0.009 : 0.02) * PROF[p.k];
              const n = Math.hypot(1, p._inc);
              g.moveTo(x, y);
              g.lineTo(x - (p._inc / n) * largo, y - largo / n);
            }
            g.stroke();
          }
        }
      }
    }
  }
}
