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

import { espera, enTemporada, TEMPORADA } from './afluencia.js';
import { ABRE, CIERRA } from './ruta.js';

const NS = 'http://www.w3.org/2000/svg';

/* Pictogramas del libro de marca (§05), sin la línea del cable, que ya es la
 * del remonte. `o` es la pinza: el punto que cuelga del cable. */
const VEHICULO = {
  silla:    { d: 'M12 3v8M6 12h12v4H6zM6 16v3m12-3v3', o: [12, 3] },
  cabina:   { d: 'M12 5v4M6 10h12l2 9H4l2-9ZM8 10v5m8-5v5', o: [12, 5], relleno: 'M6 10h12l2 9H4l2-9Z' },
  arrastre: { d: 'M12 3v12m-6 0h12', o: [12, 3] },
};
const TIPO = { chair_lift: 'silla', mixed_lift: 'silla', gondola: 'cabina', cable_car: 'cabina',
               drag_lift: 'arrastre', 't-bar': 'arrastre', 'j-bar': 'arrastre', platter: 'arrastre' };
const ESQUIADOR = 'm13 8-4 5 6 3 3 4M9 13l-4 4m7-7 5 2 3-1M2 21l20-4';
const ESCALA = 0.55;   // 24 px del icono → 13 unidades del panorama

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

const fmtHora = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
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
/** Las bajadas de un sector, con su longitud acumulada. */
function bajadas(pano, sector) {
  return pano.pistas.filter(p => p.sector === sector)
    .flatMap(p => p.l).filter(l => l.length > 1)
    .map(l => (l.at(-1)[1] >= l[0][1] ? l : [...l].reverse()))
    .map(l => suaviza(suaviza(cuestaAbajo(l))))
    .map(l => {
      const c = [0];
      for (let i = 1; i < l.length; i++) c.push(c[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
      return { l, c, largo: c.at(-1) };
    })
    .filter(b => b.largo > 30);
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
    this.clave = null;
    this.visible = true;
    this.raf = 0;
    // Fuera de pantalla no se anima: ahorra batería en el móvil.
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; })
      .observe(svg);
    this.vehiculos(new Set());
  }

  /** Vehículos de cada remonte: de 2 a 5 según la longitud, repartidos con
   *  holgura irregular y con su propio ritmo, para que no parezca que salen
   *  todos a la vez. `abiertos`: nombres de remontes con parte «abierto»
   *  confirmado; sólo esos se mueven. Hoy, ninguno. */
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
      const dur = Math.min(80, Math.max(28, largo / 6)) * (0.9 + azar() * 0.2);
      const mueve = abiertos.has(r.nombre) && !this.reducido;
      for (const fase of fases) {
        const v = this.vehiculo(tipo, r.sector);
        if (mueve) {
          el('animateMotion', { dur: `${dur.toFixed(1)}s`, repeatCount: 'indefinite',
            begin: `${(-fase * dur).toFixed(1)}s`, path: `M${x0} ${y0}L${x1} ${y1}` }, v);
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

  /** Esquiadores para el instante mirado (el del «Momento»). Devuelve el
   *  texto que rotula la capa. `medida`: afluencia medida, si la hay. */
  afluencia(fecha, medida = null) {
    const { dia, minuto } = madrid(fecha);
    let nota;
    if (!enTemporada(dia)) nota = `Fuera de temporada (supuesta: ${TEMPORADA.texto}): sin esquiadores.`;
    else if (minuto < ABRE || minuto >= CIERRA) nota = `Fuera del horario supuesto (${fmtHora(ABRE)}–${fmtHora(CIERRA)}): sin esquiadores.`;
    else nota = `Esquiadores: afluencia ${medida ? 'medida' : 'ESTIMADA (todavía no se mide)'} ` +
                `a las ${fmtHora(minuto)}; no indican pistas abiertas.`;

    // Mientras la hora (redondeada a media hora) no cambie, la gente sigue
    // donde está: repintar por otra causa no la teletransporta.
    const media = Math.floor(minuto / 30) * 30;
    const clave = nota.startsWith('Esquiadores') ? `${dia}|${media}` : 'nadie';
    if (clave === this.clave) return nota;
    this.clave = clave;
    cancelAnimationFrame(this.raf);
    this.capaEsq.replaceChildren();
    this.gente = [];
    if (clave === 'nadie') return nota;

    const azar = semilla(clave);
    for (const s of this.pano.sectores) {
      const lineas = this.bajadas[s.id];
      if (!lineas.length) continue;
      // Carga del sector: la media de minutos de cola de sus remontes, con
      // la MISMA estimación que el plan del día. 6 min de media = a tope.
      const rs = this.pano.remontes.filter(r => r.sector === s.id);
      const cola = rs.reduce((a, r) => a + espera(r, media, dia, medida).min, 0) / (rs.length || 1);
      const carga = Math.min(1, Math.max(0.15, cola / 6));
      const n = Math.max(1, Math.round(carga * s.pistas / 5));
      for (let k = 0; k < n; k++) {
        const g = el('g', { class: 'vi-esq', 'data-sector': s.id }, this.capaEsq);
        const f = el('g', {}, g);
        const ic = el('g', { transform: `scale(${ESCALA * 0.8}) translate(-12 -13)` }, f);
        el('circle', { cx: 15, cy: 4, r: 2 }, ic);
        el('path', { d: ESQUIADOR }, ic);
        // Cada uno con su estilo: velocidad, anchura y ritmo de los virajes,
        // y su forma de acelerar y frenar. Todo cambia de forma continua.
        const p = { g, f, lineas, azar, mira: 1, vel: 10 + azar() * 10,
          giro: { amp: 1.6 + azar() * 2.4, onda: 16 + azar() * 22, fase: azar() * 6.28 },
          ritmo: { a: 0.35 + azar() * 0.5, b: 0.13 + azar() * 0.3, fa: azar() * 6.28, fb: azar() * 6.28 } };
        p.ln = lineas[Math.floor(azar() * lineas.length)];
        p.d = azar() * p.ln.largo * 0.8;
        this.gente.push(p);
      }
    }
    this.reloj = 0;
    for (const p of this.gente) this.mueve(p, 0);
    if (!this.reducido) this.anima();
    return nota;
  }

  mueve(p, dt) {
    // Velocidad que sube y baja suave (dos senos de ritmos distintos), sin
    // llegar nunca a cero: el esquiador nunca retrocede.
    const r = p.ritmo;
    const factor = 0.8 + 0.3 * Math.sin(this.reloj * r.a + r.fa) + 0.15 * Math.sin(this.reloj * r.b + r.fb);
    p.d += p.vel * Math.max(0.35, factor) * dt;
    if (p.d >= p.ln.largo) { p.ln = p.lineas[Math.floor(p.azar() * p.lineas.length)]; p.d = 0; }
    const { l, c, largo } = p.ln;
    let i = 1;
    while (i < c.length - 1 && c[i] < p.d) i++;
    const u = (p.d - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
    const ondas = p.d / p.giro.onda * 6.28 + p.giro.fase;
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
