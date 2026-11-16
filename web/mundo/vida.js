/* COTA · la vida de la estación sobre el mini mundo.
 *
 * Tres cosas, todas subordinadas al tiempo, que es el protagonista:
 *   1. Los vehículos de cada remonte (silla, cabina, percha), con los
 *      pictogramas del libro de marca (§05). Libro §15: «los remontes solo se
 *      animan cuando su estado está confirmado como abierto». Hoy no hay
 *      parte oficial, así que están quietos: identifican el tipo, no el estado.
 *   2. Esquiadores diminutos que representan la AFLUENCIA. Hoy no se mide:
 *      salen de la misma estimación de colas que usa el plan del día
 *      (afluencia.js) y se rotulan «estimada». Sólo en temporada y en horario.
 *   3. La infraestructura cede al tiempo: donde nieva, llueve o hay niebla o
 *      nube baja, las líneas de ese sector se apagan para que se vea el cielo.
 *
 * Todo lo que se mueve va en un SVG propio (#muVida): el del relieve tiene
 * capa fija y no se vuelve a rasterizar en cada fotograma. Con
 * prefers-reduced-motion nada se mueve.
 */

import { espera, enTemporada, ABRE, CIERRA, velocidadLinea } from './afluencia.js';
import { valoraSector } from './prevision.js';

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
const ESQUIADOR = 'm13 8-4 5 6 3 3 4M9 13l-4 4m7-7 5 2 3-1M2 21l20-4';
const ESCALA = 0.55;   // 24 px del icono → 13 unidades del panorama

/* Movimiento (2026-11-16). Todo lo que se mueve comparte un mismo reloj: la
 * montaña va ACELERA veces más deprisa que la realidad, y a esa escala cada
 * cosa lleva SU velocidad. Antes los remontes iban todos igual (y más rápido
 * que quien baja esquiando) y los esquiadores a 90 m/s reales.
 *   · Remontes: la velocidad de línea de su tipo, la misma del plan del día
 *     (ruta.js → velocidadLinea: desembragable y telecabina 5 m/s, silla fija
 *     2,3, telesquí 3).
 *   · Esquiadores: m/s según la dificultad de la pista, con su variación.
 * Convención de COTA: sirve para leer la estación, no es una simulación. */
const ACELERA = 6;
// m/s bajando, por dificultad: en una verde se va despacio y con virajes
// anchos; en una negra, viraje corto. `peso`: cuánta gente hay en cada tipo
// de pista (la mayoría, en azules y rojas; casi nadie en un itinerario).
const BAJADA = {
  novice:       { v: 5,  amp: 3.4, onda: 34, peso: 1 },
  easy:         { v: 8,  amp: 2.8, onda: 30, peso: 1.4 },
  intermediate: { v: 10, amp: 2.2, onda: 24, peso: 1 },
  advanced:     { v: 10, amp: 1.5, onda: 15, peso: 0.4 },
  expert:       { v: 9,  amp: 1.3, onda: 13, peso: 0.2 },
  freeride:     { v: 7,  amp: 2.0, onda: 20, peso: 0.05 },
};
const BAJADA_DEF = { v: 8, amp: 2.4, onda: 26, peso: 0.6 };
/* Cuánta gente hay a cada hora, sobre el máximo del día (convención): se
 * llega poco a poco, el pico es a media mañana, baja a la hora de comer y la
 * gente se va antes del cierre. */
const CURVA_DIA = [[9 * 60, 0.4], [10 * 60 + 30, 1], [12 * 60 + 45, 1], [13 * 60 + 45, 0.65],
                   [15 * 60, 0.85], [16 * 60, 0.6], [17 * 60, 0.3]];
const PISTAS_POR_ESQUIADOR = 3.2;   // a tope, un esquiador por cada tantas pistas del sector
const MAX_GENTE = 90;               // tope de figuras a la vez (coste de dibujo)
const curva = (tabla, x) => {
  if (x <= tabla[0][0]) return tabla[0][1];
  for (let k = 1; k < tabla.length; k++) {
    const [x0, y0] = tabla[k - 1], [x1, y1] = tabla[k];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return tabla.at(-1)[1];
};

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

let _madrid = null;   // crear un DateTimeFormat cuesta: uno para todo el módulo
const madrid = fecha => {
  _madrid ??= new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const [dia, hm] = _madrid.format(fecha).split(' ');
  const [h, m] = hm.split(':').map(Number);
  return { dia, minuto: h * 60 + m };
};

/* --------------------------------------------------------- las pistas */

/** Quita los puntos que harían subir: en el dibujo, la y sólo crece. */
function cuestaAbajo(l) {
  const out = [l[0]];
  for (const pt of l.slice(1)) if (pt[1] >= out.at(-1)[1]) out.push(pt);
  return out;
}
/** Chaikin: redondea las esquinas de OSM. Cada punto nuevo mezcla dos
 *  consecutivos, así que si la línea sólo baja, la suavizada también. */
function suaviza(l) {
  if (l.length < 3) return l;
  const out = [l[0]];
  for (let i = 0; i < l.length - 1; i++) {
    const [a, b] = [l[i], l[i + 1]];
    out.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25],
             [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]);
  }
  out.push(l.at(-1));
  return out;
}
/** Las bajadas de un sector, con su longitud acumulada y la dificultad de
 *  su pista (de ella salen la velocidad y la forma de los virajes). */
function bajadas(pano, sector) {
  return pano.pistas.filter(p => p.sector === sector)
    .flatMap(p => p.l.map(l => ({ l, dif: p.dificultad }))).filter(x => x.l.length > 1)
    .map(x => ({ ...x, l: x.l.at(-1)[1] >= x.l[0][1] ? x.l : [...x.l].reverse() }))
    .map(x => ({ ...x, l: suaviza(suaviza(cuestaAbajo(x.l))) }))
    .map(({ l, dif }) => {
      const c = [0];
      for (let i = 1; i < l.length; i++) c.push(c[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
      return { l, c, largo: c.at(-1), dif, estilo: BAJADA[dif] || BAJADA_DEF };
    })
    .filter(b => b.largo > 30);
}

/** Elige una bajada al azar, pesando por cuánta gente hay en cada tipo de
 *  pista y por su longitud (en una pista larga cabe más gente). */
function eligeBajada(lineas, azar) {
  let total = 0;
  for (const b of lineas) total += b.estilo.peso * b.largo;
  let x = azar() * total;
  for (const b of lineas) { x -= b.estilo.peso * b.largo; if (x <= 0) return b; }
  return lineas.at(-1);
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
    this.capaEsq = el('g', { class: 'vi-esquiadores' }, svg);
    this.bajadas = Object.fromEntries(pano.sectores.map(s => [s.id, bajadas(pano, s.id)]));
    this.gente = [];
    this.cargas = {};            // por sector, 0..1: lo lleno que está
    this.uPorMetro = (pano.proyeccion?.px_por_metro || 0.143) * ACELERA;   // unidades del dibujo por m/s
    this.clave = null;
    this.visible = true;
    this.raf = 0;
    // Fuera de pantalla no se anima: ahorra batería en el móvil.
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; })
      .observe(svg);
    this.vehiculos(new Set());
  }

  /** Vehículos de cada remonte: de 2 a 5 por sentido según la longitud,
   *  repartidos con holgura irregular. `abiertos`: nombres de remontes con
   *  parte «abierto» confirmado; sólo esos se mueven (libro, §15). Hoy,
   *  ninguno.
   *
   *  Un remonte abierto gira como un cable de verdad: suben los vehículos por
   *  un lado y bajan vacíos por el otro, a la velocidad de línea de su tipo
   *  (una silla fija tarda más del doble que una desembragable). Cuántos de
   *  los que suben van ocupados lo decide lo lleno que esté su sector
   *  (ocupacion). Parado, sólo se dibuja la ida: identifica el tipo. */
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
        v.dataset.rango = azar().toFixed(3);   // para decidir si va ocupado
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
    this.hayMovimiento = abiertos.size > 0;
    this.ocupacion();
  }

  /** Marca vacíos los vehículos que suben sin gente: con el sector a medio
   *  gas, la mitad; a tope, ninguno. Sólo con remontes en marcha: parados no
   *  dicen nada de la gente. */
  ocupacion() {
    for (const v of this.capaVeh.querySelectorAll('.vi-veh[data-rango]')) {
      const carga = this.cargas[v.dataset.sector];
      const vacio = this.hayMovimiento && carga != null && Number(v.dataset.rango) > 0.15 + 0.85 * carga;
      v.classList.toggle('vi-veh--vacio', !!vacio);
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

  /** Esquiadores para el instante mirado (el del «Momento»). Devuelve el
   *  texto que rotula la capa. `medida`: afluencia medida, si la hay.
   *  `estado`: el tiempo de ese instante (meteo.js → normaliza).
   *
   *  Cuánta gente hay en cada sector sale de tres cosas (todo estimado, y
   *  así se rotula, mientras no haya afluencia medida):
   *    · la cola media de sus remontes, con la MISMA estimación del plan del
   *      día (afluencia.js): 6 min de media = a tope;
   *    · la hora (CURVA_DIA): pico a media mañana, bajón al comer;
   *    · el tiempo que hace allí (prevision.js → valoraSector): con ventisca
   *      o niebla cerrada la gente se va a otro lado o al bar. */
  afluencia(fecha, medida = null, estado = null) {
    const { dia, minuto } = madrid(fecha);
    let nota;
    if (!enTemporada(dia)) nota = 'Fuera de temporada: sin esquiadores.';
    else if (minuto < ABRE || minuto >= CIERRA) nota = 'Fuera de horario: sin esquiadores.';
    else nota = medida ? 'Esquiadores según la afluencia medida.' : 'Esquiadores estimados, no medidos.';

    // Mientras la hora (redondeada a media hora) no cambie, la gente sigue
    // donde está: repintar por otra causa no la teletransporta.
    const media = Math.floor(minuto / 30) * 30;
    const hay = nota.startsWith('Esquiadores');
    const tiempo = s => (estado?.sectores[s.id] ? Math.round(valoraSector(estado.sectores[s.id]).puntos / 10) : 10);
    const clave = hay ? `${dia}|${media}|${this.pano.sectores.map(tiempo).join('')}` : 'nadie';
    if (clave === this.clave) return nota;
    this.clave = clave;
    cancelAnimationFrame(this.raf);
    this.capaEsq.replaceChildren();
    this.gente = [];
    this.cargas = {};
    if (!hay) { this.ocupacion(); return nota; }

    const azar = semilla(`${dia}|${media}`);
    const deLaHora = curva(CURVA_DIA, minuto);
    const cupos = [];
    for (const s of this.pano.sectores) {
      const lineas = this.bajadas[s.id];
      if (!lineas.length) continue;
      const rs = this.pano.remontes.filter(r => r.sector === s.id);
      const cola = rs.reduce((a, r) => a + espera(r, media, dia, medida).min, 0) / (rs.length || 1);
      const porCola = Math.min(1, Math.max(0.15, cola / 6));
      const porTiempo = 0.3 + 0.7 * tiempo(s) / 10;
      const carga = Math.min(1, porCola * deLaHora * porTiempo);
      this.cargas[s.id] = carga;
      cupos.push({ s, lineas, carga, cola, n: Math.max(1, Math.round(carga * s.pistas / PISTAS_POR_ESQUIADOR)) });
    }
    const total = cupos.reduce((a, c) => a + c.n, 0);
    const recorte = total > MAX_GENTE ? MAX_GENTE / total : 1;
    for (const { s, lineas, carga, cola, n } of cupos) {
      // Lo que se tarda en volver a aparecer arriba: la cola y la subida, a
      // la escala de la montaña y con tope (nadie mira un hueco un minuto).
      const esperaArriba = Math.min(9, 1.5 + cola * 60 / ACELERA / 12);
      let k = 0;
      const cuantos = Math.max(1, Math.round(n * recorte));
      while (k < cuantos) {
        // Uno de cada tres baja acompañado: dos o tres por la misma pista,
        // uno detrás de otro, con el ritmo del primero.
        const grupo = azar() < 0.34 ? 2 + (azar() < 0.3 ? 1 : 0) : 1;
        const ln = eligeBajada(lineas, azar);
        const lider = this.esquiador(s.id, lineas, ln, azar, carga, esperaArriba, null);
        lider.d = azar() * ln.largo * 0.85;
        k++;
        for (let j = 1; j < grupo && k < cuantos; j++, k++) {
          const p = this.esquiador(s.id, lineas, ln, azar, carga, esperaArriba, lider);
          p.d = Math.max(0, lider.d - j * (5 + azar() * 4));
        }
      }
    }
    this.reloj = 0;
    for (const p of this.gente) this.mueve(p, 0);
    this.ocupacion();
    if (!this.reducido) this.anima();
    return nota;
  }

  /** Un esquiador con su manera de bajar. La velocidad y los virajes salen
   *  de la pista en la que está (ponEstilo) y de él: unos van más sueltos que
   *  otros. Con el sector lleno se baja algo más despacio. */
  esquiador(sector, lineas, ln, azar, carga, esperaArriba, lider) {
    const g = el('g', { class: 'vi-esq', 'data-sector': sector }, this.capaEsq);
    const f = el('g', {}, g);
    const ic = el('g', { transform: `scale(${ESCALA * 0.8}) translate(-12 -13)` }, f);
    el('circle', { cx: 15, cy: 4, r: 2 }, ic);
    el('path', { d: ESQUIADOR }, ic);
    const p = { g, f, lineas, azar, mira: 1, lider, esperaArriba, pausa: 0, fuera: 0,
      suelto: lider ? lider.suelto * (0.94 + azar() * 0.1) : 0.72 + azar() * 0.56,
      lento: 1 - 0.18 * carga,
      fase: azar() * 6.28,
      ritmo: { a: 0.35 + azar() * 0.5, b: 0.13 + azar() * 0.3, fa: azar() * 6.28, fb: azar() * 6.28 } };
    this.ponEstilo(p, ln);
    this.gente.push(p);
    return p;
  }

  ponEstilo(p, ln) {
    const e = ln.estilo;
    p.ln = ln;
    p.vel = e.v * this.uPorMetro * p.suelto * p.lento;
    // Quien va más suelto hace el viraje más corto.
    p.giro = { amp: e.amp * (1.25 - 0.35 * p.suelto), onda: e.onda * (0.8 + 0.3 * p.suelto) };
    // Alguna parada a media pista (esperar a alguien, mirar el plano): más en
    // las fáciles. Se decide al empezar la bajada.
    p.paraEn = p.lider ? null : (p.azar() < (e.v <= 8 ? 0.3 : 0.14) ? ln.largo * (0.3 + p.azar() * 0.4) : null);
  }

  mueve(p, dt) {
    // Entre bajada y bajada no se le ve: está en la cola o subiendo.
    if (p.fuera > 0) {
      p.fuera -= dt;
      if (p.fuera > 0) { p.g.setAttribute('opacity', '0'); return; }
      p.fuera = 0;
      this.ponEstilo(p, p.lider ? p.lider.ln : eligeBajada(p.lineas, p.azar));
      p.d = 0;
    }
    // Parado a media pista: quieto unos segundos y sigue.
    if (p.pausa > 0) { p.pausa -= dt; dt = 0; }
    // Velocidad que sube y baja suave (dos senos de ritmos distintos), sin
    // llegar nunca a cero: el esquiador nunca retrocede. El que va en grupo
    // se acerca o se descuelga un poco, pero no adelanta al primero.
    const r = p.ritmo;
    let factor = 0.8 + 0.3 * Math.sin(this.reloj * r.a + r.fa) + 0.15 * Math.sin(this.reloj * r.b + r.fb);
    if (p.lider && p.lider.ln === p.ln && p.lider.fuera <= 0) {
      const hueco = p.lider.d - p.d;
      factor = hueco < 4 ? 0.4 : hueco > 12 ? 1.25 : factor;
      if (p.lider.pausa > 0 && hueco < 6) dt = 0;
    }
    const antes = p.d;
    p.d += p.vel * Math.max(0.35, factor) * dt;
    if (p.paraEn != null && antes < p.paraEn && p.d >= p.paraEn) { p.pausa = 2 + p.azar() * 3; p.paraEn = null; }
    if (p.d >= p.ln.largo) {
      // Fin de la bajada: a la cola y arriba otra vez.
      p.fuera = p.esperaArriba * (0.7 + p.azar() * 0.6);
      p.g.setAttribute('opacity', '0');
      return;
    }
    const { l, c, largo } = p.ln;
    let i = 1;
    while (i < c.length - 1 && c[i] < p.d) i++;
    const u = (p.d - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
    const ondas = p.d / p.giro.onda * 6.28 + p.fase;
    // Virajes: vaivén sólo horizontal, así la bajada nunca se invierte.
    const x = l[i - 1][0] + (l[i][0] - l[i - 1][0]) * u + p.giro.amp * Math.sin(ondas);
    const y = l[i - 1][1] + (l[i][1] - l[i - 1][1]) * u;
    // Mira hacia donde va el viraje, girando poco a poco.
    p.mira += ((Math.cos(ondas) >= 0 ? 1 : -1) - p.mira) * Math.min(1, dt * 6);
    // Aparece y desaparece fundido al empezar y acabar cada bajada.
    const op = Math.max(0, Math.min(1, p.d / 12, (largo - p.d) / 12));
    p.g.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    p.g.setAttribute('opacity', (op * (p.g.dataset.cede === 'si' ? 0.35 : 1)).toFixed(2));
    p.f.setAttribute('transform', `scale(${p.mira.toFixed(2)} 1)`);
  }

  anima() {
    let ult = performance.now();
    const bucle = ahora => {
      this.raf = requestAnimationFrame(bucle);
      const dt = Math.min(0.1, (ahora - ult) / 1000);
      ult = ahora;
      if (!this.visible || document.hidden) return;
      this.reloj += dt;
      for (const p of this.gente) this.mueve(p, dt);
    };
    this.raf = requestAnimationFrame(bucle);
  }
}

/** ¿Manda el tiempo en este sector? Precipitación, niebla, nube baja o
 *  alguna cota dentro de la nube: lo mismo que dibuja la atmósfera. */
export function mandaElTiempo(sec) {
  const cotas = [sec.cotas.baja, sec.cotas.media, sec.cotas.alta];
  return !!sec.niebla || !!sec.capaBaja ||
         cotas.some(c => c.intensidadPrecip > 0.08 || c.enNube);
}

/** Apaga la infraestructura (pistas, remontes, rótulos, vehículos y
 *  esquiadores) de los sectores donde manda el tiempo. */
export function cedeAlTiempo(escena, estado) {
  for (const [id, sec] of Object.entries(estado.sectores)) {
    const v = mandaElTiempo(sec) ? 'si' : 'no';
    for (const e of escena.querySelectorAll(`.pa-pistas [data-sector="${id}"], .pa-remontes [data-sector="${id}"],
        .pa-rotulo[data-sector="${id}"], #muVida [data-sector="${id}"]`)) e.dataset.cede = v;
  }
}
