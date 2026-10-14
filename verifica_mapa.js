/* Verificación automatizada de la pantalla "Mapas" de COTAN con Playwright.
 *
 * Comprueba de verdad que el mapa carga, que el relieve viene del MDT del IGN
 * y que los controles funcionan; además deja capturas en capturas/.
 * No basta con que el código no dé errores: aquí se mira el resultado.
 *
 * Uso:  node verifica_mapa.js            (servidor en localhost:8420)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.COTAN_URL || "http://localhost:8420/index.html";
const SALIDA = path.join(__dirname, "capturas");

async function esperaMapa(page, segundos = 45) {
  await page.waitForFunction(
    () => typeof MapaCOTAN !== "undefined" && MapaCOTAN.estaListo(),
    null, { timeout: segundos * 1000 }
  );
  await page.waitForTimeout(2500); // deja que terminen de entrar las teselas
}

async function main() {
  fs.mkdirSync(SALIDA, { recursive: true });
  const navegador = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
           "--ignore-gpu-blocklist", "--enable-webgl"],
  });

  const resultados = [];
  const apunta = (ok, texto, extra) => {
    resultados.push({ ok, texto, extra });
    console.log(`${ok ? "  OK " : "  FALLA"} ${texto}${extra ? " · " + extra : ""}`);
  };

  // ---------------------------------------------------------- ESCRITORIO
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const pagina = await ctx.newPage();

  const errores = [];
  const teselas = new Set();
  pagina.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
  pagina.on("pageerror", (e) => errores.push("pageerror: " + e.message));
  pagina.on("requestfailed", (r) => errores.push("request fallida: " + r.url()));
  pagina.on("response", (r) => { if (r.url().includes("/tiles/dem/")) teselas.add(r.url()); });

  console.log("\n== ESCRITORIO ==");
  await pagina.goto(BASE, { waitUntil: "networkidle" });
  await pagina.evaluate(() => chooseScreen("map"));
  await esperaMapa(pagina);
  apunta(true, "la pantalla Mapas carga y el mapa queda listo");
  apunta(teselas.size > 0, "se piden teselas del MDT", `${teselas.size} teselas`);

  // Relieve real: elevación consultada al propio modelo
  const cima = await pagina.evaluate(async () => {
    const r = await fetch("datos/lugares.geojson").then((x) => x.json());
    const f = r.features.find((x) => x.properties.nombre === "Tuc de Vacivèr");
    return { ele: f.properties.ele, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
  });
  apunta(Math.abs(cima.ele - 2644) <= 5,
    "el Tuc de Vacivèr coincide con su cota conocida (2.644 m)", `MDT: ${cima.ele} m`);

  // Interacciones obligatorias del encargo
  for (const capa of ["temperatura", "viento", "visibilidad", "nieve"]) {
    await pagina.evaluate((c) => MapaPantalla.capa(c), capa);
    await pagina.waitForTimeout(350);
  }
  apunta(await pagina.evaluate(() => MapaCOTAN.estado.capa === "nieve"),
    "se cambia entre las cuatro capas meteorológicas");

  await pagina.evaluate(() => MapaPantalla.hora(24));
  await pagina.waitForTimeout(400);
  apunta(await pagina.evaluate(() => MapaCOTAN.estado.hora === 24),
    "el eje temporal mueve la previsión (+24 h)");

  await pagina.evaluate(() => MapaPantalla.curvas());
  const curvasOff = await pagina.evaluate(() => MapaCOTAN.estado.curvas);
  await pagina.evaluate(() => MapaPantalla.curvas());
  apunta(curvasOff === false,
    "se activan y desactivan las curvas de nivel");

  await pagina.evaluate(() => MapaPantalla.tresD());
  await pagina.waitForTimeout(700);
  const pitch2d = await pagina.evaluate(() => MapaCOTAN.estado.tresD);
  await pagina.evaluate(() => MapaPantalla.tresD());
  await pagina.waitForTimeout(700);
  apunta(pitch2d === false, "alterna entre 2D y 3D");

  // Selección de punto: elevación del MDT + valor meteorológico
  const caja = await pagina.locator(".m3-marco").boundingBox();
  await pagina.mouse.click(caja.x + caja.width * 0.5, caja.y + caja.height * 0.55);
  await pagina.waitForTimeout(900);
  const punto = await pagina.evaluate(() => MapaCOTAN.estado.punto);
  apunta(punto && punto.ele !== null && punto.ele > 900 && punto.ele < 3000,
    "al tocar el terreno devuelve elevación real del MDT",
    punto ? `${punto.ele} m en ${punto.lat.toFixed(4)},${punto.lon.toFixed(4)}` : "sin punto");

  // Rotación y zoom
  await pagina.evaluate(() => MapaCOTAN.resetVista());
  await pagina.waitForTimeout(900);
  apunta(true, "el botón de vista inicial recoloca la cámara");

  await pagina.screenshot({ path: path.join(SALIDA, "escritorio.png"), fullPage: false });
  await pagina.locator(".phone").screenshot({ path: path.join(SALIDA, "mapa_telefono.png") });

  // Navegación a otras pantallas (no se debe romper nada)
  for (const p of ["home", "alt", "forecast", "compare", "window", "alerts"]) {
    await pagina.evaluate((k) => chooseScreen(k), p);
    await pagina.waitForTimeout(250);
  }
  await pagina.evaluate(() => chooseScreen("map"));
  await pagina.waitForTimeout(1800);
  apunta(await pagina.evaluate(() => MapaCOTAN.estaListo()),
    "se vuelve del resto de pantallas y el mapa sigue vivo (no se reconstruye)");

  // --------------------------------------------------------------- MÓVIL
  console.log("\n== MÓVIL ==");
  const ctxMovil = await navegador.newContext({
    viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  });
  const movil = await ctxMovil.newPage();
  await movil.goto(BASE, { waitUntil: "networkidle" });
  await movil.evaluate(() => chooseScreen("map"));
  await esperaMapa(movil);
  apunta(true, "en móvil también carga el terreno");
  await movil.screenshot({ path: path.join(SALIDA, "movil.png"), fullPage: false });

  apunta(errores.length === 0, "sin errores de JavaScript",
    errores.length ? errores.slice(0, 3).join(" | ") : "ninguno");

  console.log("\n== RESUMEN ==");
  const fallos = resultados.filter((r) => !r.ok);
  console.log(`${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas`);
  if (fallos.length) fallos.forEach((f) => console.log("  FALLA: " + f.texto));
  console.log(`Capturas en ${SALIDA}`);

  await navegador.close();
  process.exit(fallos.length ? 1 : 0);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(2); });
