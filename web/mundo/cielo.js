/* COTA · motor visual atmosférico.
 *
 * Capas, de atrás a delante:
 *   1. cielo      · degradado, sol o luna, nubosidad alta y media   (animado)
 *   2. terreno    · sombreado por la posición real del sol          (estático)
 *   3. SVG        · perfiles, curvas, pistas, remontes, rótulos     (estático)
 *   4. atmósfera  · nube baja, niebla de valle, precipitación       (animado)
 *
 * Las capas estáticas sólo se redibujan cuando cambia la hora o el escenario.
 * En cada fotograma se mueven dos lienzos y poco más: la portada tiene que ir
 * fluida, y eso se consigue no repintando lo que no cambia.
 *
 * Todo lo que se pinta sale del estado derivado en meteo.js. No hay ningún
 * efecto "decorativo" que no responda a un dato.
 */

const COLOR = {
  noche: '#071729', navy: '#0B1F33', tecnico: '#176CE9',
  glaciar: '#67C8EB', hielo: '#F4F8FB', pizarra: '#7893A8', naranja: '#FF6B2C',
};

const mezclaColor = (a, b, t) => {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

function borrón(tam) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  const g = c.getContext('2d');
  for (let i = 0; i < 5; i++) {
    const r = tam * (0.22 + Math.random() * 0.2);
    const x = tam / 2 + (Math.random() - 0.5) * tam * 0.44;
    const y = tam / 2 + (Math.random() - 0.5) * tam * 0.3;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.5)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  return c;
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
    this.sprites = [borrón(192), borrón(192), borrón(192)];
    this.particulas = [];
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
  aplica(estado, luz) {
    this.estado = estado;
    this.luz = luz;
    this._eligeLamina(luz);
    this._prepara();
    this._pinta(performance.now());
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
    const url = new URL(`../datos/relieve/${elegida.fichero}`, import.meta.url).href;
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

    this.campos = {
      nubAlta: porColumna(sectores, id => S(id)?.cotas.alta.nubosidadAlta ?? 0, nc, A),
      nubMedia: porColumna(sectores, id => S(id)?.cotas.alta.nubosidadMedia ?? 0, nc, A),
      nubBaja: porColumna(sectores, id => S(id)?.capaBaja?.cobertura ?? 0, nc, A),
      capaBase: porColumna(sectores, id => S(id)?.capaBaja?.base ?? null, nc, A),
      capaTecho: porColumna(sectores, id => S(id)?.capaBaja?.techo ?? null, nc, A),
      nieblaTecho: porColumna(sectores, id => S(id)?.niebla?.techo ?? null, nc, A),
      nieblaDens: porColumna(sectores, id => S(id)?.niebla?.densidad ?? 0, nc, A),
      nubTotal: porColumna(sectores, id => S(id)?.cotas.alta.nubosidad ?? 0, nc, A),
      nieve: porColumna(sectores, id => {
        const s = S(id); if (!s) return 0;
        const c = [s.cotas.alta, s.cotas.media];
        return c.some(x => x.tipoPrecip === 'nieve') ? s.cotas.alta.intensidadPrecip : 0;
      }, nc, A),
      lluvia: porColumna(sectores, id => {
        const s = S(id); if (!s) return 0;
        return ['lluvia', 'aguanieve'].includes(s.cotas.baja.tipoPrecip) ? s.cotas.baja.intensidadPrecip : 0;
      }, nc, A),
    };

    this._preparaSombraNube();
    this._preparaNiebla();
    this._preparaCapa();
    this._preparaParticulas();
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
    g.beginPath();
    g.moveTo(0, bordeSup[0]);
    for (let x = 1; x < nc; x++) g.lineTo(x, bordeSup[x]);
    for (let x = nc - 1; x >= 0; x--) g.lineTo(x, bordeInf[x]);
    g.closePath();
    let yMin = Infinity, yMax = -Infinity;
    for (let x = 0; x < nc; x++) {
      if (bordeSup[x] < yMin) yMin = bordeSup[x];
      if (bordeInf[x] > yMax) yMax = bordeInf[x];
    }
    yMin = Math.max(-nf, yMin); yMax = Math.min(nf * 2, yMax);
    const grad = g.createLinearGradient(0, yMin, 0, yMax);
    for (const [p, col] of paradas) grad.addColorStop(p, col);
    g.fillStyle = grad;
    g.fill();
    // máscara horizontal: la densidad manda cuánto tapa cada zona
    g.globalCompositeOperation = 'destination-in';
    const mask = g.createLinearGradient(0, 0, nc, 0);
    const paso = Math.max(1, Math.floor(nc / 160));
    for (let x = 0; x < nc; x += paso) {
      mask.addColorStop(Math.min(1, x / nc),
        `rgba(0,0,0,${Math.min(maxAlfa, Math.max(0, intensidad[x]))})`);
    }
    mask.addColorStop(1, `rgba(0,0,0,${Math.min(maxAlfa, Math.max(0, intensidad[nc - 1]))})`);
    g.fillStyle = mask;
    g.fillRect(0, 0, nc, nf);
    g.globalCompositeOperation = 'source-over';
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
    const borde = this._suaviza(this._mediana(crudo, 9), 7);
    const dens = this._suaviza(nieblaDens, 10);
    // Velo tenue por debajo de la línea: el fondo del valle pierde contraste,
    // pero se sigue viendo. Tope de opacidad 0,46, no 1.
    const inf = new Float32Array(nc).fill(nf + 6);
    this._rellena(g, nc, nf, borde, inf, [
      [0, 'rgba(242,248,253,0)'],
      [0.2, 'rgba(238,246,252,0.55)'],
      [1, 'rgba(232,242,250,0.8)'],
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
    const bordeSup = this._suaviza(this._mediana(sup, 7), 6);
    // Primero el velo y luego las nubes: _rellena termina con un recorte
    // destination-in que borraría cualquier cosa pintada antes.
    this._rellena(g, nc, nf, bordeSup,
      this._suaviza(this._mediana(inf, 7), 6), [
      [0, 'rgba(250,253,255,0)'],
      [0.3, 'rgba(246,251,254,0.8)'],
      [0.75, 'rgba(238,246,252,0.6)'],
      [1, 'rgba(232,242,249,0)'],
    ], this._suaviza(intens, 9), 0.8);
    this._nubesEnLinea(g, nc, nf, bordeSup, this._suaviza(intens, 8),
      { cuantas: 22, solape: 2.4, alto: 0.16, alfaMax: 0.56 });
  }

  _preparaParticulas() {
    const { nieve, lluvia } = this.campos;
    const nc = this.pano.raster.ancho;
    const total = nieve.reduce((a, b) => a + b, 0) / nc;
    const totalLl = lluvia.reduce((a, b) => a + b, 0) / nc;
    const n = Math.round(Math.min(230, (total * 190 + totalLl * 120)));
    this.particulas.length = 0;
    for (let i = 0; i < n; i++) this.particulas.push(this._nuevaParticula(true));
  }

  _nuevaParticula(inicial) {
    const nc = this.pano.raster.ancho;
    const { nieve, lluvia } = this.campos;
    // Se sortea la columna con probabilidad proporcional a la intensidad:
    // así la precipitación cae donde el dato dice que cae.
    let x = 0, intento = 0;
    do { x = Math.floor(Math.random() * nc); intento++; }
    while (intento < 24 && Math.random() > Math.max(nieve[x], lluvia[x]));
    const esNieve = nieve[x] >= lluvia[x];
    const techo = this.campos.capaBase[x] > 0
      ? this.sup.filaDeAltitud(x, this.campos.capaBase[x]) : 0;
    const y0 = Math.max(0, Math.min(0.9, techo / this.pano.raster.alto));
    return {
      // Al poblar por primera vez se reparten ENTRE la base de la nube y el
      // suelo, no por todo el alto: si no, el primer medio segundo salían
      // copos cayendo por encima de las cumbres, fuera de la nube.
      x: x / nc,
      y: inicial ? y0 + Math.random() * (1 - y0) : y0,
      y0,
      esNieve,
      v: esNieve ? 0.035 + Math.random() * 0.04 : 0.18 + Math.random() * 0.1,
      r: esNieve ? 1.1 + Math.random() * 1.3 : 0.7,
      fase: Math.random() * 6.28,
    };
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
        const halo = g.createRadialGradient(x, y, 0, x, y, r * 9);
        const col = luz.esNoche ? '233,241,250' : (luz.crepusculo ? '255,196,138' : '255,246,214');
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
  }

  _pintaNubesAltas(g, W, horizonte, ts) {
    const { nubAlta, nubMedia } = this.campos;
    const nc = nubAlta.length;
    const t = this.reducido ? 0 : ts * 0.000006;
    g.save();
    for (let capa = 0; capa < 2; capa++) {
      const campo = capa === 0 ? nubAlta : nubMedia;
      const vel = capa === 0 ? 0.55 : 1.0;
      const base = capa === 0 ? horizonte * 0.22 : horizonte * 0.46;
      const sprite = this.sprites[capa];
      for (let k = 0; k < 16; k++) {
        const u = (k / 16 + t * vel) % 1;
        const col = Math.min(nc - 1, Math.floor(u * nc));
        const cob = campo[col] / 100;
        if (cob < 0.08) continue;
        const x = u * (W * 1.2) - W * 0.1;
        const y = base + Math.sin(k * 2.4) * horizonte * 0.08;
        const s = W * (capa === 0 ? 0.17 : 0.22) * (0.7 + cob * 0.7);
        g.globalAlpha = Math.min(0.5, cob * (capa === 0 ? 0.42 : 0.55));
        g.drawImage(sprite, x - s / 2, y - s / 4, s, s / 2);
      }
    }
    g.restore();
  }

  _pintaAtmosfera(ts) {
    const g = this.gAtmos, W = this.atmos.width, H = this.atmos.height;
    g.clearRect(0, 0, W, H);
    const t = this.reducido ? 0 : ts * 0.001;

    if (this.haySombraNube) g.drawImage(this._sombraOff, 0, 0, W, H);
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
    if (this.particulas.length) this._pintaPrecipitacion(g, W, H, t);
  }

  _pintaPrecipitacion(g, W, H, t) {
    const nieve = [], lluvia = [];
    for (const p of this.particulas) {
      if (!this.reducido) {
        p.y += p.v * 0.016;
        if (p.y > 1.02) { Object.assign(p, this._nuevaParticula(false)); p.y = p.y0; }
      }
      (p.esNieve ? nieve : lluvia).push(p);
    }
    if (nieve.length) {
      g.fillStyle = 'rgba(255,255,255,0.86)';
      g.beginPath();
      for (const p of nieve) {
        const x = (p.x + Math.sin(t * 0.7 + p.fase) * 0.006) * W;
        const y = p.y * H;
        g.moveTo(x + p.r, y);
        g.arc(x, y, p.r, 0, 7);
      }
      g.fill();
    }
    if (lluvia.length) {
      g.strokeStyle = 'rgba(214,232,244,0.6)';
      g.lineWidth = 0.9;
      g.beginPath();
      for (const p of lluvia) {
        const x = p.x * W, y = p.y * H;
        g.moveTo(x, y); g.lineTo(x + W * 0.002, y + H * 0.018);
      }
      g.stroke();
    }
  }
}
