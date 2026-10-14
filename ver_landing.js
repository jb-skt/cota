const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const errores = [];
  for (const [nombre, vp, movil] of [["escritorio",{width:1500,height:950},false],["movil",{width:402,height:874},true]]) {
    const ctx = await b.newContext({viewport:vp, deviceScaleFactor:2, isMobile:movil, hasTouch:movil});
    const p = await ctx.newPage();
    p.on("pageerror", e => errores.push(nombre+": "+e.message));
    p.on("console", m => { if (m.type()==="error") errores.push(nombre+" consola: "+m.text()); });
    await p.goto("http://localhost:8420/landing.html", {waitUntil:"networkidle"});
    await p.waitForTimeout(2500);
    const info = await p.evaluate(() => ({
      pistas: document.querySelectorAll('#svg .pista').length,
      remontes: document.querySelectorAll('#svg .remonte').length,
      etiquetas: document.querySelectorAll('#svg .etiqueta').length,
      canvas: (() => { const c=document.getElementById('anim'); return [c.width,c.height]; })(),
    }));
    if (nombre === "escritorio") console.log("SVG:", JSON.stringify(info));
    await p.screenshot({path:`capturas/landing_${nombre}.png`, timeout:120000, animations:"disabled"});
    // modo simulación
    await p.click("#btnSimular"); await p.waitForTimeout(1800);
    await p.screenshot({path:`capturas/landing_${nombre}_temporada.png`, timeout:120000, animations:"disabled"});
    await ctx.close();
  }
  console.log(errores.length ? "ERRORES:\n"+errores.slice(0,5).join("\n") : "sin errores de JavaScript");
  await b.close();
})();
