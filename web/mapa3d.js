/* COTA · Mapa de montaña 3D real
 * -------------------------------------------------------------------------
 * Relieve: MDT05 del IGN (teselas Terrain-RGB generadas en local, ver
 *   dem_descarga.py / dem_tiles.py). Nada de geometría inventada.
 * Curvas de nivel: calculadas sobre ese mismo MDT.
 * Lugares: coordenadas de OpenStreetMap, elevación leída del MDT.
 * Meteorología: rejilla real de Open-Meteo (Météo-France AROME/ARPEGE).
 *
 * El mapa se crea UNA sola vez y se reutiliza: la app reconstruye el HTML de
 * la pantalla en cada cambio de estado, así que el contenedor del mapa se
 * guarda aparte y se vuelve a enganchar. Así cambiar de capa o de hora no
 * recrea el relieve ni pierde la posición de cámara.
 */
const MapaCOTAN = (() => {
  const BASE = {
    lonMin: 0.9, lonMax: 1.06, latMin: 42.62, latMax: 42.78,
    // Encuadre inicial sobre el dominio esquiable (Baqueira-Beret-Bonaigua),
    // mirando desde el sur para que las crestas queden al fondo.
    centro: [0.968, 42.695], zoom: 12.25, pitch: 62, bearing: 12,
  };

  // Paleta del encargo, propia del mapa (no pisa los tokens de la app)
  const C = {
    noche: "#0B1F33", tecnico: "#176CE9", glaciar: "#67C8EB",
    hielo: "#F4F8FB", pizarra: "#7893A8", naranja: "#FF6B2C",
  };

  const CAPAS = {
    nieve: {
      etiqueta: "Nieve", variable: "snowfall", unidad: "cm",
      titulo: "Nieve prevista · por hora", desvanecer: [0.05, 0.8],
      escala: [[0, "#F4F8FB"], [0.5, "#CFE8F7"], [1.5, "#67C8EB"], [3, "#176CE9"], [6, "#13327F"]],
    },
    temperatura: {
      etiqueta: "Temperatura", variable: "temperature_2m", unidad: "°C",
      titulo: "Temperatura del aire",
      escala: [[-15, "#10306B"], [-5, "#176CE9"], [0, "#67C8EB"], [5, "#F4E4A8"], [15, "#FF6B2C"]],
    },
    viento: {
      etiqueta: "Viento", variable: "wind_speed_10m", unidad: "km/h",
      titulo: "Viento medio",
      escala: [[0, "#F4F8FB"], [15, "#9FD8E8"], [30, "#2C9CC4"], [50, "#176CE9"], [80, "#FF6B2C"]],
    },
    visibilidad: {
      etiqueta: "Visibilidad", variable: "visibility", unidad: "km", factor: 0.001,
      titulo: "Visibilidad horizontal",
      escala: [[0, "#4A2B52"], [1, "#B5558A"], [5, "#67C8EB"], [15, "#DCEEF8"], [30, "#F4F8FB"]],
    },
  };

  let mapa = null;
  let contenedor = null;     // nodo persistente que se mueve entre renders
  let rejilla = null;        // meteo_rejilla.json
  let listo = false;
  let alCambiar = () => {};  // avisa a la UI para repintar el panel inferior

  const estado = {
    capa: "nieve", hora: 0, curvas: true, tresD: true,
    exageracion: 1.0, punto: null, cargando: true, error: null,
  };

  // ---------------------------------------------------------------- color
  function interpolaColor(hex1, hex2, t) {
    const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const a = n(hex1), b = n(hex2);
    return a.map((v, i) => Math.round(v + (b[i] - v) * t));
  }

  function colorDe(capa, valor) {
    const esc = CAPAS[capa].escala;
    if (valor <= esc[0][0]) return interpolaColor(esc[0][1], esc[0][1], 0);
    for (let i = 0; i < esc.length - 1; i++) {
      const [v0, c0] = esc[i], [v1, c1] = esc[i + 1];
      if (valor <= v1) return interpolaColor(c0, c1, (valor - v0) / (v1 - v0));
    }
    const ult = esc[esc.length - 1][1];
    return interpolaColor(ult, ult, 0);
  }

  // ------------------------------------------------- interpolación espacial
  // Distancia inversa ponderada sobre los puntos reales de la rejilla.
  // Es una representación visual entre puntos de modelo, no una salida del
  // modelo: así se dice en el panel y en los metadatos.
  function valorEn(lat, lon, capa, hora) {
    if (!rejilla) return null;
    const cfg = CAPAS[capa];
    let num = 0, den = 0;
    for (const p of rejilla.puntos) {
      const serie = p.series[cfg.variable];
      if (!serie) continue;
      const v = serie[Math.min(hora, serie.length - 1)];
      if (v === null || v === undefined) continue;
      const dy = (lat - p.lat) * 111.32;
      const dx = (lon - p.lon) * 111.32 * Math.cos((lat * Math.PI) / 180);
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.0001) return v * (cfg.factor || 1);
      const w = 1 / (d2 * d2);
      num += v * w; den += w;
    }
    return den ? (num / den) * (cfg.factor || 1) : null;
  }

  function pintaCapaMeteo() {
    const N = 96; // malla del lienzo: suave y barata de repintar
    const lienzo = document.createElement("canvas");
    lienzo.width = lienzo.height = N;
    const ctx = lienzo.getContext("2d");
    const img = ctx.createImageData(N, N);
    for (let j = 0; j < N; j++) {
      const lat = BASE.latMax - ((j + 0.5) / N) * (BASE.latMax - BASE.latMin);
      for (let i = 0; i < N; i++) {
        const lon = BASE.lonMin + ((i + 0.5) / N) * (BASE.lonMax - BASE.lonMin);
        const v = valorEn(lat, lon, estado.capa, estado.hora);
        const k = (j * N + i) * 4;
        if (v === null) { img.data[k + 3] = 0; continue; }
        const [r, g, b] = colorDe(estado.capa, v);
        img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b;
        // Donde la variable no dice nada (nieve ~0) se deja ver el relieve:
        // una capa opaca uniforme solo taparia la montana.
        const cfg = CAPAS[estado.capa];
        img.data[k + 3] = cfg.desvanecer
          ? Math.round(Math.min(1, Math.max(0, (v - cfg.desvanecer[0]) /
              (cfg.desvanecer[1] - cfg.desvanecer[0]))) * 165)
          : 120;
      }
    }
    ctx.putImageData(img, 0, 0);
    return lienzo.toDataURL("image/png");
  }

  // --------------------------------------------------------------- estilo
  function estiloBase() {
    return {
      version: 8,
      glyphs: "glyphs/{fontstack}/{range}.pbf",
      sources: {
        mdt: {
          type: "raster-dem",
          tiles: [location.origin + "/tiles/dem/{z}/{x}/{y}.png"],
          encoding: "mapbox",
          tileSize: 256,
          minzoom: 10,
          maxzoom: 14,
          bounds: [BASE.lonMin, BASE.latMin, BASE.lonMax, BASE.latMax],
          attribution:
            '© <a href="https://www.ign.es">IGN España</a> MDT05 · ' +
            '© OpenStreetMap · <a href="https://open-meteo.com">Open-Meteo</a>',
        },
        curvasMaestras: { type: "geojson", data: "datos/curvas_maestras.geojson" },
        curvasNormales: { type: "geojson", data: "datos/curvas_normales.geojson" },
        pistas: { type: "geojson", data: "datos/pistas.geojson" },
        remontes: { type: "geojson", data: "datos/remontes.geojson" },
        lugares: { type: "geojson", data: "datos/lugares.geojson" },
        meteo: {
          type: "image",
          url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
          coordinates: [
            [BASE.lonMin, BASE.latMax], [BASE.lonMax, BASE.latMax],
            [BASE.lonMax, BASE.latMin], [BASE.lonMin, BASE.latMin],
          ],
        },
      },
      layers: [
        { id: "fondo", type: "background", paint: { "background-color": C.hielo } },
        {
          id: "sombreado", type: "hillshade", source: "mdt",
          paint: {
            "hillshade-exaggeration": 0.72,
            "hillshade-shadow-color": "#2C4C68",
            "hillshade-highlight-color": "#FFFFFF",
            "hillshade-accent-color": "#5E7C92",
            "hillshade-illumination-direction": 315,
          },
        },
        {
          id: "meteo", type: "raster", source: "meteo",
          paint: { "raster-opacity": 0.62, "raster-resampling": "linear" },
        },
        {
          id: "curvas-normales", type: "line", source: "curvasNormales", minzoom: 12.5,
          paint: {
            "line-color": C.pizarra, "line-width": 0.5,
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 12.5, 0, 13.5, 0.55],
          },
        },
        {
          id: "curvas-maestras", type: "line", source: "curvasMaestras",
          paint: {
            "line-color": "#4E6F89",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 14, 1.3],
            "line-opacity": 0.75,
          },
        },
        {
          // Pistas: presencia muy leve. Dan contexto, no deben competir con
          // el relieve ni con las curvas de nivel.
          id: "pistas", type: "line", source: "pistas", minzoom: 11.8,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.1, 14, 2.2, 16, 3.4],
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 11.5, 0.12, 12.5, 0.48, 15, 0.6],
          },
        },
        {
          // Remontes: la referencia para ubicarse en la estación, así que algo
          // más marcados que las pistas, pero sin gritar.
          id: "remontes", type: "line", source: "remontes", minzoom: 11.5,
          layout: { "line-cap": "round" },
          paint: {
            "line-color": "#30485C",
            "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 1.0, 14, 1.9, 16, 2.6],
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 11.3, 0.25, 12.3, 0.78, 15, 0.85],
            "line-dasharray": [3, 2],
          },
        },
        {
          id: "pistas-nombre", type: "symbol", source: "pistas", minzoom: 13.4,
          filter: ["!=", ["get", "nombre"], ""],
          layout: {
            "symbol-placement": "line",
            "text-field": ["get", "nombre"],
            "text-font": ["Noto Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 13.4, 9, 16, 11],
            "text-max-angle": 35,
            "text-padding": 4,
          },
          paint: {
            "text-color": ["get", "color"],
            "text-opacity": 0.75,
            "text-halo-color": "#FFFFFF",
            "text-halo-width": 1.3,
          },
        },
        {
          id: "remontes-nombre", type: "symbol", source: "remontes", minzoom: 12.1,
          filter: ["!=", ["get", "nombre"], ""],
          layout: {
            "symbol-placement": "line",
            "text-field": ["get", "nombre"],
            "text-font": ["Noto Sans Bold"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 12.1, 8.5, 16, 11.5],
            "text-max-angle": 40,
            "text-padding": 6,
          },
          paint: {
            "text-color": "#1F3D4A",
            "text-opacity": 0.85,
            "text-halo-color": "#FFFFFF",
            "text-halo-width": 1.6,
          },
        },
        {
          id: "lugares-punto", type: "circle", source: "lugares",
          paint: {
            "circle-radius": ["case", ["==", ["get", "tipo"], "cima"], 4.5, 3.5],
            "circle-color": ["case", ["==", ["get", "tipo"], "cima"], C.noche, "#FFFFFF"],
            "circle-stroke-color": ["case", ["==", ["get", "tipo"], "cima"], "#FFFFFF", C.noche],
            "circle-stroke-width": 1.6,
          },
        },
      ],
    };
  }

  // --------------------------------------------------------------- montaje
  function crear() {
    contenedor = document.createElement("div");
    contenedor.className = "mapa3d-lienzo";

    mapa = new maplibregl.Map({
      container: contenedor,
      style: estiloBase(),
      center: BASE.centro,
      zoom: BASE.zoom,
      pitch: BASE.pitch,
      bearing: BASE.bearing,
      maxBounds: [[BASE.lonMin - 0.09, BASE.latMin - 0.07],
                  [BASE.lonMax + 0.09, BASE.latMax + 0.07]],
      minZoom: 10.2,
      maxZoom: 16,
      attributionControl: { compact: true },
      // Menos trabajo por fotograma en móvil
      antialias: false,
      fadeDuration: 0,
      // En una pantalla táctil el mapa ocupa casi todo: si se queda el
      // arrastre de un dedo, no hay forma de seguir bajando por la página.
      // Con esto, un dedo desplaza la página y dos mueven el mapa (es lo que
      // hacen los mapas incrustados en iOS).
      cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
      locale: {
        "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl + rueda para hacer zoom",
        "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ + rueda para hacer zoom",
        "CooperativeGesturesHandler.MobileHelpText": "Usa dos dedos para mover el mapa",
      },
    });

    mapa.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: "metric" }), "bottom-left");
    mapa.addControl(new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }), "top-right");

    mapa.on("error", (e) => {
      const msg = (e && e.error && e.error.message) || "";
      // Al mover la cámara MapLibre cancela las teselas que ya no hacen
      // falta: eso no es un fallo, no hay que avisar de nada.
      if (/abort/i.test(msg) || (e && e.error && e.error.name === "AbortError")) return;
      estado.error = msg || "error de carga";
      alCambiar();
    });

    mapa.on("load", () => {
      mapa.setTerrain({ source: "mdt", exaggeration: estado.exageracion });
      actualizaMeteo();
      aplicaCurvas();
      ponEtiquetas();
      listo = true;
      estado.cargando = false;
      alCambiar();
    });

    mapa.on("click", (e) => {
      const r = mapa.queryRenderedFeatures(e.point, { layers: ["lugares-punto"] });
      if (r.length) {
        const f = r[0];
        seleccionar(
          { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] },
          f.properties.nombre, f.properties.ele
        );
      } else {
        seleccionar(e.lngLat, null);
      }
      alCambiar();
    });

    return contenedor;
  }

  /* Etiquetas como marcadores HTML en vez de capa `symbol`: así no hace
     falta servir tipografías PBF (glyphs) y se estilan con el CSS de COTAN. */
  async function ponEtiquetas() {
    let lugares;
    try {
      lugares = await fetch("datos/lugares.geojson").then((r) => r.json());
    } catch (e) {
      return;
    }
    for (const f of lugares.features) {
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties;
      const el = document.createElement("div");
      el.className = "m3-chip" + (p.tipo === "cima" ? " m3-chip-cima" : "");
      el.innerHTML =
        `<span class="m3-chip-icono">${p.tipo === "cima" ? "▲" : "●"}</span>` +
        `<span><b>${p.nombre}</b><i>${p.ele} m</i></span>`;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        seleccionar({ lat, lng: lon }, p.nombre, p.ele);
        alCambiar();
      });
      el.dataset.tipo = p.tipo;
      new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -4] })
        .setLngLat([lon, lat])
        .addTo(mapa);
    }
    // Punto inicial: una cota conocida, con su elevación del MDT ya leída.
    // Consultar queryTerrainElevation aquí daría 0: las teselas aún no están.
    if (!estado.punto) {
      const inicial = lugares.features.find((f) => f.properties.nombre === "Baqueira 1800")
        || lugares.features.find((f) => f.properties.tipo === "cota");
      if (inicial) {
        const [lo, la] = inicial.geometry.coordinates;
        seleccionar({ lat: la, lng: lo }, inicial.properties.nombre, inicial.properties.ele);
        alCambiar();
      }
    }
    const compacta = () => {
      const z = mapa.getZoom();
      contenedor.classList.toggle("m3-etiquetas-min", z < 11.8);
    };
    mapa.on("zoom", compacta);
    compacta();
  }

  function seleccionar(lngLat, nombre, eleConocida) {
    let ele = eleConocida;
    if (ele === undefined || ele === null) {
      // Elevación del propio modelo digital que se está renderizando
      const z = mapa.queryTerrainElevation(lngLat);
      ele = z === null || z === undefined ? null : Math.round(z);
    }
    estado.punto = {
      lat: lngLat.lat, lon: lngLat.lng, nombre: nombre || null, ele,
      valor: valorEn(lngLat.lat, lngLat.lng, estado.capa, estado.hora),
    };
  }

  function actualizaMeteo() {
    if (!mapa || !mapa.getSource("meteo") || !rejilla) return;
    mapa.getSource("meteo").updateImage({
      url: pintaCapaMeteo(),
      coordinates: [
        [BASE.lonMin, BASE.latMax], [BASE.lonMax, BASE.latMax],
        [BASE.lonMax, BASE.latMin], [BASE.lonMin, BASE.latMin],
      ],
    });
    if (estado.punto) {
      estado.punto.valor = valorEn(estado.punto.lat, estado.punto.lon, estado.capa, estado.hora);
    }
  }

  function aplicaCurvas() {
    if (!mapa) return;
    const v = estado.curvas ? "visible" : "none";
    for (const id of ["curvas-maestras", "curvas-normales"]) {
      if (mapa.getLayer(id)) mapa.setLayoutProperty(id, "visibility", v);
    }
  }

  // ----------------------------------------------------------------- API
  return {
    estado,
    capas: CAPAS,
    colorDe,

    async cargarDatos() {
      if (rejilla) return;
      try {
        const r = await fetch("datos/meteo_rejilla.json", { cache: "no-store" });
        rejilla = await r.json();
      } catch (e) {
        estado.error = "no se pudo cargar la previsión";
      }
    },

    /** Engancha el mapa (creándolo la primera vez) dentro del hueco dado. */
    montar(hueco, onCambio) {
      if (onCambio) alCambiar = onCambio;
      if (!contenedor) crear();
      if (contenedor.parentNode !== hueco) hueco.appendChild(contenedor);
      requestAnimationFrame(() => mapa && mapa.resize());
    },

    horas() { return rejilla ? rejilla.horas : []; },
    meta() { return rejilla; },

    setCapa(nombre) {
      if (!CAPAS[nombre] || nombre === estado.capa) return;
      estado.capa = nombre;
      actualizaMeteo();
    },
    setHora(i) {
      estado.hora = i;
      actualizaMeteo();
    },
    alternarCurvas() {
      estado.curvas = !estado.curvas;
      aplicaCurvas();
    },
    alternar3D() {
      estado.tresD = !estado.tresD;
      if (!mapa) return;
      mapa.easeTo({ pitch: estado.tresD ? BASE.pitch : 0, duration: 450 });
    },
    setExageracion(x) {
      estado.exageracion = x;
      if (mapa) mapa.setTerrain({ source: "mdt", exaggeration: x });
    },
    resetVista() {
      if (!mapa) return;
      estado.tresD = true;
      mapa.easeTo({
        center: BASE.centro, zoom: BASE.zoom,
        pitch: BASE.pitch, bearing: BASE.bearing, duration: 700,
      });
    },
    estaListo() { return listo; },
  };
})();

/* -------------------------------------------------------------------------
 * Pantalla "Mapas" de COTAN.
 * Sustituye a la antigua screenMap()/contourMap() de relieve ilustrativo.
 * Los controles NO llaman a render(): tocan solo el nodo que cambia, para
 * que el mapa no se reconstruya y la interacción siga fluida.
 * ---------------------------------------------------------------------- */
const MapaPantalla = (() => {
  // Los datos se guardan en UTC; aquí se convierte a hora local de la estación.
  // Cortar la cadena por posición mostraba el UTC como si fuera local.
  const horaLocal = new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid",
  });
  const fmtHora = (iso) => {
    if (!iso) return "--:--";
    const t = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z");
    return Number.isNaN(t.getTime()) ? iso.slice(11, 16) : horaLocal.format(t);
  };

  function etiquetaHora(i) {
    const horas = MapaCOTAN.horas();
    if (!horas.length) return "";
    const h = horas[Math.min(i, horas.length - 1)];
    return `${i === 0 ? "ahora" : "+" + i + " h"} · ${fmtHora(h)}`;
  }

  function leyendaHtml() {
    const cfg = MapaCOTAN.capas[MapaCOTAN.estado.capa];
    const esc = cfg.escala;
    const paradas = esc
      .map(([v, c], i) => `${c} ${(i / (esc.length - 1)) * 100}%`)
      .join(",");
    return `
      <div class="m3-leyenda-titulo">${cfg.titulo} · ${cfg.unidad}</div>
      <div class="m3-barra" style="background:linear-gradient(90deg,${paradas})"></div>
      <div class="m3-leyenda-vals mono">
        ${esc.map(([v]) => `<span>${v}</span>`).join("")}
      </div>`;
  }

  function panelHtml() {
    const e = MapaCOTAN.estado;
    const cfg = MapaCOTAN.capas[e.capa];
    const meta = MapaCOTAN.meta();
    const horas = MapaCOTAN.horas();
    const validez = horas.length ? horas[Math.min(e.hora, horas.length - 1)] : null;
    const p = e.punto;
    const valor = p && p.valor !== null && p.valor !== undefined
      ? `${p.valor.toFixed(cfg.unidad === "°C" || cfg.unidad === "km" ? 1 : 0)} ${cfg.unidad}`
      : "sin dato";

    if (!p) {
      return `<div class="m3-panel-vacio">Toca un punto del terreno para consultar su elevación
        y el valor de ${cfg.etiqueta.toLowerCase()}</div>`;
    }
    return `
      <div class="row">
        <span class="micro-label">PUNTO SELECCIONADO</span>
        <span class="tag">${p.nombre || "Punto del terreno"}</span>
      </div>
      <div class="row" style="margin-top:10px;align-items:flex-end">
        <div>
          <div class="m3-dato-label">${cfg.titulo}</div>
          <div class="met-num" style="margin-top:2px">${valor}</div>
        </div>
        <div style="text-align:right">
          <div class="m3-dato-label">ELEVACIÓN · MDT</div>
          <div class="small-num mono">${p.ele !== null ? p.ele + " m" : "—"}</div>
        </div>
      </div>
      <div class="thin"></div>
      <div class="m3-meta mono">
        <span>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</span>
        <span>VÁLIDO ${validez ? validez.slice(11, 16) : "--:--"} H</span>
      </div>
      <div class="m3-fuentes">
        Relieve y elevación: IGN MDT05 (5 m) · ${cfg.etiqueta}:
        ${meta ? meta.modelo : "previsión"} · interpolado entre puntos de rejilla
      </div>`;
  }

  function pinta() {
    const l = document.getElementById("m3-leyenda");
    if (l) l.innerHTML = leyendaHtml();
    const pa = document.getElementById("m3-panel");
    if (pa) pa.innerHTML = panelHtml();
    const th = document.getElementById("m3-horaTxt");
    if (th) th.textContent = etiquetaHora(MapaCOTAN.estado.hora);
    const est = document.getElementById("m3-estado");
    if (est) {
      const e = MapaCOTAN.estado;
      est.textContent = e.error ? "⚠ " + e.error
        : e.cargando ? "Cargando relieve del IGN…" : "";
      est.style.display = e.error || e.cargando ? "block" : "none";
    }
  }

  return {
    html() {
      const e = MapaCOTAN.estado;
      const tabs = Object.entries(MapaCOTAN.capas)
        .map(([k, c]) => `<button class="${k === e.capa ? "on" : ""}" data-capa="${k}"
             onclick="MapaPantalla.capa('${k}')">${c.etiqueta}</button>`)
        .join("");
      return `
        ${heading("GEOSPATIAL WX / TERRENO REAL", "Mapa de montaña")}
        <div class="pad">
          <div class="metric-tabs m3-tabs">${tabs}</div>
        </div>
        <div class="m3-marco">
          <div id="mapa3d-hueco" class="m3-hueco"></div>
          <div id="m3-estado" class="m3-estado">Cargando relieve del IGN…</div>
          <div class="m3-botones">
            <button onclick="MapaPantalla.tresD()" id="m3-btn3d"
              class="${e.tresD ? "on" : ""}" aria-label="Alternar 2D y 3D">${e.tresD ? "3D" : "2D"}</button>
            <button onclick="MapaPantalla.curvas()" id="m3-btnCurvas"
              class="${e.curvas ? "on" : ""}" aria-label="Curvas de nivel">≋</button>
            <button onclick="MapaCOTAN.resetVista()" aria-label="Vista inicial">⌖</button>
          </div>
          <div id="m3-leyenda" class="m3-leyenda">${leyendaHtml()}</div>
        </div>
        <div class="pad" style="padding-top:13px">
          <div class="row">
            <span class="micro-label">HORA DE PREVISIÓN</span>
            <strong class="mono" id="m3-horaTxt" style="font-size:12px">${etiquetaHora(e.hora)}</strong>
          </div>
          <input type="range" class="range-input" id="m3-hora" min="0" max="47" step="1"
            value="${e.hora}" aria-label="Hora de previsión"
            oninput="MapaPantalla.hora(Number(this.value))"/>
          <div class="row mono" style="font-size:9px;color:#8BA0AE">
            <span>AHORA</span><span>+24 H</span><span>+47 H</span>
          </div>
          <div class="panel" id="m3-panel" style="margin-top:12px">${panelHtml()}</div>
          <div class="mini-note">
            Relieve real: Modelo Digital del Terreno MDT05 (5 m) del Instituto Geográfico
            Nacional. Curvas de nivel calculadas sobre ese mismo modelo.
          </div>
        </div>`;
    },

    async montar() {
      await MapaCOTAN.cargarDatos();
      const hueco = document.getElementById("mapa3d-hueco");
      if (hueco) MapaCOTAN.montar(hueco, pinta);
      pinta();
    },

    capa(nombre) {
      MapaCOTAN.setCapa(nombre);
      document.querySelectorAll(".m3-tabs button").forEach((b) =>
        b.classList.toggle("on", b.dataset.capa === nombre));
      pinta();
    },

    hora(i) {
      MapaCOTAN.setHora(i);
      const t = document.getElementById("m3-horaTxt");
      if (t) t.textContent = etiquetaHora(i);
      const sl = document.getElementById("m3-hora");
      if (sl && Number(sl.value) !== i) sl.value = i;
      pinta();
    },

    curvas() {
      MapaCOTAN.alternarCurvas();
      const b = document.getElementById("m3-btnCurvas");
      if (b) b.classList.toggle("on", MapaCOTAN.estado.curvas);
    },

    tresD() {
      MapaCOTAN.alternar3D();
      const b = document.getElementById("m3-btn3d");
      if (b) {
        b.classList.toggle("on", MapaCOTAN.estado.tresD);
        b.textContent = MapaCOTAN.estado.tresD ? "3D" : "2D";
      }
    },
  };
})();

/* La app llama a screenMap() desde su tabla de pantallas. */
function screenMap() {
  return MapaPantalla.html();
}

/* Miniatura para la galería: el mapa real solo se monta en la pantalla
   grande (un canvas WebGL por miniatura sería un derroche). */
MapaPantalla.htmlPreview = function () {
  return `
    ${heading("GEOSPATIAL WX / TERRENO REAL", "Mapa de montaña")}
    <div class="pad">
      <div class="row" style="margin:3px 0 9px">
        <span class="micro-label">ESTACIÓN</span>
        <span class="m3-estacion">Baqueira Beret</span>
      </div>
      <div class="metric-tabs m3-tabs">
        ${Object.entries(MapaCOTAN.capas).map(([k, c], i) =>
          `<button class="${i === 0 ? "on" : ""}">${c.etiqueta}</button>`).join("")}
      </div>
    </div>
    <div class="m3-preview">
      <div>
        <strong>Terreno 3D real</strong>
        <span>MDT05 del IGN · 5 m<br>Abre la pantalla para explorarlo</span>
      </div>
    </div>`;
};
