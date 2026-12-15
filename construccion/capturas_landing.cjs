/* COTA · capturas de las demostraciones de la landing (web/mundo/eleccion.js).
 *
 * Recorre la web publicada como lo haría alguien y guarda cada estado con el
 * mismo recorte, en webp, junto con el punto donde se pulsa para llegar al
 * siguiente (en % del recorte: `en` y `m` de los `puntos` en FUNCIONES).
 *
 *   node construccion/capturas_landing.cjs <carpeta de salida> [movil|escritorio]
 *
 * movil:      las 13 pantallas a 390 px, 780 × 1.120 (`…-m.webp`)
 * escritorio: «Por cota» (1.600 × 922; hacerlas de día: de noche la montaña
 *             no se ve) y «14 días» (1.600 × 742). Con `dias` como tercer
 *             argumento, sólo estas últimas. Las de plan y travesía son del
 *             2026-12-14, recortadas a 880 y 910 px de alto.
 * El borde de abajo se ve entero en la landing: elegir dónde corta.
 *
 * Playwright no está en el worktree: NODE_PATH=<repo>/node_modules.
 */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SAL = process.argv[2], QUE = process.argv[3] || 'movil';
const WEB = process.env.COTA_WEB || 'https://cotameteo.es';
const ALTO = 560, espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(SAL, { recursive: true });
  const nav = await chromium.launch();
  const lienzo = await (await nav.newContext()).newPage();
  const webp = async (png, nombre, w, h) => {
    const b64 = await lienzo.evaluate(async ([d, w, h]) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + d; await im.decode();
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h);
      return c.toDataURL('image/webp', .8).split(',')[1];
    }, [png.toString('base64'), w, h]);
    fs.writeFileSync(path.join(SAL, nombre), Buffer.from(b64, 'base64'));
    console.log(nombre, Math.round(b64.length * .75 / 1024) + ' KB');
  };
  const movil = QUE === 'movil';
  const ctx = await nav.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', deviceScaleFactor: 2,
    ...(movil ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 1000 } }) });
  await ctx.route(/googlesyndication|fundingchoices|doubleclick/, r => r.abort());
  const p = await ctx.newPage();
  // Sin cabecera fija: taparía el recorte.
  const abre = async u => {
    await p.goto(WEB + u, { waitUntil: 'networkidle' }).catch(() => {});
    await p.addStyleTag({ content: '.mu-cabecera{position:static!important} section{content-visibility:visible!important} html{scroll-behavior:auto!important}' });
    await espera(3000);
  };
  let y0 = 0;
  const w = movil ? 390 : 1440; let h = movil ? ALTO : 830;
  /** Coloca el recorte con su borde de arriba en `y` (de la página). */
  const encuadra = async y => { await p.evaluate(v => scrollTo(0, v), y); await espera(700); y0 = y - await p.evaluate(() => scrollY); };
  const arriba = (sel, d = 0) => p.evaluate(([s, d]) => document.querySelector(s).getBoundingClientRect().top + scrollY + d, [sel, d]);
  const foto = async n => webp(await p.screenshot({ clip: { x: 0, y: y0, width: w, height: h } }), `${n}${movil ? '-m' : ''}.webp`, movil ? 780 : 1600, movil ? 1120 : Math.round(h / 1440 * 1600));
  const toque = async (loc, n) => { const b = await loc.boundingBox(); console.log(`  toque → ${n}: [${((b.x + b.width / 2) / w * 100).toFixed(1)}, ${((b.y + b.height / 2 - y0) / h * 100).toFixed(1)}]`); };

  // Por cota
  if (process.argv[4] !== 'dias') {
  await abre('/');
  const encuadreCota = async () => encuadra(movil ? await arriba('.mu-barra', 74 - ALTO) : await arriba('#hero'));
  await encuadreCota(); await foto('cotas-0');
  const man = p.locator('#segTiempo button', { hasText: 'Mañana' });
  await toque(man, 'cotas-1'); await man.click(); await espera(1500); await encuadreCota(); await foto('cotas-1');
  console.log('  momento:', await p.textContent('#cuandoTit'));
  const beret = p.locator(movil ? '#chipsSector button[data-sector="beret"]' : '#resumenes button[data-sector="beret"]');
  await toque(beret, 'cotas-2'); await beret.click(); await espera(2500);
  await encuadra(await arriba('#panelSector', movil ? 0 : 15)); await foto('cotas-2');
  console.log('  panel:', (await p.textContent('#panelSector')).replace(/\s+/g, ' ').slice(0, 200));
  }

  // 14 días
  if (!movil) h = 668;
  await abre('/');
  const bot = t => p.locator('#prevision button', { hasText: t }).first();
  await bot('Beret').click(); await bot('Media').click(); await espera(600);
  const encuadreDias = async () => encuadra(!movil ? await p.evaluate(() => [...document.querySelectorAll('#prevision button')].find(b => /Por tramos/.test(b.textContent)).getBoundingClientRect().top + scrollY - 116) : await p.evaluate(() => [...document.querySelectorAll('#prevision button')].find(b => /Por tramos/.test(b.textContent)).getBoundingClientRect().top + scrollY - 12));
  await encuadreDias(); await foto('dias-0');
  await toque(bot('Alta'), 'dias-1'); await bot('Alta').click(); await espera(900); await encuadreDias(); await foto('dias-1');
  await toque(bot('Hora a hora'), 'dias-2'); await bot('Hora a hora').click(); await espera(1200); await encuadreDias(); await foto('dias-2');

  if (!movil) { await nav.close(); return; }

  // Plan del día
  await abre('/plan.html?estacion=grandvalira');
  const encuadrePlan = async () => encuadra(await arriba('main', 0));
  const cambiar = p.locator('main button', { hasText: 'Cambiar' }).first();
  await encuadrePlan(); await foto('plan-0'); await toque(cambiar, 'plan-1');
  await cambiar.click(); await espera(500);
  await p.locator('main button, main label', { hasText: 'Avanzado' }).first().click(); await espera(5000);
  const listo = p.locator('main button', { hasText: 'Ocultar' }).first();
  if (await listo.count()) { await listo.click(); await espera(800); }
  await encuadrePlan(); await foto('plan-1');
  const pb = p.locator('main button', { hasText: 'Plan B' }).first();
  await toque(pb, 'plan-2'); await pb.click(); await espera(2500); await encuadrePlan(); await foto('plan-2');

  // Travesía
  await abre('/planifica.html?estacion=baqueira-beret'); await espera(3000);
  const encuadreMapa = async () => encuadra(await p.evaluate(() => { const c = document.querySelector('canvas.maplibregl-canvas') || document.querySelector('main canvas'); return c.getBoundingClientRect().top + scrollY - 8; }));
  await encuadreMapa(); await foto('travesia-0');
  await p.locator('main button', { hasText: 'Baños de Tredos' }).first().click(); await espera(4000); await encuadreMapa(); await foto('travesia-1');
  // El tramo, por la lista: en el mapa la marca queda bajo la atribución.
  await p.locator('main button:not(.maplibregl-marker)', { hasText: '+968 m' }).first().click();
  await espera(4500); await encuadreMapa(); await foto('travesia-2');
  console.log('  ruta:', (await p.evaluate(() => document.querySelector('main').innerText)).match(/Tu recorrido[\s\S]{0,200}/)?.[0].replace(/\s+/g, ' '));
  const mapa = p.locator('main button', { hasText: /^\s*Mapa\s*$/ }).first();
  await toque(mapa, 'travesia-3'); await mapa.click(); await espera(4500); await encuadreMapa(); await foto('travesia-3');
  await nav.close();
})();
