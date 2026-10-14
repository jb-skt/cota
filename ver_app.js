const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const errores = [];
  // ESCRITORIO
  const c1 = await b.newContext({viewport:{width:1440,height:950},deviceScaleFactor:2});
  const p1 = await c1.newPage();
  p1.on("pageerror", e => errores.push("escritorio: "+e.message));
  p1.on("console", m => { if(m.type()==="error") errores.push("escritorio consola: "+m.text()); });
  await p1.goto("http://localhost:8420/index.html",{waitUntil:"networkidle"});
  await p1.waitForTimeout(800);
  await p1.screenshot({path:"capturas/app_escritorio_inicio.png"});
  await p1.evaluate(()=>chooseScreen("map"));
  await p1.waitForFunction(()=>typeof MapaCOTAN!=="undefined"&&MapaCOTAN.estaListo(),null,{timeout:45000});
  await p1.waitForTimeout(2500);
  await p1.screenshot({path:"capturas/app_escritorio_mapa.png",timeout:120000,animations:"disabled"});
  // MOVIL
  const c2 = await b.newContext({viewport:{width:402,height:874},deviceScaleFactor:3,isMobile:true,hasTouch:true});
  const p2 = await c2.newPage();
  p2.on("pageerror", e => errores.push("movil: "+e.message));
  await p2.goto("http://localhost:8420/index.html",{waitUntil:"networkidle"});
  await p2.waitForTimeout(800);
  await p2.screenshot({path:"capturas/app_movil_inicio.png"});
  await p2.evaluate(()=>chooseScreen("map"));
  await p2.waitForFunction(()=>typeof MapaCOTAN!=="undefined"&&MapaCOTAN.estaListo(),null,{timeout:45000});
  await p2.waitForTimeout(2500);
  await p2.screenshot({path:"capturas/app_movil_mapa.png",timeout:120000,animations:"disabled"});
  // las 7 pantallas sin romperse
  for (const k of ["home","alt","forecast","map","compare","window","alerts"]) {
    await p2.evaluate(s=>chooseScreen(s),k); await p2.waitForTimeout(300);
  }
  console.log(errores.length? "ERRORES:\n"+errores.slice(0,5).join("\n") : "sin errores de JavaScript");
  await b.close();
})();
