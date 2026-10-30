/* COTA · moverse por la estación en el teléfono.
 *
 * En pantalla estrecha (`data-modo="recorrer"`) la montaña no cabe: se
 * recorre dentro de su marco. El desplazamiento es el NATIVO del navegador
 * (un dedo, en los dos ejes, con su inercia): es el más ágil que hay y no se
 * imita. Lo que se añade es el zoom:
 *   · pellizco con dos dedos, alrededor del punto entre los dedos,
 *   · doble toque: acerca ahí (o vuelve a la vista entera si ya estaba cerca),
 *   · botones + y − (y la tecla + / − con el foco en ellos).
 *
 * Mientras dura el pellizco la escena sólo se transforma (`transform`, que no
 * repinta nada); al soltar se fija el tamaño de verdad (`--zoom`, que cambia
 * el alto de la escena en mundo.css) y el desplazamiento, para que el relieve
 * y las pistas se vuelvan a dibujar nítidos a esa escala. Sólo `transform`
 * durante el gesto, como pide el resto del movimiento de la página.
 */

// Hasta ×3: las láminas del relieve miden 1.760 px y más cerca sólo se ve borroso.
export const ZOOM_MIN = 1, ZOOM_MAX = 3;
const PASO = 1.6;                     // botones y doble toque
const DOBLE_MS = 300, DOBLE_PX = 24;  // dos toques así de juntos son un doble toque

const limita = z => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/**
 * @param wrap      el marco que se desplaza (#escenaWrap)
 * @param escena    lo que se escala (#escena)
 * @param controles contenedor de los botones (+, −)
 * @param alCambiar(z) se llama al fijar un zoom nuevo (para redibujar lienzos)
 */
export function activaZoom(wrap, escena, controles, alCambiar) {
  let z = 1;
  const activo = () => wrap.dataset.modo === 'recorrer';

  // Fija el zoom `nuevo` dejando el punto (px, py) del marco donde estaba.
  const fija = (nuevo, px = wrap.clientWidth / 2, py = wrap.clientHeight / 2) => {
    nuevo = limita(nuevo);
    const k = nuevo / z;
    const x = (wrap.scrollLeft + px) * k - px;
    const y = (wrap.scrollTop + py) * k - py;
    z = nuevo;
    wrap.style.setProperty('--zoom', String(z));
    wrap.dataset.zoom = z > 1.01 ? 'si' : 'no';
    wrap.scrollLeft = x;
    wrap.scrollTop = y;
    pintaBotones();
    alCambiar?.(z);
  };

  const [mas, menos] = controles.querySelectorAll('button');
  const pintaBotones = () => {
    mas.disabled = z >= ZOOM_MAX - 0.01;
    menos.disabled = z <= ZOOM_MIN + 0.01;
  };
  mas.onclick = () => fija(z * PASO);
  menos.onclick = () => fija(z / PASO);
  pintaBotones();

  /* ---------------------------------------------------------- pellizco */
  let pinza = null;          // { d, px, py, qx, qy, s, tx, ty }
  let marco = 0;
  const relativo = t => {
    const r = wrap.getBoundingClientRect();
    return [t.clientX - r.left, t.clientY - r.top];
  };
  const medio = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  wrap.addEventListener('touchstart', e => {
    if (!activo() || e.touches.length !== 2) return;
    const a = relativo(e.touches[0]), b = relativo(e.touches[1]);
    const [px, py] = medio(a, b);
    // El punto de la escena (en px de la escena a este zoom) bajo los dedos.
    pinza = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, qx: wrap.scrollLeft + px, qy: wrap.scrollTop + py,
              s: 1, px, py };
    escena.style.transformOrigin = '0 0';
    escena.style.willChange = 'transform';
  }, { passive: true });

  wrap.addEventListener('touchmove', e => {
    if (!pinza || e.touches.length !== 2) return;
    e.preventDefault();          // ni zoom de la página ni desplazamiento
    const a = relativo(e.touches[0]), b = relativo(e.touches[1]);
    const [px, py] = medio(a, b);
    pinza.s = limita(z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinza.d) / z;
    pinza.px = px; pinza.py = py;
    if (marco) return;
    marco = requestAnimationFrame(() => {
      marco = 0;
      if (!pinza) return;
      // Que el punto agarrado siga entre los dedos (también al arrastrar con dos).
      const tx = wrap.scrollLeft + pinza.px - pinza.qx * pinza.s;
      const ty = wrap.scrollTop + pinza.py - pinza.qy * pinza.s;
      escena.style.transform = `translate(${tx}px, ${ty}px) scale(${pinza.s})`;
    });
  }, { passive: false });

  const suelta = () => {
    if (!pinza) return;
    const p = pinza;
    pinza = null;
    cancelAnimationFrame(marco); marco = 0;
    escena.style.transform = '';
    escena.style.willChange = '';
    // Fijar: el punto agarrado queda donde estaban los dedos al soltar.
    const nuevo = limita(z * p.s);
    const k = nuevo / z;
    z = nuevo;
    wrap.style.setProperty('--zoom', String(z));
    wrap.dataset.zoom = z > 1.01 ? 'si' : 'no';
    wrap.scrollLeft = p.qx * k - p.px;
    wrap.scrollTop = p.qy * k - p.py;
    pintaBotones();
    alCambiar?.(z);
  };
  wrap.addEventListener('touchend', e => { if (e.touches.length < 2) suelta(); });
  wrap.addEventListener('touchcancel', suelta);
  // Safari: que el pellizco sobre la montaña no amplíe la página entera.
  wrap.addEventListener('gesturestart', e => { if (activo()) e.preventDefault(); });

  /* ------------------------------------------------------- doble toque */
  // Doble toque: del primer levantar al segundo apoyar, menos de DOBLE_MS,
  // en el mismo sitio y sin arrastrar.
  let toque = null;          // { t, x, y, movido } del toque en curso
  let suelto = null;         // { t, x, y } del último toque limpio al levantar
  wrap.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { toque = suelto = null; return; }
    const [x, y] = relativo(e.touches[0]);
    toque = { t: e.timeStamp, x, y, movido: false };
  }, { passive: true });
  wrap.addEventListener('touchmove', () => { if (toque) toque.movido = true; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (!activo() || !toque || e.touches.length) return;
    const t = toque;
    toque = null;
    if (t.movido) { suelto = null; return; }
    if (suelto && t.t - suelto.t < DOBLE_MS && Math.hypot(suelto.x - t.x, suelto.y - t.y) < DOBLE_PX) {
      e.preventDefault();        // sin el zoom de la página por doble toque
      suelto = null;
      fija(z >= ZOOM_MAX - 0.01 ? ZOOM_MIN : z * PASO, t.x, t.y);
      return;
    }
    suelto = { t: e.timeStamp, x: t.x, y: t.y };
  }, { passive: false });

  return {
    get zoom() { return z; },
    /** Vuelve a la vista entera (al pasar a pantalla ancha). */
    reinicia() { if (z !== 1) fija(1); },
    fija,
  };
}
