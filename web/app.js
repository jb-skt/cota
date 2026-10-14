// MeteoSki v1 — lee web/data.json (generado por export_web_data.py) y pinta
// tarjetas por sector y cota. Sin frameworks, a propósito: pantalla sencilla.

const ICONOS = {
  sol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" stroke-linecap="round"/></svg>',
  nube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6.5 17.5a4 4 0 0 1-.5-7.97A5 5 0 0 1 15.9 8.1 4.3 4.3 0 0 1 17 17.5h-10.5Z" stroke-linejoin="round"/></svg>',
  nubeparcial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8.2" r="3"/><path d="M11 17.3a3.6 3.6 0 0 0-.4-7.18A4.4 4.4 0 0 0 2 11.1a3.6 3.6 0 0 0 1 6.2h8Z" stroke-linejoin="round"/></svg>',
  viento: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2.5 9.5h12a2.75 2.75 0 1 0-2.6-3.7M2.5 14.5h15a2.75 2.75 0 1 1-2.6 3.7M2.5 17.8h7"/></svg>',
  copo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2v20M4.8 6.5l14.4 11M19.2 6.5 4.8 17.5M12 6l-2 1.6M12 6l2 1.6M12 18l-2-1.6M12 18l2-1.6M6 10l.2 2.3M6 14l.2-2.3M18 10l-.2 2.3M18 14l-.2-2.3"/></svg>',
  reporte: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.1-7-10.6A7 7 0 0 1 19 10.4C19 15.9 12 21 12 21Z"/><circle cx="12" cy="10.2" r="2.1"/></svg>',
  sombra: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="9" r="3.6"/><path d="M14 16.5 21 21"/></svg>',
};

const ICONO_CIELO = {
  "despejado": ICONOS.sol,
  "parcialmente nuboso": ICONOS.nubeparcial,
  "cubierto": ICONOS.nube,
  "desconocido": ICONOS.nube,
};

function colorTemp(t) {
  // Interpola en RGB entre --teal (frío) y --warm (cálido) — paleta de marca.
  // No se interpola en hue: cruzar por verde queda raro.
  const FRIO = [16, 107, 135]; // --teal
  const CALIDO = [111, 95, 72]; // --warm oscurecido un poco para mantener contraste
  const clamped = Math.max(-5, Math.min(20, t));
  const frac = (clamped + 5) / 25;
  const rgb = FRIO.map((c, i) => Math.round(c + (CALIDO[i] - c) * frac));
  return `rgb(${rgb.join(",")})`;
}

function antiguedad(isoHora) {
  const dato = new Date(isoHora.length === 16 ? isoHora + ":00" : isoHora);
  const ahora = new Date();
  const minutos = Math.round((ahora - dato) / 60000);
  if (Number.isNaN(minutos)) return "";
  if (minutos < 1) return "dato de esta hora";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  return horas === 1 ? "hace 1 hora" : `hace ${horas} horas`;
}

function tarjetaCota(cotaMetros, d) {
  const nieve = d.fase === "nieve" || d.fase === "aguanieve";
  return `
    <div class="card">
      <svg class="card__peak" viewBox="0 0 200 22" preserveAspectRatio="none">
        <polyline points="0,22 18,6 34,16 55,3 78,14 100,5 124,15 148,2 172,13 200,22"
          fill="none" stroke="var(--cold-line)" stroke-width="2" />
      </svg>
      <div class="card__body">
        <div class="card__cota">Cota ${cotaMetros} m</div>
        <div class="card__temp" style="color:${colorTemp(d.temp_c)}">${d.temp_c.toFixed(1)}°</div>
        <div class="card__cielo">${ICONO_CIELO[d.cielo_estimado] || ICONOS.nube} ${d.cielo_estimado}</div>

        <div class="card__fila">
          ${ICONOS.viento} ${d.viento_kmh.toFixed(0)} km/h ${d.rumbo_viento}
          <span class="muted">· rachas ${d.rachas_kmh.toFixed(0)}</span>
        </div>
        <div class="card__fila">
          ${ICONOS.copo}
          ${nieve
            ? `<span class="card__nieve">${d.nieve_cm_est.toFixed(1)} cm est. (${d.fase})</span>`
            : `<span class="muted">sin precipitación prevista</span>`}
        </div>

        <div class="card__future-row">
          <span class="future-chip" title="Próximamente: reportes de la comunidad, tipo Waze">
            ${ICONOS.reporte} Reportar
          </span>
          <span class="future-chip" title="Próximamente: horas de sol/sombra (shadowmap.org)">
            ${ICONOS.sombra} Sol/sombra
          </span>
        </div>

        <div class="card__footer">
          <div class="card__origen">
            Modelo + estimación a cota · ${antiguedad(d.hora)}
          </div>
        </div>
      </div>
    </div>
  `;
}

function render(data, sectorActivo) {
  const nav = document.getElementById("sector-nav");
  const nombres = Object.keys(data.sectores);
  nav.innerHTML = nombres
    .map(
      (n) =>
        `<button class="sector-btn${n === sectorActivo ? " activo" : ""}" data-sector="${n}">${n}</button>`
    )
    .join("");
  nav.querySelectorAll(".sector-btn").forEach((btn) => {
    btn.addEventListener("click", () => render(data, btn.dataset.sector));
  });

  const sector = data.sectores[sectorActivo];
  const cotas = Object.keys(sector.cotas)
    .map(Number)
    .sort((a, b) => a - b);

  document.getElementById("cards").innerHTML = cotas
    .map((c) => tarjetaCota(c, sector.cotas[String(c)]))
    .join("");

  document.getElementById("disclaimer").textContent =
    `Celda del modelo a ${Math.round(sector.altitud_celda_modelo_m)} m · temperatura ajustada a cada cota; viento sin ajustar a cota todavía.`;
}

// ---------------------------------------------------------------------
// Vista Mapa: red de remontes (OSM) + tarjetas-pin ancladas a su posición
// real, con pan/zoom a mano (sin librerías).
// ---------------------------------------------------------------------

function pinCielo(d) {
  return `
    <div class="mapa-pin__cielo">${ICONO_CIELO[d.cielo_estimado] || ICONOS.nube} ${d.cielo_estimado}</div>
  `;
}

function construirPin(sectorNombre, cotaMetros, d, geo) {
  const pin = document.createElement("div");
  pin.className = "mapa-pin";
  pin.style.left = `${geo.x}px`;
  pin.style.top = `${geo.y}px`;
  pin.innerHTML = `
    <div class="mapa-pin__tip"></div>
    <div class="mapa-pin__card">
      <div class="mapa-pin__sector">${sectorNombre} · ${cotaMetros} m</div>
      <div class="mapa-pin__temp" style="color:${colorTemp(d.temp_c)}">${d.temp_c.toFixed(1)}°</div>
      ${pinCielo(d)}
      <div class="mapa-pin__viento">${ICONOS.viento} ${d.viento_kmh.toFixed(0)} km/h ${d.rumbo_viento}</div>
    </div>
  `;
  return pin;
}

const TILT_3D_DEG = 50; // debe coincidir con .mapa-stage.modo-3d en style.css

function construirSvgLineas(svg, geometria, offsetX, offsetY) {
  const ns = "http://www.w3.org/2000/svg";

  // Primero las pistas (debajo), luego los remontes (encima) — como en un
  // mapa de pistas real.
  const pistas = geometria.lineas.filter((l) => l.tipo === "pista");
  const remontes = geometria.lineas.filter((l) => l.tipo === "remonte");

  for (const linea of pistas) {
    const el = document.createElementNS(ns, "polyline");
    const pts = linea.puntos
      .map(([x, y]) => `${(x + offsetX).toFixed(1)},${(y + offsetY).toFixed(1)}`)
      .join(" ");
    el.setAttribute("points", pts);
    el.setAttribute("class", "linea-pista");
    el.setAttribute("stroke", linea.color || "#8a8278");
    const title = document.createElementNS(ns, "title");
    title.textContent = `${linea.nombre || "Pista"} (${linea.subtipo || "dificultad desconocida"})`;
    el.appendChild(title);
    svg.appendChild(el);
  }

  for (const linea of remontes) {
    const el = document.createElementNS(ns, "polyline");
    const pts = linea.puntos
      .map(([x, y]) => `${(x + offsetX).toFixed(1)},${(y + offsetY).toFixed(1)}`)
      .join(" ");
    el.setAttribute("points", pts);
    el.setAttribute("class", "linea-remonte");
    const title = document.createElementNS(ns, "title");
    title.textContent = linea.nombre || "remonte";
    el.appendChild(title);
    svg.appendChild(el);

    for (const [x, y] of [linea.puntos[0], linea.puntos[linea.puntos.length - 1]]) {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", (x + offsetX).toFixed(1));
      c.setAttribute("cy", (y + offsetY).toFixed(1));
      c.setAttribute("r", "6");
      c.setAttribute("class", "estacion-remonte");
      svg.appendChild(c);
    }
  }
}

class ControladorMapa {
  constructor(viewport, world) {
    this.viewport = viewport;
    this.world = world;
    this.scale = 1;
    this.minScale = 0.1;
    this.maxScale = 6;
    this.tx = 0;
    this.ty = 0;
    this.modo3D = false;
    this.punteros = new Map();
    this.arrastrando = false;
    this.ultimo = null;
    this.distanciaPellizcoInicial = null;
    this.escalaPellizcoInicial = null;

    viewport.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    viewport.addEventListener("pointermove", (e) => this.onPointerMove(e));
    viewport.addEventListener("pointerup", (e) => this.onPointerUp(e));
    viewport.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    viewport.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
  }

  setModo3D(activo) {
    this.modo3D = activo;
    this.aplicar();
  }

  aplicar() {
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
    this.world.style.setProperty("--inv-scale", 1 / this.scale);
    // Las tarjetas siempre dan la cara a la cámara: contrarrestan tanto el
    // zoom (tamaño fijo en pantalla) como la inclinación 3D (si está activa).
    const rotar = this.modo3D ? ` rotateX(${-TILT_3D_DEG}deg)` : "";
    this.viewport.querySelectorAll(".mapa-pin").forEach((pin) => {
      pin.style.transform = `scale(${1 / this.scale})${rotar}`;
    });
  }

  encuadrar(bbox, offsetX, offsetY) {
    const vw = this.viewport.clientWidth;
    const vh = this.viewport.clientHeight;
    const anchoMundo = bbox.x_max - bbox.x_min;
    const altoMundo = bbox.y_max - bbox.y_min;

    // Las tarjetas no escalan con el mapa (tamaño de pantalla fijo) y cuelgan
    // hacia arriba de su punto de anclaje: hay que reservar hueco en pantalla
    // para que no queden cortadas por el borde del viewport, incluso con el
    // mapa encuadrado del todo.
    const margenArriba = 300;
    const margenAbajo = 40;
    const margenLados = 110;
    const anchoUtil = Math.max(40, vw - margenLados * 2);
    const altoUtil = Math.max(40, vh - margenArriba - margenAbajo);

    const s = Math.min(anchoUtil / anchoMundo, altoUtil / altoMundo);
    this.minScale = s * 0.6;
    this.maxScale = Math.max(6, s * 10);
    this.scale = s;
    this.tx = margenLados + (anchoUtil - anchoMundo * s) / 2;
    this.ty = margenArriba + (altoUtil - altoMundo * s) / 2;
    this.aplicar();
  }

  zoomEn(factor, cx, cy) {
    const nuevaEscala = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    const f = nuevaEscala / this.scale;
    this.tx = cx - (cx - this.tx) * f;
    this.ty = cy - (cy - this.ty) * f;
    this.scale = nuevaEscala;
    this.aplicar();
  }

  onPointerDown(e) {
    this.viewport.setPointerCapture(e.pointerId);
    this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.punteros.size === 1) {
      this.arrastrando = true;
      this.viewport.classList.add("arrastrando");
      this.ultimo = { x: e.clientX, y: e.clientY };
    } else if (this.punteros.size === 2) {
      this.arrastrando = false;
      const pts = [...this.punteros.values()];
      this.distanciaPellizcoInicial = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.escalaPellizcoInicial = this.scale;
    }
  }

  onPointerMove(e) {
    if (!this.punteros.has(e.pointerId)) return;
    this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.punteros.size === 1 && this.arrastrando) {
      const dx = e.clientX - this.ultimo.x;
      const dy = e.clientY - this.ultimo.y;
      this.tx += dx;
      this.ty += dy;
      this.ultimo = { x: e.clientX, y: e.clientY };
      this.aplicar();
    } else if (this.punteros.size === 2) {
      const pts = [...this.punteros.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const rect = this.viewport.getBoundingClientRect();
      const cx = (pts[0].x + pts[1].x) / 2 - rect.left;
      const cy = (pts[0].y + pts[1].y) / 2 - rect.top;
      const factor = dist / this.distanciaPellizcoInicial;
      const nuevaEscala = Math.min(
        this.maxScale,
        Math.max(this.minScale, this.escalaPellizcoInicial * factor)
      );
      const f = nuevaEscala / this.scale;
      this.tx = cx - (cx - this.tx) * f;
      this.ty = cy - (cy - this.ty) * f;
      this.scale = nuevaEscala;
      this.aplicar();
    }
  }

  onPointerUp(e) {
    this.punteros.delete(e.pointerId);
    if (this.punteros.size === 0) {
      this.arrastrando = false;
      this.viewport.classList.remove("arrastrando");
    } else if (this.punteros.size === 1) {
      this.arrastrando = true;
      const [p] = this.punteros.values();
      this.ultimo = { x: p.x, y: p.y };
    }
  }

  onWheel(e) {
    e.preventDefault();
    const rect = this.viewport.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    this.zoomEn(factor, cx, cy);
  }
}

// En local los datos se sirven como ficheros aparte; en la versión publicada
// (Artifact) van embebidos en la propia página, que es un único archivo.
async function cargarJSON(nombre, embebido) {
  if (embebido) return embebido;
  const res = await fetch(nombre, { cache: "no-store" });
  return res.json();
}

async function iniciarMapa(data) {
  const geometria = await cargarJSON("geometria.json", window.GEOMETRIA_METEOSKI);

  const offsetX = -geometria.bbox.x_min;
  const offsetY = -geometria.bbox.y_min;
  const anchoMundo = geometria.bbox.x_max - geometria.bbox.x_min;
  const altoMundo = geometria.bbox.y_max - geometria.bbox.y_min;

  const svg = document.getElementById("mapa-svg");
  svg.setAttribute("width", anchoMundo);
  svg.setAttribute("height", altoMundo);
  svg.setAttribute("viewBox", `0 0 ${anchoMundo} ${altoMundo}`);
  construirSvgLineas(svg, geometria, offsetX, offsetY);

  const world = document.getElementById("mapa-world");
  world.style.width = `${anchoMundo}px`;
  world.style.height = `${altoMundo}px`;

  if (geometria.relieve_png_base64) {
    document.getElementById("mapa-relieve").src = geometria.relieve_png_base64;
  }

  const capaMarcadores = document.getElementById("mapa-marcadores");
  for (const [sectorNombre, cotas] of Object.entries(geometria.marcadores)) {
    for (const [cota, geo] of Object.entries(cotas)) {
      const d = data.sectores[sectorNombre]?.cotas[cota];
      if (!d) continue;
      capaMarcadores.appendChild(
        construirPin(sectorNombre, cota, d, { x: geo.x + offsetX, y: geo.y + offsetY })
      );
    }
  }

  const viewport = document.getElementById("mapa-viewport");
  const controlador = new ControladorMapa(viewport, world);
  controlador.encuadrar(geometria.bbox, offsetX, offsetY);

  document.getElementById("mapa-zoom-in").addEventListener("click", () => {
    const r = viewport.getBoundingClientRect();
    controlador.zoomEn(1.35, r.width / 2, r.height / 2);
  });
  document.getElementById("mapa-zoom-out").addEventListener("click", () => {
    const r = viewport.getBoundingClientRect();
    controlador.zoomEn(1 / 1.35, r.width / 2, r.height / 2);
  });
  document.getElementById("mapa-reset").addEventListener("click", () => {
    controlador.encuadrar(geometria.bbox, offsetX, offsetY);
  });

  const stage = document.getElementById("mapa-stage");
  const btn3D = document.getElementById("mapa-modo-3d");
  btn3D.addEventListener("click", () => {
    const activo = !stage.classList.contains("modo-3d");
    stage.classList.toggle("modo-3d", activo);
    btn3D.classList.toggle("activo", activo);
    controlador.setModo3D(activo);
  });

  const reencuadrar = () => controlador.encuadrar(geometria.bbox, offsetX, offsetY);
  window.addEventListener("resize", reencuadrar);
  return reencuadrar;
}

function iniciarToggleVistas(onMostrarMapa) {
  const btnTarjetas = document.getElementById("btn-vista-tarjetas");
  const btnMapa = document.getElementById("btn-vista-mapa");
  const vistaTarjetas = document.getElementById("vista-tarjetas");
  const vistaMapa = document.getElementById("vista-mapa");

  btnTarjetas.addEventListener("click", () => {
    btnTarjetas.classList.add("activo");
    btnMapa.classList.remove("activo");
    vistaTarjetas.hidden = false;
    vistaMapa.hidden = true;
  });
  btnMapa.addEventListener("click", () => {
    btnMapa.classList.add("activo");
    btnTarjetas.classList.remove("activo");
    vistaMapa.hidden = false;
    vistaTarjetas.hidden = true;
    // El contenedor estaba oculto (clientWidth 0) cuando se encuadró la
    // primera vez; hay que recalcular ahora que es visible de verdad.
    onMostrarMapa?.();
  });
}

async function iniciar() {
  const data = await cargarJSON("data.json", window.DATOS_METEOSKI);

  document.getElementById("actualizado").textContent =
    `Generado ${antiguedad(data.generado_en)} · ${data.fuente}`;

  const primerSector = Object.keys(data.sectores)[0];
  render(data, primerSector);

  let reencuadrarMapa = null;
  iniciarToggleVistas(() => reencuadrarMapa?.());
  iniciarMapa(data)
    .then((reencuadrar) => { reencuadrarMapa = reencuadrar; })
    .catch((err) => {
      document.getElementById("mapa-viewport").innerHTML =
        `<p style="padding:1rem;color:#a33">No se ha podido cargar geometria.json: ${err.message}</p>`;
    });
}

iniciar().catch((err) => {
  document.getElementById("cards").innerHTML =
    `<p style="color:#a33">No se ha podido cargar data.json: ${err.message}</p>`;
});
