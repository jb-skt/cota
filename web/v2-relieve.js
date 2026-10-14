/* COTAN · portada
 * -------------------------------------------------------------------------
 * Mapa plano de la estación al estilo de un mapa de pistas, con geometría
 * real (OpenStreetMap) sobre relieve real (MDT05 del IGN).
 *
 * Reparto de trabajo, que es lo que lo mantiene fluido:
 *   - SVG   -> lo que no se mueve (pistas, remontes, etiquetas). Nítido a
 *              cualquier tamaño y lo pinta el navegador una sola vez.
 *   - Canvas-> lo que se mueve (sillas y esquiadores), con UN solo bucle.
 *              Cientos de puntos en un canvas cuestan mucho menos que
 *              cientos de nodos SVG animados.
 */
(() => {
  "use strict";

  const COLOR_PISTA = { novice: "#3fa34d", easy: "#1f6fd1", intermediate: "#d1322f",
                        advanced: "#1a1a1a", expert: "#1a1a1a", freeride: "#e2862f" };

  const estado = {
    mapa: null, ocupacion: null, meteo: null, nieve: null,
    simulando: false, animando: false,
  };

  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- utilidades
  function logo(ancho = 30) {
    return `<svg width="${ancho}" height="${ancho * 0.94}" viewBox="0 0 64 58" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M5 34 24 8 35 22 42 15 60 37" fill="none" stroke="#0B1F33" stroke-width="5" stroke-linecap="square"/>
      <path d="M3 41Q17 33 30 42T60 42M3 49Q17 41 30 50T60 50" fill="none" stroke="#176CE9" stroke-width="3.5"/>
    </svg>`;
  }

  function largoAcumulado(puntos) {
    const acum = [0];
    for (let i = 1; i < puntos.length; i++) {
      const dx = puntos[i][0] - puntos[i - 1][0];
      const dy = puntos[i][1] - puntos[i - 1][1];
      acum.push(acum[i - 1] + Math.hypot(dx, dy));
    }
    return acum;
  }

  /** Punto y dirección a una distancia dada a lo largo de la polilínea. */
  function enDistancia(puntos, acum, d) {
    const total = acum[acum.length - 1];
    if (total === 0) return { x: puntos[0][0], y: puntos[0][1], dx: 0, dy: 0 };
    d = ((d % total) + total) % total;
    let i = 1;
    while (i < acum.length - 1 && acum[i] < d) i++;
    const t = (d - acum[i - 1]) / Math.max(1e-6, acum[i] - acum[i - 1]);
    const a = puntos[i - 1], b = puntos[i];
    const lx = b[0] - a[0], ly = b[1] - a[1];
    const n = Math.hypot(lx, ly) || 1;
    return { x: a[0] + lx * t, y: a[1] + ly * t, dx: lx / n, dy: ly / n };
  }

  // ------------------------------------------------------------- capa estática
  function pintaSVG() {
    const m = estado.mapa;
    const svg = $("svg");
    svg.setAttribute("viewBox", `0 0 ${m.ancho} ${m.alto}`);
    svg.setAttribute("preserveAspectRatio", "none");

    const trozos = [];

    // Pistas: primero todas las orlas blancas, luego todos los colores. Así
    // una pista no corta la orla de su vecina.
    const d = (p) => "M" + p.map((q) => `${q[0]} ${q[1]}`).join("L");
    for (const p of m.pistas) trozos.push(`<path class="casing" d="${d(p.puntos)}" stroke-width="7"/>`);
    for (const p of m.pistas) {
      const c = COLOR_PISTA[p.dificultad] || "#8a8278";
      trozos.push(`<path class="pista" d="${d(p.puntos)}" stroke="${c}" stroke-width="3.6" stroke-opacity=".95"/>`);
    }

    // Remontes: cable, pilonas y estaciones
    for (const r of m.remontes) {
      trozos.push(`<path class="remonte" d="${d(r.puntos)}" stroke-width="3"/>`);
      const acum = largoAcumulado(r.puntos);
      const total = acum[acum.length - 1];
      const cada = 95;
      for (let dd = cada; dd < total; dd += cada) {
        const q = enDistancia(r.puntos, acum, dd);
        trozos.push(`<line class="pilona" x1="${(q.x - q.dy * 5).toFixed(1)}" y1="${(q.y + q.dx * 5).toFixed(1)}" x2="${(q.x + q.dy * 5).toFixed(1)}" y2="${(q.y - q.dx * 5).toFixed(1)}" stroke-width="1.6"/>`);
      }
      for (const p of [r.puntos[0], r.puntos[r.puntos.length - 1]]) {
        trozos.push(`<circle class="estacion" cx="${p[0]}" cy="${p[1]}" r="5"/>`);
      }
    }

    // Cimas y cotas
    for (const l of m.lugares) {
      const [x, y] = l.punto;
      if (l.tipo === "cima") {
        trozos.push(`<path class="cima" d="M${x} ${y - 13}L${x + 11} ${y + 7}L${x - 11} ${y + 7}Z"/>`);
        trozos.push(`<text class="etiqueta" x="${x + 17}" y="${y + 9}">${l.nombre}</text>`);
        trozos.push(`<text class="etiqueta etiqueta--cota" x="${x + 17}" y="${y + 38}">${l.ele} m</text>`);
      } else {
        trozos.push(`<circle class="estacion" cx="${x}" cy="${y}" r="8"/>`);
        trozos.push(`<text class="etiqueta" x="${x + 16}" y="${y + 10}">${l.nombre}</text>`);
      }
    }

    svg.innerHTML = trozos.join("");
  }

  // ------------------------------------------------------------- capa animada
  const movimiento = { sillas: [], esquiadores: [], remontes: [], pistas: [] };

  function preparaMovimiento() {
    const m = estado.mapa;
    movimiento.remontes = m.remontes.map((r) => ({ puntos: r.puntos, acum: largoAcumulado(r.puntos) }));
    // Solo pistas con recorrido suficiente: en las de 20 m un esquiador no se ve bajar
    movimiento.pistas = m.pistas
      .map((p) => ({ puntos: p.puntos, acum: largoAcumulado(p.puntos), color: COLOR_PISTA[p.dificultad] || "#8a8278" }))
      .filter((p) => p.acum[p.acum.length - 1] > 220);
    reparteMoviles();
  }

  /** Cuántas sillas y esquiadores, según el estado real (o la simulación). */
  function reparteMoviles() {
    const activo = estado.simulando || (estado.ocupacion && estado.ocupacion.temporada);
    movimiento.sillas = [];
    movimiento.esquiadores = [];
    if (!activo) return;

    movimiento.remontes.forEach((r, i) => {
      const total = r.acum[r.acum.length - 1];
      const n = Math.max(3, Math.round(total / 130));
      for (let k = 0; k < n; k++) {
        movimiento.sillas.push({ r: i, d: (total * k) / n, v: 16 + (i % 3) * 2, lado: 1 });
        movimiento.sillas.push({ r: i, d: (total * (k + 0.5)) / n, v: 16 + (i % 3) * 2, lado: -1 });
      }
    });

    // Densidad por zona: en simulación, un sábado de temporada; si hubiera
    // lectura real de webcams validada, saldría de ahí.
    const porPista = estado.simulando ? 2.2 : 1.0;
    movimiento.pistas.forEach((p, i) => {
      const n = Math.round(porPista * (0.4 + ((i * 37) % 100) / 100) * 1.6);
      for (let k = 0; k < n; k++) {
        movimiento.esquiadores.push({
          p: i,
          d: Math.random() * p.acum[p.acum.length - 1],
          v: 42 + Math.random() * 38,
          lado: (Math.random() - 0.5) * 5,
        });
      }
    });
  }

  // Movimiento ambiental: no necesita 60 fps. A 30 se ve igual de bien y se
  // reduce a la mitad el trabajo de composición, que es lo que cuesta aquí
  // (medido: borrar el lienzo y pintar 300 formas son 0,08 ms; el resto del
  // fotograma se va en componer la capa sobre el mapa).
  const MS_POR_FOTOGRAMA = 1000 / 30;

  function bucle(ts) {
    if (!estado.animando) return;
    if (ts - (bucle.pintado || 0) < MS_POR_FOTOGRAMA) {
      requestAnimationFrame(bucle);
      return;
    }
    bucle.pintado = ts;
    const c = $("anim");
    const ctx = c.getContext("2d");
    const m = estado.mapa;
    const k = c.width / m.ancho;           // píxeles de pantalla por píxel de mapa
    const dt = Math.min(0.05, (ts - (bucle.ultimo || ts)) / 1000);
    bucle.ultimo = ts;

    ctx.clearRect(0, 0, c.width, c.height);

    // Sillas
    ctx.fillStyle = "#16293b";
    ctx.beginPath();
    const rs = 2.6 * k;
    for (const s of movimiento.sillas) {
      const r = movimiento.remontes[s.r];
      const tot = r.acum[r.acum.length - 1];
      s.d = (s.d + s.v * dt * s.lado + tot) % tot;
      const q = enDistancia(r.puntos, r.acum, s.d);
      ctx.rect((q.x - q.dy * 2.6 * s.lado) * k - rs, (q.y + q.dx * 2.6 * s.lado) * k - rs, rs * 2, rs * 2);
    }
    ctx.fill();

    // Esquiadores: se calculan todas las posiciones y luego se pintan
    // agrupadas por color. Un `fill` por color en vez de dos por esquiador.
    const porColor = new Map();
    const r1 = 3.4 * k, r2 = 2.2 * k;
    for (const e of movimiento.esquiadores) {
      const p = movimiento.pistas[e.p];
      const total = p.acum[p.acum.length - 1];
      e.d += e.v * dt;
      if (e.d > total) e.d -= total;
      const q = enDistancia(p.puntos, p.acum, e.d);
      const x = (q.x - q.dy * e.lado) * k;
      const y = (q.y + q.dx * e.lado) * k;
      let lista = porColor.get(p.color);
      if (!lista) { lista = []; porColor.set(p.color, lista); }
      lista.push(x, y);
    }
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    for (const lista of porColor.values()) {
      for (let i = 0; i < lista.length; i += 2) {
        ctx.rect(lista[i] - r1, lista[i + 1] - r1, r1 * 2, r1 * 2);
      }
    }
    ctx.fill();
    for (const [color, lista] of porColor) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < lista.length; i += 2) {
        ctx.rect(lista[i] - r2, lista[i + 1] - r2, r2 * 2, r2 * 2);
      }
      ctx.fill();
    }

    requestAnimationFrame(bucle);
  }

  function ajustaLienzo() {
    const c = $("anim");
    const caja = $("escena").getBoundingClientRect();
    // Puntos pequeños en movimiento: la nitidez extra de dpr 2 no se aprecia
    // y cuadruplica los píxeles que hay que borrar en cada fotograma.
    const dpr = 1;  // ver nota en bucle(): el coste está en componer la capa
    c.width = Math.round(caja.width * dpr);
    c.height = Math.round(caja.height * dpr);
    c.style.width = caja.width + "px";
    c.style.height = caja.height + "px";
  }

  function arranca() {
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hayMoviles = movimiento.sillas.length || movimiento.esquiadores.length;
    if (quieto || !hayMoviles) {
      estado.animando = false;
      const c = $("anim");
      c.getContext("2d").clearRect(0, 0, c.width, c.height);
      return;
    }
    if (estado.animando) return;
    estado.animando = true;
    bucle.ultimo = 0;
    requestAnimationFrame(bucle);
  }

  // --------------------------------------------------------------- contenido
  function pintaPanel() {
    const oc = estado.ocupacion, me = estado.meteo;
    const temporada = oc && oc.temporada;
    const enMarcha = temporada || estado.simulando;

    const badge = $("estado");
    badge.hidden = false;
    badge.className = "lp-estado" + (enMarcha ? " lp-estado--abierta" : "");
    badge.innerHTML = `<i></i>${estado.simulando ? "Simulación" : temporada ? "Estación en marcha" : "Fuera de temporada"}`;

    $("entrada").textContent = temporada
      ? "Nieve, viento y afluencia sobre el relieve real de la estación."
      : `Las webcams de la estación ven un ${oc ? oc.nieve_media_pct : "—"} % de nieve: todavía no hay temporada. El mapa muestra el terreno real y las pistas; la afluencia aparecerá cuando abra.`;

    // cifras de un vistazo
    const sector = me && me.sectores ? me.sectores["Baqueira"] : null;
    const cota = sector ? sector.cotas["1800"] : null;
    const cifras = [
      { etq: "Nieve en webcams", val: oc ? oc.nieve_media_pct : "—", uni: "%", nota: "media de 5 cámaras" },
      { etq: "Temperatura 1.800 m", val: cota ? cota.temp_c.toFixed(1) : "—", uni: "°", nota: "modelo ajustado a cota" },
      { etq: "Viento", val: cota ? Math.round(cota.viento_kmh) : "—", uni: " km/h", nota: cota ? "rachas " + Math.round(cota.rachas_kmh) : "" },
      { etq: "Remontes", val: estado.mapa.remontes.length, uni: "", nota: enMarcha ? "en servicio" : "cerrados" },
    ];
    $("cifras").innerHTML = cifras.map((c) => `
      <div class="lp-cifra">
        <div class="lp-cifra__etq">${c.etq}</div>
        <div class="lp-cifra__val">${c.val}<small>${c.uni}</small></div>
        <div class="lp-cifra__nota">${c.nota}</div>
      </div>`).join("");

    // zonas
    const zonas = oc ? Object.entries(oc.zonas) : [];
    $("zonas").innerHTML = zonas.map(([nombre, z]) => {
      const nivel = z.nivel;
      const texto = nivel === null
        ? `${z.nieve_pct} % de nieve · sin afluencia que medir`
        : ["tranquila", "con gente", "concurrida", "llena"][nivel];
      const ancho = nivel === null ? Math.min(100, z.nieve_pct * 4) : (nivel + 1) * 25;
      return `<div class="lp-zona">
          <span class="lp-zona__nombre">${nombre}</span>
          <span class="lp-zona__dato">${texto}</span>
          <span class="lp-zona__barra"><i style="width:${ancho}%"></i></span>
        </div>`;
    }).join("");

    $("pie").innerHTML =
      `Relieve: Modelo Digital del Terreno MDT05 (5 m) del Instituto Geográfico Nacional. ` +
      `Pistas y remontes: OpenStreetMap. Previsión: Open-Meteo. Afluencia: webcams de la estación. ` +
      `<strong>La afluencia es una estimación sin calibrar</strong>: se validará contra conteos reales cuando abra la estación.`;
  }

  function cambiaSimulacion() {
    estado.simulando = !estado.simulando;
    const b = $("btnSimular");
    b.dataset.activo = estado.simulando ? "si" : "no";
    b.textContent = estado.simulando ? "Volver al estado real" : "Ver un día de temporada";
    pintaPanel();
    if (estado.simulando) {
      $("entrada").textContent = "Simulación de un sábado de temporada: remontes en marcha y esquiadores bajando. La afluencia no es un dato real.";
    }
    reparteMoviles();
    arranca();
  }

  // ------------------------------------------------------------------ inicio
  async function iniciar() {
    $("logo").innerHTML = logo(30);
    const carga = (f) => fetch(f, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    const [mapa, ocupacion, meteo] = await Promise.all([
      carga("datos/landing_mapa.json"),
      carga("datos/ocupacion.json"),
      carga("data.json"),
    ]);
    if (!mapa) { $("entrada").textContent = "No se pudo cargar el mapa."; return; }
    estado.mapa = mapa; estado.ocupacion = ocupacion; estado.meteo = meteo;

    pintaSVG();
    preparaMovimiento();
    pintaPanel();
    ajustaLienzo();
    arranca();

    $("btnSimular").addEventListener("click", cambiaSimulacion);
    let t;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => { ajustaLienzo(); }, 150);
    });
    // Sin gastar fotogramas con la pestaña en segundo plano
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { estado.animando = false; } else { arranca(); }
    });
  }

  iniciar();
})();
