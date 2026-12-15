/* COTA · Planifica tu travesía · el mapa (MapLibre).
 *
 * Un mapa continuo, sin bordes, con dos fondos pedidos en directo al IGN:
 * su mapa base (sombreado, lagos y topónimos), algo apagado para que mande la
 * ruta, o la ortofoto del PNOA, que es como más fácil se ubica uno.
 * Encima, dentro del relieve de COTA, las pendientes de Travesía; todos los
 * tramos reseñados, apenas marcados; los siguientes posibles, en discontinuo;
 * y la ruta, coloreada por la pendiente del terreno que pisa.
 *
 * Al añadir un tramo, se dibuja de su principio a su final y la cámara se
 * mueve suave hasta encuadrar la ruta (sin movimiento si el sistema lo pide).
 * La vista 3D usa el relieve propio (datos/terreno, construccion/travesia_teselas.py).
 *
 * Los rótulos son HTML, uno por sitio: una parada repetida (ida y vuelta al
 * refugio) lleva sus números juntos, y un destino que ya es parada no repite
 * el nombre.
 */

import { LOCALE_GESTOS } from './mapa_movil.js';
import { BANDAS, banda } from './travesia_ruta.js';

const VERSION_MAPLIBRE = '4.7.1';
const CDN = `https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${VERSION_MAPLIBRE}`;
const base = new URL('../', import.meta.url).href;   // carpeta web/

// Colores: la ruta en azul señal (libro); las bandas de pendiente, las de los
// mapas de aludes (las de la capa de pendientes de Travesía, no del libro).
export const COLOR_BANDA = ['#1B6EF3', '#F59E0B', '#EF4444', '#7C3AED'];
const MARINO = '#10243A';

const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const metros = (a, b) => Math.hypot((b[1] - a[1]) * 111320, (b[0] - a[0]) * 111320 * Math.cos(a[1] * Math.PI / 180));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const linea = coords => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
const coleccion = features => ({ type: 'FeatureCollection', features });

let cargando = null;
function cargaMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  cargando ??= new Promise((ok, mal) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `${CDN}/maplibre-gl.css`;
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = `${CDN}/maplibre-gl.js`;
    js.onload = () => ok(window.maplibregl);
    js.onerror = () => mal(new Error('No se ha podido cargar MapLibre'));
    document.head.appendChild(js);
  });
  return cargando;
}

export class MapaRuta {
  /** cont: el elemento del mapa; mapa: grafo.mapa (caja e imagen de pendientes). */
  constructor(cont, mapa, { alElegirSalida, alAnadirPaso, alCrear, fondo = 'mapa' }) {
    this.alCrear = alCrear;
    this.cont = cont;
    this.fondo = fondo;
    this.caja = mapa.caja;
    this.pendientes = mapa.pendientes;
    this.dir = mapa.dir ?? 'datos/';     // carpeta de la zona de travesía (travesia_zona.js)
    this.alElegirSalida = alElegirSalida;
    this.alAnadirPaso = alAnadirPaso;
    this.marcas = [];
    this.lineaActual = [];
    this.listo = this.monta();
  }

  async monta() {
    const ml = this.ml = await cargaMapLibre();
    const c = this.caja;
    const esquinas = [[c.lon_min, c.lat_max], [c.lon_max, c.lat_max], [c.lon_max, c.lat_min], [c.lon_min, c.lat_min]];
    this.mapa = new ml.Map({
      container: this.cont,
      attributionControl: { compact: true },
      // Arán, como siempre; otra zona, su centro (luego se encuadra la ruta).
      center: c.lon_min <= 0.93 && 0.93 <= c.lon_max ? [0.93, 42.67] : [(c.lon_min + c.lon_max) / 2, (c.lat_min + c.lat_max) / 2],
      zoom: 10.6, minZoom: 8, maxZoom: 16.5, maxPitch: 70,
      dragRotate: false, pitchWithRotate: false, cooperativeGestures: false, locale: LOCALE_GESTOS,
      style: {
        version: 8,
        sources: {
          ign: { type: 'raster', tileSize: 256, maxzoom: 17,
                 attribution: 'Mapa base © <a href="https://www.ign.es" target="_blank" rel="noopener">IGN</a> (CC BY 4.0)',
                 tiles: ['https://www.ign.es/wmts/ign-base?service=WMTS&request=GetTile&version=1.0.0' +
                         '&layer=IGNBaseTodo&style=default&tilematrixset=GoogleMapsCompatible' +
                         '&tilematrix={z}&tilerow={y}&tilecol={x}&format=image/jpeg'] },
          orto: { type: 'raster', tileSize: 256, maxzoom: 19,
                  attribution: 'Ortofoto PNOA © <a href="https://www.ign.es" target="_blank" rel="noopener">IGN</a> (CC BY 4.0)',
                  tiles: ['https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0' +
                          '&layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible' +
                          '&tilematrix={z}&tilerow={y}&tilecol={x}&format=image/jpeg'] },
          pendientes: { type: 'image', url: `${base}${this.dir}${this.pendientes}`, coordinates: esquinas },
          dem: { type: 'raster-dem', tiles: [`${base}${this.dir}terreno/{z}/{x}/{y}.png`], tileSize: 256,
                 encoding: 'terrarium', minzoom: 8, maxzoom: 13, bounds: [c.lon_min, c.lat_min, c.lon_max, c.lat_max] },
          todos: { type: 'geojson', data: coleccion([]) },
          sig: { type: 'geojson', data: coleccion([]) },
          empinado: { type: 'geojson', data: coleccion([]) },
          ruta: { type: 'geojson', data: coleccion([]), lineMetrics: true },
          nuevo: { type: 'geojson', data: coleccion([]) },
        },
        layers: [
          { id: 'fondo', type: 'background', paint: { 'background-color': '#EDF4F8' } },
          { id: 'ign', type: 'raster', source: 'ign',
            layout: { visibility: this.fondo === 'satelite' ? 'none' : 'visible' },
            paint: { 'raster-saturation': -0.55, 'raster-contrast': -0.08, 'raster-brightness-min': 0.04 } },
          { id: 'orto', type: 'raster', source: 'orto',
            layout: { visibility: this.fondo === 'satelite' ? 'visible' : 'none' },
            paint: { 'raster-saturation': -0.12, 'raster-fade-duration': 200 } },
          { id: 'pendientes', type: 'raster', source: 'pendientes', paint: { 'raster-opacity': 0.22, 'raster-fade-duration': 0 } },
          { id: 'todos', type: 'line', source: 'todos', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': MARINO, 'line-opacity': 0.28, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.8] } },
          { id: 'sig', type: 'line', source: 'sig', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': MARINO, 'line-width': 2.2, 'line-dasharray': [2, 1.6], 'line-opacity': 0.85 } },
          { id: 'empinado', type: 'line', source: 'empinado', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#EF4444', 'line-width': 13, 'line-opacity': 0.22, 'line-blur': 2 } },
          { id: 'ruta-borde', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 8 } },
          { id: 'ruta', type: 'line', source: 'ruta', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-width': 4.6, 'line-gradient': fijo(COLOR_BANDA[0]) } },
          { id: 'nuevo-borde', type: 'line', source: 'nuevo', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#FFFFFF', 'line-width': 8 } },
          { id: 'nuevo', type: 'line', source: 'nuevo', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': COLOR_BANDA[0], 'line-width': 4.6 } },
        ],
        // El relieve va siempre (como en Travesía): en planta no se nota y así
        // las marcas y la ruta están a su altura cuando la cámara se inclina.
        terrain: { source: 'dem', exaggeration: 1.15 },
      },
    });
    this.alCrear?.(this.mapa);        // antes de cargar: gestos del teléfono (mapa_movil.js)
    await new Promise(ok => this.mapa.once('load', ok));
    this.cargado = true;              // estilo listo (loaded() es falso mientras bajan teselas)
    this.ponFondo(this.fondo);
    this.mapa.on('moveend', () => this.despeja());
    // El punto que recorre la ruta cuando se pasa por el perfil.
    const el = document.createElement('div');
    el.className = 'plm-punto';
    this.punto = new ml.Marker({ element: el }).setLngLat([0, 0]);
    return this;
  }

  /* -------------------------------------------------------------- capas */

  todos(lineas) {
    this.mapa.getSource('todos').setData(coleccion(lineas.map(l => linea(l.map(([la, lo]) => [lo, la])))));
  }

  ponPendientes(si) { this.mapa.setLayoutProperty('pendientes', 'visibility', si ? 'visible' : 'none'); }

  /** Fondo: «mapa» (IGN base) o «satelite» (ortofoto PNOA). Sobre la foto,
   *  los tramos de alrededor y los siguientes van en blanco para leerse, y
   *  las pendientes más tenues. */
  ponFondo(fondo) {
    this.fondo = fondo;
    const sat = fondo === 'satelite';
    this.mapa.setLayoutProperty('ign', 'visibility', sat ? 'none' : 'visible');
    this.mapa.setLayoutProperty('orto', 'visibility', sat ? 'visible' : 'none');
    this.mapa.setPaintProperty('todos', 'line-color', sat ? '#FFFFFF' : MARINO);
    this.mapa.setPaintProperty('todos', 'line-opacity', sat ? 0.4 : 0.28);
    this.mapa.setPaintProperty('sig', 'line-color', sat ? '#FFFFFF' : MARINO);
    this.mapa.setPaintProperty('sig', 'line-opacity', sat ? 0.95 : 0.85);
    this.cont.classList.toggle('pl-mapa-ml--sat', sat);
    this.opacidadPendientes();
  }

  opacidadPendientes() {
    const base = this.fondo === 'satelite' ? 0.16 : 0.22;
    this.mapa.setPaintProperty('pendientes', 'raster-opacity', this.inclinacion ? base * 0.65 : base);
  }

  /** 3D sobre el relieve propio: la cámara se inclina y vuelve a encuadrar
   *  `puntos`; las pendientes, más tenues (en relieve se leen solas). */
  pon3D(si, puntos = [], rumbo = 0) {
    this.inclinacion = si ? 58 : 0;
    this.rumbo = rumbo;
    this.opacidadPendientes();
    this.mapa.dragRotate[si ? 'enable' : 'disable']();
    if (puntos.length) this.encuadra(puntos);
    else this.mapa.easeTo({ pitch: this.inclinacion, bearing: 0, duration: quieto() ? 0 : 900 });
  }

  zoom(k) { this.mapa.easeTo({ zoom: this.mapa.getZoom() + k, duration: quieto() ? 0 : 300 }); }

  /* ------------------------------------------------------------ marcas */

  quitaMarcas() { for (const m of this.marcas) m.remove(); this.marcas = []; }

  marca(lat, lon, html, clase, { pulsa, etiqueta, ancla = 'center', prio = 0, nudo = '' } = {}) {
    const el = document.createElement(pulsa ? 'button' : 'div');
    el.className = `plm ${clase}`;
    el.dataset.prio = prio;
    el.dataset.nudo = nudo;
    el.innerHTML = html;
    if (pulsa) {
      el.type = 'button';
      el.addEventListener('click', e => { e.stopPropagation(); pulsa(); });
    }
    const m = new this.ml.Marker({ element: el, anchor: ancla }).setLngLat([lon, lat]).addTo(this.mapa);
    // Después de añadirla: MapLibre pone «Map marker» encima.
    if (pulsa) el.setAttribute('aria-label', etiqueta); else el.removeAttribute('aria-label');
    this.marcas.push(m);
    return el;
  }

  /** Rótulos sin pisarse: de más a menos importante (paradas, puntos clave,
   *  salidas por número de tramos, siguientes), el que choca con uno ya
   *  puesto se esconde y sale al pasar por encima o con el foco. */
  despeja() {
    // Los círculos de todas las marcas se ven siempre: también estorban.
    const circulos = this.marcas.map(m => m.getElement()).map(el => {
      // Un anillo de «volver a esta parada» rodea la parada: no tapa su nombre.
      if (el.classList.contains('plm-sig--anillo')) return null;
      const c = el.querySelector('.plm-p, .plm-num, .plm-tri') || (el.classList.contains('plm-sig') ? el : null);
      return c && { el, r: c.getBoundingClientRect() };
    }).filter(Boolean);
    const puestos = [];
    const els = this.marcas.map(m => m.getElement())
      .map((el, k) => ({ el, k, t: el.querySelector('.plm-txt:not(.plm-txt--hover)') })).filter(x => x.t)
      .sort((a, b) => (b.el.dataset.prio - a.el.dataset.prio) || (a.k - b.k));
    for (const { t } of els) t.classList.remove('plm-txt--tapado');
    const choca = (r, q) => r.left < q.right + 3 && r.right > q.left - 3 && r.top < q.bottom + 1 && r.bottom > q.top - 1;
    for (const { el, t } of els) {
      const r = t.getBoundingClientRect();
      if (puestos.some(q => choca(r, q)) || circulos.some(c => c.el !== el && choca(r, c.r))) t.classList.add('plm-txt--tapado');
      else puestos.push(r);
    }
  }

  /** Sin ruta: las salidas, pulsables. Las que tienen más tramos, con nombre. */
  pintaSalidas(salidas) {
    this.quitaMarcas();
    for (const id of ['sig', 'ruta', 'nuevo', 'empinado']) this.mapa.getSource(id).setData(coleccion([]));
    this.lineaActual = [];
    cancelAnimationFrame(this.animando);
    salidas.forEach((s, k) => this.marca(s.lat, s.lon,
      `<span class="plm-p">P</span><span class="plm-txt${k < 10 ? '' : ' plm-txt--hover'}">${esc(s.nombre)}</span>`,
      'plm-salida', { pulsa: () => this.alElegirSalida(s.id), etiqueta: `Salir de ${s.nombre}`, prio: 1, nudo: s.id }));
    requestAnimationFrame(() => this.despeja());
  }

  /**
   * La ruta y lo que sale de su última parada.
   *  rec: recorrido() de travesia_ruta.js; paradas: [{ nudo, numeros }], una por sitio;
   *  siguientes: [{ clave, nudo, linea, yaEsParada }]; anima: dibujar el último tramo.
   */
  pintaRuta(rec, paradas, siguientes, { anima = false } = {}) {
    this.quitaMarcas();
    const coords = rec ? rec.linea.map(p => [p.lon, p.lat]) : [];

    // Siguientes posibles: discontinuos; el destino, pulsable. Si ya es una
    // parada, sólo un anillo (el nombre ya está puesto).
    this.mapa.getSource('sig').setData(coleccion(siguientes.map(s => linea(s.linea.map(([la, lo]) => [lo, la])))));
    // Varias reseñas al mismo destino: una sola marca (la lista tiene las variantes).
    const vistos = new Set();
    for (const s of siguientes) {
      if (vistos.has(s.nudo.id)) continue;
      vistos.add(s.nudo.id);
      this.marca(s.nudo.lat, s.nudo.lon, s.yaEsParada ? '' : `<span class="plm-txt">${esc(s.nudo.nombre || 'Final del trazado')}</span>`,
        s.yaEsParada ? 'plm-sig plm-sig--anillo' : 'plm-sig',
        { pulsa: () => this.alAnadirPaso(s.clave), etiqueta: `${s.yaEsParada ? 'Volver a' : 'Añadir'} ${s.nudo.nombre || 'el final del trazado'}`, nudo: s.nudo.id });
    }

    // Lo más empinado, como un halo bajo la ruta.
    const emp = rec?.empinado && rec.empinado.pend >= BANDAS[0]
      ? rec.linea.filter(p => p.m >= rec.empinado.desde && p.m <= rec.empinado.hasta).map(p => [p.lon, p.lat]) : [];
    this.mapa.getSource('empinado').setData(coleccion(emp.length > 1 ? [linea(emp)] : []));

    // La ruta, por bandas de pendiente.
    // Si la ruta crece por el final, lo que ya estaba se queda (con sus
    // colores) y el tramo nuevo se dibuja de principio a fin.
    const antes = this.lineaActual, gradAntes = this.grad;
    const grad = rec ? gradiente(rec) : fijo(COLOR_BANDA[0]);
    this.lineaActual = coords;
    this.grad = grad;
    const crece = antes.length > 1 && coords.length > antes.length && coords[antes.length - 1]?.[0] === antes.at(-1)[0]
      && coords[antes.length - 1]?.[1] === antes.at(-1)[1];
    cancelAnimationFrame(this.animando);
    if (anima && !quieto() && crece) {
      this.mapa.getSource('ruta').setData(coleccion([linea(antes)]));
      this.mapa.setPaintProperty('ruta', 'line-gradient', gradAntes);
      this.dibuja(coords.slice(antes.length - 1), () => {
        this.mapa.getSource('ruta').setData(coleccion([linea(coords)]));
        this.mapa.setPaintProperty('ruta', 'line-gradient', grad);
      });
    } else {
      this.mapa.getSource('nuevo').setData(coleccion([]));
      this.mapa.getSource('ruta').setData(coleccion(coords.length > 1 ? [linea(coords)] : []));
      this.mapa.setPaintProperty('ruta', 'line-gradient', grad);
    }

    // Puntos clave: el más alto y lo más empinado.
    if (rec && rec.puntos.length > 2) {
      // El punto más alto, salvo que sea una parada (ya tiene su marca).
      if (!rec.paradas.some(p => Math.abs(p.m - rec.alto.m) < 250)) {
        const alto = puntoDe(rec, rec.alto.m);
        this.marca(alto.lat, alto.lon, `<span class="plm-tri" aria-hidden="true"></span><span class="plm-txt">${miles(rec.zMax)} m</span>`, 'plm-clave plm-clave--alto', { prio: 2 });
      }
      if (emp.length > 1 && rec.empinado.pend >= BANDAS[0]) {
        const e = puntoDe(rec, (rec.empinado.desde + rec.empinado.hasta) / 2);
        this.marca(e.lat, e.lon, `<span class="plm-txt">${rec.empinado.pend}° de media</span>`, 'plm-clave plm-clave--empinado', { prio: 2 });
      }
    }

    // Las paradas, una por sitio, con sus números.
    for (const p of paradas) {
      const otros = p.numeros.length > 1 ? ` <small>(${p.numeros.slice(0, -1).join(', ')} y ${p.numeros.at(-1)})</small>` : '';
      this.marca(p.nudo.lat, p.nudo.lon,
        `<span class="plm-num">${p.numeros[0]}</span><span class="plm-txt">${esc(p.nudo.nombre || 'Final del trazado')}${otros}</span>`,
        `plm-parada plm-parada--${p.nudo.tipo}`, { prio: 3 });
    }
    requestAnimationFrame(() => this.despeja());
  }

  /** Dibuja un trozo de ruta de su principio a su final en ~0,7 s. */
  dibuja(coords, fin) {
    cancelAnimationFrame(this.animando);
    const acum = [0];
    for (let i = 1; i < coords.length; i++) acum.push(acum[i - 1] + metros(coords[i - 1], coords[i]));
    const total = acum.at(-1) || 1;
    const dur = Math.min(1100, 450 + total / 12);
    const t0 = performance.now();
    const paso = ahora => {
      const t = Math.min(1, (ahora - t0) / dur);
      const d = total * (1 - (1 - t) ** 3);                        // sale rápido y frena
      let i = acum.findIndex(a => a >= d);
      if (i < 0) i = coords.length - 1;
      const parte = coords.slice(0, i);
      if (i > 0) {
        const f = (d - acum[i - 1]) / ((acum[i] - acum[i - 1]) || 1);
        parte.push([coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * f, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * f]);
      }
      this.mapa.getSource('nuevo').setData(coleccion(parte.length > 1 ? [linea(parte)] : []));
      if (t < 1) this.animando = requestAnimationFrame(paso);
      else { this.mapa.getSource('nuevo').setData(coleccion([])); fin(); }
    };
    this.animando = requestAnimationFrame(paso);
  }

  /** Encuadra unos puntos [[lat, lon]] con una transición suave. */
  encuadra(puntos, { anima = true } = {}) {
    if (!puntos.length) return;
    const lons = puntos.map(p => p[1]), lats = puntos.map(p => p[0]);
    const b = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
    const r = this.cont.getBoundingClientRect();
    const pad = Math.max(24, Math.min(70, Math.min(r.width, r.height) * 0.12));
    // El encuadre se calcula en planta y la cámara se centra en él; inclinada,
    // algo más cerca (la perspectiva encoge el fondo) y mirando en el sentido
    // de la marcha.
    const cam = this.mapa.cameraForBounds(b, { padding: { top: pad, bottom: pad, left: pad, right: pad + 60 }, maxZoom: 14.2 });
    if (!cam) return;
    const inclinada = this.inclinacion ?? 0;
    this.mapa.easeTo({ center: cam.center, zoom: cam.zoom + (inclinada ? 0.3 : 0), pitch: inclinada,
                       bearing: inclinada ? (this.rumbo ?? 0) : 0, duration: anima && !quieto() ? 900 : 0,
                       easing: t => 1 - (1 - t) ** 3 });
  }

  irA(lat, lon) {
    this.mapa.easeTo({ center: [lon, lat], zoom: Math.max(this.mapa.getZoom(), 13.5), duration: quieto() ? 0 : 700 });
  }

  /** Resalta la marca de un sitio (al pasar por su tarjeta en la lista). */
  resalta(nudo) {
    for (const m of this.marcas) m.getElement().classList.toggle('plm--resaltado', !!nudo && m.getElement().dataset.nudo === nudo);
  }

  marcaPunto(lat, lon) { this.punto.setLngLat([lon, lat]).addTo(this.mapa); }
  quitaPunto() { this.punto.remove(); }
  redimensiona() { this.mapa?.resize(); }
}

const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Posición a `m` metros de la salida sobre la geometría de la ruta. */
function puntoDe(rec, m) {
  const l = rec.linea;
  let i = l.findIndex(p => p.m >= m);
  if (i <= 0) return l[Math.max(0, i)];
  const a = l[i - 1], b = l[i], f = (m - a.m) / ((b.m - a.m) || 1);
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

/** line-gradient por bandas de pendiente. line-progress va por la longitud
 *  de la geometría, así que cada cambio de banda (en metros del perfil) se
 *  pasa a fracción de la longitud geométrica. */
function gradiente(rec) {
  const l = rec.linea;
  const geo = [0];
  for (let i = 1; i < l.length; i++) geo.push(geo[i - 1] + metros([l[i - 1].lon, l[i - 1].lat], [l[i].lon, l[i].lat]));
  const total = geo.at(-1) || 1;
  const fraccion = m => {
    const i = l.findIndex(p => p.m >= m);
    if (i <= 0) return 0;
    const f = (m - l[i - 1].m) / ((l[i].m - l[i - 1].m) || 1);
    return (geo[i - 1] + (geo[i] - geo[i - 1]) * f) / total;
  };
  const expr = ['step', ['line-progress'], COLOR_BANDA[banda(rec.puntos[0].pend)]];
  let ultima = banda(rec.puntos[0].pend), fUlt = 0;
  for (const p of rec.puntos) {
    const b = banda(p.pend);
    if (b === ultima) continue;
    const f = fraccion(p.m);
    if (f <= fUlt + 1e-6 || f >= 1) continue;
    expr.push(f, COLOR_BANDA[b]);
    ultima = b; fUlt = f;
  }
  return expr.length > 3 ? expr : fijo(COLOR_BANDA[ultima]);
}

/** Un solo color como degradado (line-gradient exige una expresión de line-progress). */
function fijo(color) { return ['interpolate', ['linear'], ['line-progress'], 0, color, 1, color]; }
