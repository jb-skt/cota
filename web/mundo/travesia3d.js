/* COTA · travesía (piloto) · vista 3D con MapLibre.
 *
 * El relieve es nuestro: teselas Terrarium hechas del MDT05 del IGN
 * (construccion/travesia_teselas.py). Encima, el mismo sombreado con la paleta
 * del libro que el mapa 2D, las pendientes, las caras y los itinerarios, todo
 * apoyado sobre el terreno. Opcional: ortofoto PNOA (IGN) y zonas de aludes
 * cartografiadas (ICGC), pedidas en directo a sus servicios.
 *
 * Al elegir una cara, la cámara se coloca DELANTE de ella y la mira de
 * frente: rumbo de la cámara = orientación de la cara + 180°.
 */

import { LOCALE_GESTOS } from './mapa_movil.js';

const VERSION_MAPLIBRE = '4.7.1';
const CDN = `https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${VERSION_MAPLIBRE}`;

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

/** ¿Puede este navegador con WebGL? Sin él, se queda el mapa 2D. */
export function hayWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const base = new URL('../', import.meta.url).href;   // carpeta web/

export class Vista3D {
  constructor(cont, tr, { alElegirCara, alElegirRuta, alElegirCima }) {
    this.alElegirCima = alElegirCima;
    this.cont = cont;
    this.tr = tr;
    this.alElegirCara = alElegirCara;
    this.alElegirRuta = alElegirRuta;
    this.creado = new Promise(ok => { this.alCrear = ok; });   // el mapa, antes de cargar
    this.listo = this.monta();
  }

  async monta() {
    const ml = await cargaMapLibre();
    const c = this.tr.caja;
    const esquinas = [[c.lon_min, c.lat_max], [c.lon_max, c.lat_max], [c.lon_max, c.lat_min], [c.lon_min, c.lat_min]];
    const caras = { type: 'FeatureCollection', features: [] };
    for (const cima of this.tr.cimas) {
      for (const f of cima.caras) {
        for (const p of f.poligonos) {
          caras.features.push({ type: 'Feature', properties: { n: f.n }, geometry: { type: 'Polygon', coordinates: p } });
        }
      }
    }
    const rutas = { type: 'FeatureCollection', features: [] };
    this.tr.itinerarios.forEach((it, k) => {
      for (const l of it.lineas) {
        rutas.features.push({ type: 'Feature', properties: { k },
          geometry: { type: 'LineString', coordinates: l.map(([la, lo]) => [lo, la]) } });
      }
    });

    // Carpeta de la zona de travesía (travesia_zona.js): Arán, datos/.
    const dir = this.tr.dir ?? 'datos/';
    // La vista de entrada de siempre en Arán; en otra zona, su centro.
    const dentro = (lo, la) => lo >= c.lon_min && lo <= c.lon_max && la >= c.lat_min && la <= c.lat_max;
    const centro = dentro(0.95, 42.66) ? [0.95, 42.66] : [(c.lon_min + c.lon_max) / 2, (c.lat_min + c.lat_max) / 2];
    this.mapa = new ml.Map({
      container: this.cont,
      attributionControl: false, locale: LOCALE_GESTOS,
      maxBounds: [[c.lon_min - 0.03, c.lat_min - 0.03], [c.lon_max + 0.03, c.lat_max + 0.03]],
      minZoom: 10.5, maxZoom: 16, maxPitch: 78,
      center: centro, zoom: 11.3, pitch: 55, bearing: 200,
      style: {
        version: 8,
        sources: {
          dem: { type: 'raster-dem', tiles: [`${base}${dir}terreno/{z}/{x}/{y}.png`], tileSize: 256,
                 encoding: 'terrarium', minzoom: 8, maxzoom: 13,
                 bounds: [c.lon_min, c.lat_min, c.lon_max, c.lat_max] },
          relieve: { type: 'image', url: `${base}${dir}${this.tr.mapa.relieve}`, coordinates: esquinas },
          pendientes: { type: 'image', url: `${base}${dir}${this.tr.mapa.pendientes}`, coordinates: esquinas },
          orto: { type: 'raster', tileSize: 256, maxzoom: 17,
                  attribution: 'Ortofoto PNOA © IGN (CC BY 4.0)',
                  tiles: ['https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0' +
                          '&layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible' +
                          '&tilematrix={z}&tilerow={y}&tilecol={x}&format=image/jpeg'] },
          zonas: { type: 'raster', tileSize: 256, attribution: 'Zonas de aludes © ICGC',
                   tiles: ['https://geoserveis.icgc.cat/geoserver/nivoallaus/wms?service=WMS&version=1.3.0' +
                           '&request=GetMap&layers=zonesallaus_color&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}' +
                           '&width=256&height=256&format=image/png&transparent=true'] },
          caras: { type: 'geojson', data: caras },
          rutas: { type: 'geojson', data: rutas },
        },
        layers: [
          { id: 'fondo', type: 'background', paint: { 'background-color': '#EDF4F8' } },
          { id: 'relieve', type: 'raster', source: 'relieve', paint: { 'raster-fade-duration': 0 } },
          { id: 'orto', type: 'raster', source: 'orto', layout: { visibility: 'none' } },
          { id: 'pendientes', type: 'raster', source: 'pendientes', paint: { 'raster-opacity': 0.3, 'raster-fade-duration': 0 } },
          { id: 'zonas', type: 'raster', source: 'zonas', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.7 } },
          { id: 'caras', type: 'fill', source: 'caras', paint: { 'fill-color': '#10243A', 'fill-opacity': 0.07 } },
          { id: 'cara-sel', type: 'fill', source: 'caras', filter: ['==', ['get', 'n'], -1],
            paint: { 'fill-color': '#1B6EF3', 'fill-opacity': 0.32 } },
          { id: 'cara-borde', type: 'line', source: 'caras', filter: ['==', ['get', 'n'], -1],
            paint: { 'line-color': '#1B6EF3', 'line-width': 1.6 } },
          // Libro de marca: itinerario no confirmado = ámbar discontinuo.
          { id: 'rutas', type: 'line', source: 'rutas',
            paint: { 'line-color': '#D78E23', 'line-width': 1.8, 'line-dasharray': [2, 1.5], 'line-opacity': 0.85 } },
          { id: 'ruta-sel', type: 'line', source: 'rutas', filter: ['==', ['get', 'k'], -1],
            paint: { 'line-color': '#B86E0C', 'line-width': 4 } },
        ],
        terrain: { source: 'dem', exaggeration: 1 },
      },
    });
    this.alCrear(this.mapa);
    this.mapa.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
    this.mapa.addControl(new ml.AttributionControl({ compact: true,
      customAttribution: 'Relieve: MDT05 del IGN. Itinerarios: camptocamp (CC BY-SA) y OSM (ODbL)' }), 'bottom-right');

    // Pueblos y cimas: marcadores HTML, con la tipografía de la marca (sin
    // servidor de fuentes). Los pueblos, para ubicarse; las cimas, se tocan.
    for (const p of this.tr.pueblos || []) {
      const el = document.createElement('div');
      el.className = 'tr3-pueblo';
      el.innerHTML = `<i></i><span>${p.nombre}</span>`;
      new ml.Marker({ element: el, anchor: 'left' }).setLngLat([p.lon, p.lat]).addTo(this.mapa);
    }
    this.marcas = new Map();
    for (const cima of this.tr.cimas) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'tr3-cima';
      const nombre = cima.alias ? `${cima.nombre} (${cima.alias})` : cima.nombre;
      el.title = `${nombre}, ${cima.z.toLocaleString('es-ES')} m`;
      el.innerHTML = `<span>${nombre} <small>${cima.z.toLocaleString('es-ES')}</small></span><i></i>`;
      el.addEventListener('click', e => { e.stopPropagation(); this.alElegirCima(cima.nombre); });
      this.marcas.set(cima.nombre, el);
      new ml.Marker({ element: el, anchor: 'bottom' }).setLngLat([cima.lon, cima.lat]).addTo(this.mapa);
      el.setAttribute('aria-label', el.title);     // después: al añadirla, MapLibre pone «Map marker»
    }

    // Clic: primero un itinerario cerca del dedo; si no, la cara de debajo.
    const caja = (p, r) => [[p.x - r, p.y - r], [p.x + r, p.y + r]];
    this.mapa.on('click', e => {
      const ruta = this.mapa.queryRenderedFeatures(caja(e.point, 7), { layers: ['rutas'] })[0];
      if (ruta) return this.alElegirRuta(ruta.properties.k);
      const cara = this.mapa.queryRenderedFeatures(e.point, { layers: ['caras'] })[0];
      if (cara) this.alElegirCara(cara.properties.n);
    });
    this.mapa.on('mousemove', e => {
      const hay = this.mapa.queryRenderedFeatures(caja(e.point, 7), { layers: ['rutas', 'caras'] }).length;
      this.mapa.getCanvas().style.cursor = hay ? 'pointer' : '';
    });
    await new Promise(ok => this.mapa.on('load', ok));
  }

  /** La cara elegida, resaltada, y la cámara delante de ella mirándola. */
  async muestraCara(f, { vuela = true } = {}) {
    await this.listo;
    this.mapa.setFilter('cara-sel', ['==', ['get', 'n'], f?.n ?? -1]);
    this.mapa.setFilter('cara-borde', ['==', ['get', 'n'], f?.n ?? -1]);
    if (!f || !vuela) return;
    const [lat, lon] = f.centro;
    this.mapa.flyTo({ center: [lon, lat], zoom: 13.4, pitch: 64,
                      bearing: (f.orientacion + 180) % 360, duration: 2200, essential: true });
  }

  /** Un itinerario: resaltado y encuadrado, mirando la ladera por la que sube. */
  async muestraRuta(k, it) {
    await this.listo;
    this.mapa.setFilter('ruta-sel', ['==', ['get', 'k'], k ?? -1]);
    if (k == null || !it) return;
    const pts = it.lineas.flat();
    const lons = pts.map(p => p[1]), lats = pts.map(p => p[0]);
    const ori = it.sol?.length
      ? Math.atan2(it.sol.reduce((a, m) => a + Math.sin(m.ori * Math.PI / 180), 0),
                   it.sol.reduce((a, m) => a + Math.cos(m.ori * Math.PI / 180), 0)) * 180 / Math.PI
      : 0;
    this.mapa.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      { padding: 70, pitch: 60, bearing: ((ori + 180) % 360 + 360) % 360, duration: 2200, maxZoom: 14.2 });
  }

  async marcaCima(nombre) {
    await this.listo;
    for (const [n, el] of this.marcas || []) el.classList.toggle('is-sel', n === nombre);
  }

  async capa(id, visible) {
    await this.listo;
    // Los refugios son marcadores HTML, no una capa del mapa.
    if (id === 'refugios') { this.cont.dataset.refugios = visible ? 'si' : 'no'; return; }
    this.mapa.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }

  /** Refugios (OSM): un marcador por refugio; al tocarlo, su ficha. */
  async ponRefugios(lista, alElegir) {
    await this.listo;
    const ml = window.maplibregl;
    this.refugios = new Map();
    for (const r of lista) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `tr3-refugio tr3-refugio--${r.tipo}`;
      const nombre = r.nombre || 'Refugio sin nombre';
      el.title = `${nombre}${r.ele ? `, ${r.ele.toLocaleString('es-ES')} m` : ''}`;
      el.innerHTML = `<svg viewBox="-7 -8 14 14" aria-hidden="true"><path d="M-5.5 5V-1L0-6.5 5.5-1V5Z"/></svg><span>${nombre.replace(/[&<>"]/g, '')}</span>`;
      el.addEventListener('click', e => { e.stopPropagation(); alElegir(r.id); });
      this.refugios.set(r.id, el);
      new ml.Marker({ element: el, anchor: 'left' }).setLngLat([r.lon, r.lat]).addTo(this.mapa);
      el.setAttribute('aria-label', `Refugio: ${el.title}`);
    }
  }

  async marcaRefugio(id) {
    await this.listo;
    for (const [k, el] of this.refugios || []) el.classList.toggle('is-sel', k === id);
  }

  /** Un punto, de cerca y en perspectiva. */
  /** Cimas de la zona elegida en el buscador, marcadas, y sus salidas con la «P». */
  async marcaZona(nombres, salidas) {
    await this.listo;
    const set = new Set(nombres);
    for (const [n, el] of this.marcas || []) el.classList.toggle('is-zona', set.has(n));
    for (const m of this.salidas || []) m.remove();
    this.salidas = salidas.map(s => {
      const el = document.createElement('div');
      el.className = 'tr3-salida';
      el.innerHTML = '<i>P</i><span></span>';
      el.querySelector('span').textContent = s.nombre;
      return new window.maplibregl.Marker({ element: el, anchor: 'left' }).setLngLat([s.lon, s.lat]).addTo(this.mapa);
    });
  }
  /** Encuadra unos puntos [lat, lon] mirando desde el sur, algo inclinado. */
  async encuadra(puntos) {
    await this.listo;
    const la = puntos.map(p => p[0]), lo = puntos.map(p => p[1]);
    this.mapa.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]],
      { padding: 70, maxZoom: 13.5, pitch: 50, bearing: 0, duration: 1600, essential: true });
  }
  async vuelaA(lat, lon) {
    await this.listo;
    this.mapa.flyTo({ center: [lon, lat], zoom: 14, pitch: 60, duration: 1800, essential: true });
  }

  redimensiona() { this.mapa?.resize(); }
}
