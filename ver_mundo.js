/* Pruebas visuales y funcionales de la portada COTAN.
 *
 * No se da por buena la portada porque "compile". Esto la abre de verdad,
 * recorre los cinco escenarios, comprueba invariantes que tienen que
 * cumplirse sí o sí, mide el ritmo de la animación y deja capturas.
 *
 * Uso:  node ver_mundo.js            (con el servidor en :8420)
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.env.URL || 'http://localhost:8420/';
// Los escenarios inventados viven en el laboratorio, no en la portada.
const LAB = URL.replace(/\/?(\?.*)?$/, '/lab.html');
const SALIDA = path.join(__dirname, 'capturas', 'mundo');
// Las 14 atmósferas de referencia del libro de marca, más la previsión real.
const ESCENARIOS = ['despejado', 'intervalos', 'cubierto', 'nieblaBaja',
                    'nieblaDensa', 'lluvia', 'nevada', 'temporal', 'atardecer',
                    'noche', 'nocheNubosa', 'nocheNieve', 'lluviaNieve', 'solNiebla'];

const fallos = [];
const avisos = [];
const ok = m => console.log(`  ok   ${m}`);
const mal = (m) => { fallos.push(m); console.log(`  FALLO ${m}`); };
const aviso = (m) => { avisos.push(m); console.log(`  aviso ${m}`); };

/** Abre una pantalla del armazón (#ahora, #hoy, #ruta, #prevision; 'mapa'
 *  para ninguna), como lo hacen las pestañas. */
async function pantalla(pagina, id) {
  await pagina.evaluate(h => { location.hash = h; }, id);
  await pagina.waitForTimeout(450);
}

async function escenario(pagina, id) {
  await pagina.evaluate(v => {
    const b = document.querySelector(`#segEscenario button[data-v="${v}"]`);
    if (b) b.click();
  }, id);
  await pagina.waitForTimeout(650);
}

/** Estado derivado tal y como lo ve la aplicación, para comprobar que el
 *  dibujo y los resúmenes del hero no se contradicen. */
async function estado(pagina) {
  return pagina.evaluate(async () => {
    const meteo = await import('./mundo/meteo.js');
    const datos = await import('./mundo/datos.js');
    const pano = await fetch('datos/panorama.json').then(r => r.json());
    const sel = document.querySelector('#segEscenario button[aria-pressed="true"]');
    const id = sel ? sel.dataset.v : 'real';
    let doc;
    if (id === 'real') doc = await fetch('datos/prevision.json').then(r => r.json());
    else doc = datos.escenarios(pano).find(e => e.id === id);
    const i = id === 'real' ? datos.indiceDeHora(doc, new Date()) : 0;
    const est = meteo.normaliza(doc, i);
    const luz = meteo.luzDe(est, new Date(doc.horas[i]));
    return {
      origen: est.origen, hora: doc.horas[i],
      esNoche: luz.esNoche, directa: +luz.directa.toFixed(3),
      solAlt: +luz.sol.altitud.toFixed(1), solAz: +luz.sol.azimut.toFixed(1),
      sectores: Object.fromEntries(Object.entries(est.sectores).map(([k, s]) => [k, {
        titular: s.titular,
        capaBaja: s.capaBaja,
        niebla: s.niebla,
        cotaNieve: s.cotaNieve,
        cotas: Object.fromEntries(['alta', 'media', 'baja'].map(n => [n, {
          m: s.cotas[n].m, t: s.cotas[n].temperatura,
          enNube: s.cotas[n].enNube, precip: s.cotas[n].tipoPrecip,
          vis: s.cotas[n].visibilidad,
        }])),
      }])),
    };
  });
}

(async () => {
  fs.mkdirSync(SALIDA, { recursive: true });
  const navegador = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const contexto = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  pagina.on('pageerror', e => errores.push(String(e)));

  const t0 = Date.now();
  // Escenarios y editor: en el laboratorio (lab.html), nunca en la portada.
  await pagina.goto(LAB, { waitUntil: 'networkidle' });
  await pagina.waitForFunction(
    () => [...document.querySelectorAll('.mu-lamina')].some(i => i.complete && i.naturalWidth > 600),
    null, { timeout: 25000 });
  console.log(`\nCarga hasta relieve dibujado: ${Date.now() - t0} ms`);

  console.log('\n1. Geometría');
  const geo = await pagina.evaluate(async () => {
    const p = await fetch('datos/panorama.json').then(r => r.json());
    return {
      ancho: p.ancho, alto: p.alto,
      sectores: p.sectores.map(s => ({ id: s.id, cx: s.cx })),
      remontes: p.remontes.length, pistas: p.pistas.length,
      cimas: p.lugares.filter(l => l.tipo === 'cima').map(l => [l.nombre, l.ele]),
      proy: p.proyeccion.tipo,
    };
  });
  const orden = geo.sectores.sort((a, b) => a.cx - b.cx).map(s => s.id);
  if (orden[0] === 'beret') ok('Beret es el sector más a la izquierda');
  else mal(`el primer sector por la izquierda es ${orden[0]}, no Beret`);
  if (orden[orden.length - 1] === 'bonaigua') ok('Bonaigua es el más a la derecha');
  else mal(`el último sector es ${orden[orden.length - 1]}, no Bonaigua`);
  console.log(`       orden en pantalla: ${orden.join(' · ')}`);
  if (/paralela/.test(geo.proy)) ok('proyección oblicua paralela, sin perspectiva');
  console.log(`       ${geo.remontes} remontes y ${geo.pistas} pistas proyectados`);
  for (const [n, e] of geo.cimas) console.log(`       ${n}: ${e} m`);

  console.log('\n2. Relieve dibujado');
  // Se mide con luz de día: de noche el contraste es legítimamente menor y
  // medirlo ahí no dice nada sobre si el sombreado funciona.
  await escenario(pagina, 'nevada');
  const cob = await pagina.evaluate(() => {
    const img = [...document.querySelectorAll('.mu-lamina')]
      .find(i => i.style.opacity === '1' && i.complete);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    // Sólo la franja central: arriba y en los bordes la lámina es cielo de
    // fondo liso, y meterlo en el histograma aplana la medida.
    const y0 = Math.round(c.height * 0.38), y1 = Math.round(c.height * 0.88);
    const d = g.getImageData(0, y0, c.width, y1 - y0).data;
    const v = [];
    // Sólo el terreno: los píxeles transparentes salían como negro y hasta el
    // 2026-10-26 el hueco bajo el primer plano (un 9 % de la franja) daba por
    // sí solo 148 niveles. Medido sólo sobre terreno: 46 antes del primer
    // plano real, 47 después.
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) v.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11);
    v.sort((a, b) => a - b);
    return { pct: 100, lamina: img.src.split('/').pop(),
             p10: v[(v.length * .1) | 0], p90: v[(v.length * .9) | 0],
             w: c.width, h: c.height };
  });
  console.log(`       lámina ${cob.lamina} · ${cob.w}×${cob.h}`);
  if (cob.lamina) ok('la lámina de relieve está cargada'); else mal('no hay lámina visible');
  const rango = cob.p90 - cob.p10;
  if (rango > 40) ok(`contraste del relieve: ${rango.toFixed(0)} niveles entre p10 y p90`);
  else mal(`relieve plano: sólo ${rango.toFixed(0)} niveles de contraste`);

  console.log('\n3. Escenarios meteorológicos');
  const resumen = {};
  for (const id of ESCENARIOS) {
    await escenario(pagina, id);
    const e = await estado(pagina);
    resumen[id] = e;
    const titulares = Object.values(e.sectores).map(s => s.titular);
    console.log(`\n   · ${id} (${e.hora}) sol ${e.solAlt}° az ${e.solAz}° ` +
                `${e.esNoche ? 'NOCHE' : `directa ${e.directa}`}`);
    console.log(`     ${titulares.join(' | ')}`);

    // INVARIANTE 1: la capa de nube no puede tapar una cota que el dato da fuera de nube
    for (const [k, s] of Object.entries(e.sectores)) {
      if (!s.capaBaja) continue;
      for (const n of ['alta', 'media', 'baja']) {
        const c = s.cotas[n];
        if (!c.enNube && c.m < s.capaBaja.techo && c.m > s.capaBaja.base) {
          mal(`${id}/${k}: la capa (${s.capaBaja.base}-${s.capaBaja.techo} m) tapa la cota ${n} (${c.m} m) que el dato da despejada`);
        }
      }
    }
    // INVARIANTE 2: si hay nieve en una cota, esa cota no puede estar sobre la cota de nieve a la inversa
    for (const [k, s] of Object.entries(e.sectores)) {
      for (const n of ['alta', 'media', 'baja']) {
        const c = s.cotas[n];
        if (c.precip === 'lluvia' && s.cotaNieve != null && c.m > s.cotaNieve + 100) {
          mal(`${id}/${k}: lluvia a ${c.m} m con cota de nieve en ${s.cotaNieve} m`);
        }
      }
    }
    // INVARIANTE 3: de noche no puede haber sol
    if (e.esNoche && e.directa > 0) mal(`${id}: es de noche y la luz directa vale ${e.directa}`);

    // INVARIANTE 4: el titular del resumen del hero tiene que coincidir con lo que se dibuja
    const texto = await pagina.evaluate(() =>
      [...document.querySelectorAll('#resumenes .mu-res')].map(f => ({
        sector: f.dataset.sector,
        titular: f.querySelector('.mu-res__cond').textContent.trim(),
      })));
    if (texto.length !== 4) mal(`${id}: ${texto.length} resúmenes de sector en el hero`);
    for (const t of texto) {
      if (t.titular !== e.sectores[t.sector].titular) {
        mal(`${id}/${t.sector}: el resumen dice "${t.titular}" y el modelo "${e.sectores[t.sector].titular}"`);
      }
    }
    await pagina.screenshot({ path: path.join(SALIDA, `${id}.png`) });
  }

  // comprobaciones específicas del encargo
  console.log('\n4. Comprobaciones del encargo');
  const inv = resumen.solNiebla;
  const conSolArriba = Object.values(inv.sectores).filter(
    s => !s.cotas.alta.enNube && s.cotas.baja.enNube);
  if (conSolArriba.length) ok(`inversión: ${conSolArriba.length} sectores con la base en niebla y la cota alta despejada`);
  else mal('inversión: ningún sector reproduce "sol arriba, niebla abajo"');

  const ln = resumen.lluviaNieve;
  const parte = Object.values(ln.sectores).some(s =>
    s.cotas.alta.precip === 'nieve' && s.cotas.baja.precip === 'lluvia');
  if (parte) ok('lluvia abajo y nieve arriba en el mismo sector');
  else mal('la cota de nieve no parte la precipitación');

  const nev = resumen.nevada;
  const nevando = Object.entries(nev.sectores).filter(([, s]) =>
    ['alta', 'media', 'baja'].some(n => s.cotas[n].precip === 'nieve'));
  const despejados = Object.entries(nev.sectores).filter(([, s]) =>
    s.titular === 'Despejado' || s.titular === 'Poco nuboso');
  if (nevando.length && despejados.length) {
    ok(`nevada localizada: nieva en ${nevando.map(x => x[0]).join(', ')} y aguanta despejado ${despejados.map(x => x[0]).join(', ')}`);
  } else mal('nevada localizada: la precipitación no está localizada');

  if (resumen.noche.esNoche && resumen.noche.directa === 0) ok('noche: sin iluminación solar');
  else mal('noche: hay luz solar de noche');
  if (resumen.nocheNieve.esNoche &&
      Object.values(resumen.nocheNieve.sectores).some(s =>
        ['alta', 'media', 'baja'].some(n => s.cotas[n].precip === 'nieve'))) {
    ok('noche con nevada: combinación fuera de preset, sin luz diurna');
  } else mal('noche con nevada: no nieva o no es de noche');
  const cub = resumen.cubierto;
  if (cub.directa < 0.25) ok(`cubierto: la radiación directa cae a ${cub.directa}`);
  else mal(`cubierto: la luz directa sigue en ${cub.directa}`);

  // El sol y la luna tienen que estar EN el lienzo cuando toca verlos.
  console.log('\n4b. Sol y luna en pantalla');
  for (const [esc, quien] of [['despejado', 'sol'], ['noche', 'luna']]) {
    await escenario(pagina, esc);
    const a = await pagina.evaluate(() => window.__mundo.astroPantalla);
    if (a && a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1) {
      ok(`${esc}: ${quien} dibujado en x=${a.x.toFixed(2)} y=${a.y.toFixed(2)}`);
    } else if (esc === 'noche') {
      aviso('noche: la luna no está sobre el horizonte a esa hora, así que no se dibuja');
    } else {
      mal(`${esc}: el ${quien} cae fuera del lienzo (${JSON.stringify(a)})`);
    }
  }

  console.log('\n5. Rendimiento de la animación');
  // Dos medidas distintas, y conviene no confundirlas:
  //   coste de dibujo · lo que cuesta MI código en cada fotograma
  //   ritmo de rAF    · a qué velocidad entrega fotogramas el navegador
  // Aquí el navegador renderiza por software, sin GPU, así que el ritmo
  // depende de la carga de la máquina y no dice gran cosa. El coste de
  // dibujo sí es atribuible al código.
  await escenario(pagina, 'temporal');          // el estado más cargado
  const perf = await pagina.evaluate(() => new Promise(res => {
    const m = window.__mundo;
    let nC = 0, tC = 0, nA = 0, tA = 0;
    const oC = m._pintaCielo.bind(m), oA = m._pintaAtmosfera.bind(m);
    m._pintaCielo = ts => { const t = performance.now(); oC(ts); tC += performance.now() - t; nC++; };
    m._pintaAtmosfera = ts => { const t = performance.now(); oA(ts); tA += performance.now() - t; nA++; };
    let n = 0; const t0 = performance.now();
    const paso = () => {
      n++;
      if (performance.now() - t0 < 2500) requestAnimationFrame(paso);
      else {
        m._pintaCielo = oC; m._pintaAtmosfera = oA;
        res({ fps: n / ((performance.now() - t0) / 1000),
              dibujoMs: (tC + tA) / Math.max(1, nC),
              particulas: m.particulas.length,
              lienzo: `${m.cielo.width}x${m.cielo.height}` });
      }
    };
    requestAnimationFrame(paso);
  }));
  console.log(`       lienzos animados ${perf.lienzo}, ${perf.particulas} partículas`);
  console.log(`       coste de dibujo: ${perf.dibujoMs.toFixed(2)} ms por fotograma`);
  console.log(`       ritmo: ${perf.fps.toFixed(1)} fps (navegador de pruebas, sin GPU)`);
  if (perf.dibujoMs < 4) ok('el dibujo cabe de sobra en un fotograma de 33 ms');
  else mal(`el dibujo cuesta ${perf.dibujoMs.toFixed(1)} ms por fotograma`);
  aviso('el ritmo real sólo vale medido en una máquina con GPU');

  console.log('\n7. Transición a lo largo del día');
  // El encargo pide un vídeo de las transiciones. Aquí se deja la secuencia
  // de fotogramas: misma geografía, misma meteorología, sólo cambia la hora.
  // Sirve además para comprobar que la silueta NO se mueve.
  await pagina.evaluate(() => {
    document.querySelector('#segEscenario button[data-v="intervalos"]').click();
  });
  await pagina.waitForTimeout(500);
  await pagina.evaluate(() => document.getElementById('btnEditor').click());
  await pagina.waitForTimeout(400);
  const dirSec = path.join(SALIDA, 'transicion');
  fs.mkdirSync(dirSec, { recursive: true });
  const siluetas = [];
  for (const h of [6, 8, 10, 12, 14, 16, 18, 20, 22]) {
    await pagina.evaluate(hora => {
      const e = document.getElementById('edHora');
      e.value = String(hora);
      e.dispatchEvent(new Event('input'));
    }, h);
    await pagina.waitForTimeout(950);
    await pagina.locator('#escena').screenshot(
      { path: path.join(dirSec, `h${String(h).padStart(2, '0')}.png`) });
    siluetas.push(await pagina.evaluate(() => {
      const p = document.querySelector('.pa-cresta path');
      return p ? p.getAttribute('d').length : 0;
    }));
  }
  if (new Set(siluetas).size === 1 && siluetas[0] > 100) {
    ok(`la silueta de la montaña no cambia en las ${siluetas.length} horas`);
  } else mal('la geometría de la montaña cambia entre horas');
  console.log(`       ${siluetas.length} fotogramas en ${dirSec}`);
  await pagina.evaluate(() => document.getElementById('edReset').click());
  await pagina.waitForTimeout(400);


  console.log('\n6. Portada: el sector elegido en la hoja');
  await pagina.goto(URL, { waitUntil: 'networkidle' });
  await pagina.waitForFunction(
    () => [...document.querySelectorAll('.mu-lamina')].some(i => i.complete && i.naturalWidth > 600),
    null, { timeout: 25000 });
  await pagina.waitForTimeout(800);
  await pagina.click('#resumenes button[data-sector="baqueira"]');
  await pagina.waitForTimeout(350);
  const panel = await pagina.evaluate(() => {
    const h = document.getElementById('hojaSector');
    return { tit: document.getElementById('hojaTit')?.textContent.trim() || '',
             texto: h.textContent.replace(/\s+/g, ' ').slice(0, 160),
             inventario: document.querySelector('#panelSector .mu-lista--panel')?.textContent || '',
             nieve: [...h.querySelectorAll('dt')].some(n => /Nieve/.test(n.textContent)),
             zona: document.querySelector('#zonas [data-sector="baqueira"]')?.dataset.sel,
             demo: !!document.getElementById('segEscenario') };
  });
  if (/Baqueira/.test(panel.tit)) ok('pulsar un sector lo abre en la hoja, sin cambiar de página'); else mal(`la hoja no enseña el sector: «${panel.tit}»`);
  if (/Pistas y remontes/.test(panel.inventario) && /Ver remontes y pistas/.test(panel.inventario)) ok('la hoja lleva las pistas y remontes del sector');
  else mal('a la hoja le faltan las pistas y remontes');
  if (panel.nieve) ok('la hoja dice la nieve del sector'); else mal('a la hoja le falta la nieve');
  if (panel.zona === 'si') ok('el sector elegido queda destacado en el mapa'); else mal('el sector elegido no se destaca en el mapa');
  if (!panel.demo) ok('la portada no tiene escenarios ni editor (están en el laboratorio)'); else mal('la portada sigue teniendo el simulador');
  // Los resúmenes dicen lo mismo que el modelo para la previsión real.
  const real = await pagina.evaluate(async () => {
    const meteo = await import('./mundo/meteo.js'), datos = await import('./mundo/datos.js');
    const doc = await fetch('datos/prevision.json').then(r => r.json());
    const e = meteo.normaliza(doc, datos.indiceDeHora(doc, new Date()));
    return [...document.querySelectorAll('#resumenes .mu-res')].map(f => ({ s: f.dataset.sector,
      dice: f.querySelector('.mu-res__cond').textContent.trim(), modelo: e.sectores[f.dataset.sector].titular }));
  });
  const distintos = real.filter(x => x.dice !== x.modelo);
  if (real.length === 4 && !distintos.length) ok('real: los cuatro resúmenes dicen lo mismo que el modelo');
  else mal(`real: resúmenes distintos del modelo ${JSON.stringify(distintos)}`);
  console.log(`       ${panel.texto}`);
  await pagina.screenshot({ path: path.join(SALIDA, 'panel-sector.png') });

  console.log('\n6b. Previsión «Hora a hora»: tres días hacia atrás');
  await pantalla(pagina, 'prevision');
  const plegada = await pagina.evaluate(() => ({
    tabla: !!document.querySelector('#prevision .pv-tabla'),
    dias: document.querySelectorAll('#prevision .se-dia').length,
    boton: !!document.querySelector('#prevision button[data-tabla="1"]'),
  }));
  if (!plegada.tabla && plegada.dias >= 5 && plegada.boton) ok(`la previsión abre plegada: ${plegada.dias} días en la tira y un botón para la tabla`);
  else mal(`la previsión no abre plegada (tabla: ${plegada.tabla}, días: ${plegada.dias})`);
  const vistaPrev = async v => {
    await pagina.evaluate(x => {
      document.querySelector('#prevision button[data-tabla="1"]')?.click();
      document.querySelector(`#prevision button[data-vista="${x}"]`)?.click();
    }, v);
    await pagina.waitForTimeout(400);
  };
  await vistaPrev('horas');
  const atras = await pagina.evaluate(() => {
    const w = document.querySelector('#prevision .pv-tabla-wrap');
    const td = w?.querySelector('td.pv-ahora');
    const etq = w?.querySelector('th[scope="row"]');
    return {
      obs: w ? w.querySelectorAll('tbody tr:first-child td.pv-obs').length : 0,
      franja: w?.querySelector('.pv-tramos-fila')?.textContent.replace(/\s+/g, ' ').trim() || '',
      hueco: td && etq ? Math.round(td.getBoundingClientRect().left - w.getBoundingClientRect().left
        - etq.getBoundingClientRect().width) : null,
      botones: w ? w.querySelectorAll('td.pv-obs button').length : 0,
    };
  });
  if (!atras.obs) aviso('prevision.json no trae `observado`: sin tramo hacia atrás');
  else {
    if (atras.obs === 72) ok('72 horas hacia atrás, a la izquierda de «Ahora»');
    else mal(`hacia atrás hay ${atras.obs} columnas en vez de 72`);
    if (/Medido/.test(atras.franja) && /Previsto/.test(atras.franja)) ok(`rotulado: ${atras.franja}`);
    else mal(`el tramo pasado no está rotulado: «${atras.franja}»`);
    if (atras.hueco != null && Math.abs(atras.hueco) <= 2) ok('al abrir, la tabla enseña «Ahora» junto a los rótulos');
    else mal(`al abrir, «Ahora» queda a ${atras.hueco} px de los rótulos`);
    if (!atras.botones) ok('las horas pasadas no llevan al panorama (no hay previsión que enseñar)');
    else mal('hay horas observadas con botón de ver la montaña');
  }

  console.log('\n6b2. Ahora mismo, observado (XEMA en directo)');
  await pagina.waitForFunction(() => document.querySelector('#ahora .mu-cap__tit'), null, { timeout: 15000 }).catch(() => {});
  const ahora = await pagina.evaluate(() => {
    const s = document.querySelector('#ahora');
    return {
      obs: !!s?.querySelector('.mu-natur--obs'),
      tit: s?.querySelector('.mu-cap__tit')?.textContent || '',
      datos: s ? s.querySelectorAll('.pv-dato').length : 0,
      menu: !!document.querySelector('#vistaHoy #ahora'),
    };
  });
  if (ahora.obs && ahora.menu) ok('rotulado «Medido», dentro de Hoy'); else mal('al bloque «Ahora» le falta la píldora o no está en Hoy');
  if (ahora.datos === 4) ok(`XEMA leída: «${ahora.tit}»`);
  else if (/sin conexión|sin lecturas/.test(ahora.tit)) aviso(`sin XEMA ahora mismo, y lo dice: «${ahora.tit}»`);
  else mal(`el bloque «Ahora» no enseña datos ni dice por qué: «${ahora.tit}»`);

  console.log('\n6c. Previsión «Por tramos» y un solo sector para toda la página');
  const horas = await pagina.evaluate(() => ({
    largo: !!document.querySelector('#prevision .pv-tabla--largo'),
    ir: !!document.querySelector('#prevision .pv-ir button[data-vista="tramos"]'),
    paso: !!document.querySelector('#prevision button[data-paso]'),
  }));
  if (!horas.largo && horas.ir) ok('«Hora a hora» sin la tabla de los días 4 a 14: enlaza a «Por tramos»');
  else mal('«Hora a hora» repite los días 4 a 14 o no enlaza a «Por tramos»');
  if (horas.paso) ok('«Cada hora | Cada 3 h» sólo en la vista horaria'); else mal('falta «Cada hora | Cada 3 h» en la vista horaria');
  await vistaPrev('tramos');
  const semana = await pagina.evaluate(() => {
    const s = document.querySelector('#prevision');
    const filas = [...(s?.querySelectorAll('.se-tabla tbody tr') || [])];
    const tramos = filas[0] ? [...filas[0].querySelectorAll('td')].map(td => td.textContent.trim()) : [];
    const esquia = filas.find(f => f.querySelector('th')?.textContent.includes('Condicionante'));
    return {
      unaSeccion: !document.getElementById('semana') && !document.querySelector('.mu-nav a[href="#semana"]'),
      vistas: [...(s?.querySelectorAll('.pv-controles button[data-vista]') || [])].map(b => b.textContent.trim()),
      paso: !!s?.querySelector('button[data-paso]'),
      tramos, tira: s ? s.querySelectorAll('.se-dia').length : 0,
      chips: esquia ? esquia.querySelectorAll('.pv-chip').length : 0,
      chipsSinTexto: esquia ? [...esquia.querySelectorAll('.pv-chip')].filter(c => !c.querySelector('.mu-oculto')?.textContent).length : 0,
    };
  });
  if (semana.unaSeccion) ok('una sola sección de previsión: sin «Semana» aparte ni en el menú');
  else mal('sigue habiendo una sección «Semana» aparte');
  if (semana.vistas.join('|') === 'Por tramos|Hora a hora') ok('conmutador «Por tramos | Hora a hora»');
  else mal(`conmutador de vistas inesperado: ${semana.vistas.join(' | ')}`);
  if (!semana.paso) ok('por tramos no enseña «Cada hora | Cada 3 h»'); else mal('«Cada 3 h» en la vista por tramos');
  const deDia = semana.tramos.filter(t => t !== 'Día');
  if (deDia.length >= 15 && deDia.every(t => ['Mañ.', 'Tarde', 'Noche'].includes(t))) ok(`${deDia.length} tramos por día y ${semana.tramos.length - deDia.length} de tendencia`);
  else mal(`tramos inesperados: ${semana.tramos.slice(0, 6).join(', ')}… (${deDia.length})`);
  if (semana.tira >= 5) ok(`la tira de ${semana.tira} días sigue arriba con la tabla abierta`); else mal(`la tira tiene ${semana.tira} días`);
  if (semana.chips && !semana.chipsSinTexto) ok('«Condicionante» con icono y texto, sin semáforo');
  else mal('«Condicionante» sin texto accesible');
  // Elegir un sector en el hero cambia también la previsión, y cambiar de
  // vista conserva sector y cota.
  await pagina.evaluate(() => document.querySelector('#prevision button[data-nivel="alta"]').click());
  await pagina.waitForTimeout(300);
  await pantalla(pagina, '/hoy');
  await pagina.click('#resumenes button[data-sector="bonaigua"]');
  await pagina.waitForTimeout(400);
  await pantalla(pagina, '/prevision');
  const tit = () => pagina.evaluate(() => document.querySelector('#prevision .mu-cap__tit')?.textContent || '');
  const enTramos = await tit();
  await vistaPrev('horas');
  const enHoras = await tit();
  await vistaPrev('tramos');
  if (/^Bonaigua, a 2\.\d{3} m$/.test(enTramos)) ok(`el sector elegido en el hero manda en la previsión: «${enTramos}»`);
  else mal(`la previsión no sigue al sector elegido: «${enTramos}»`);
  if (enHoras === enTramos) ok('al cambiar de vista se conservan sector y cota');
  else mal(`al cambiar de vista cambia el punto: «${enTramos}» → «${enHoras}»`);
  const guardado = await pagina.evaluate(() => [localStorage.getItem('cota.vista.sector'), localStorage.getItem('cota.vista.cota')]);
  if (guardado.join('/') === 'bonaigua/alta') ok('sector y cota se recuerdan en el navegador');
  else mal(`sector y cota guardados: ${guardado.join('/')}`);
  // Un día de la tira abre la tabla por tramos en ese día.
  await pagina.evaluate(() => document.querySelector('#prevision button[data-tabla="0"]')?.click());
  await pagina.waitForTimeout(300);
  const diaPulsado = await pagina.evaluate(() => {
    const b = document.querySelectorAll('#prevision .se-dia')[3];
    b?.click();
    return b?.dataset.dia || null;
  });
  await pagina.waitForTimeout(400);
  const enDia = await pagina.evaluate(f => {
    const w = document.querySelector('#prevision .se-tabla')?.closest('.pv-tabla-wrap');
    const th = w?.querySelector(`th[data-fecha="${f}"]`);
    const etq = w?.querySelector('th[scope="row"]');
    if (!w || !th || !etq) return null;
    // El día tiene que quedar a la vista, a la derecha de los rótulos: justo
    // en el borde si la tabla da para desplazarse tanto (en pantalla ancha
    // casi cabe entera y se queda donde llega).
    const t = th.getBoundingClientRect(), e = etq.getBoundingClientRect(), r = w.getBoundingClientRect();
    const tope = w.scrollLeft >= w.scrollWidth - w.clientWidth - 1;
    return { izq: Math.round(t.left - e.right), cabe: t.right <= r.right + 2, tope };
  }, diaPulsado);
  if (enDia && enDia.izq >= -2 && enDia.cabe && (enDia.izq <= 2 || enDia.tope)) ok(`pulsar un día de la tira abre la tabla en ese día (${diaPulsado})`);
  else mal(`pulsar un día de la tira no lleva a ese día (${JSON.stringify(enDia)})`);

  console.log('\n6d. Una sola valoración y la nieve acumulada una vez');
  await pantalla(pagina, 'hoy');
  const unica = await pagina.evaluate(async () => {
    const doc = await fetch('datos/prevision.json').then(r => r.json());
    const filas = [...document.querySelectorAll('main tbody th[scope="row"]')].map(t => t.textContent.trim());
    const celdas = [...document.querySelectorAll('#hoy .pv-celda')];
    const textos = [...document.querySelectorAll('main .pv-dato__etq, main .pv-franja .pv-dato__etq')]
      .map(e => e.textContent.trim());
    return {
      paraEsquiar: filas.filter(f => f.startsWith('Para esquiar')).length,
      seEsquia: filas.filter(f => f.startsWith('Condicionante')).length,
      sinNieve: doc.nieve_suelo?.estado === 'sin_nieve',
      celdas: celdas.length, celdasMalas: celdas.filter(c => c.classList.contains('pv-celda--mala')).length,
      nieveAcumulada: textos.filter(t => /nieve acumulada/i.test(t)).length,
    };
  });
  if (!unica.paraEsquiar && unica.seEsquia >= 1) ok(`«Condicionante» en ${unica.seEsquia === 1 ? 'la tabla' : `${unica.seEsquia} tablas`}, ningún veredicto`);
  else mal(`valoraciones con nombres distintos: ${unica.paraEsquiar} «Para esquiar», ${unica.seEsquia} «¿Se esquía?»`);
  if (!unica.sinNieve) ok('hay nieve acumulada: la rejilla del día valora el tiempo');
  else if (unica.celdas && unica.celdas === unica.celdasMalas) ok('sin nieve acumulada, la rejilla del día no dice «Buena»');
  else mal(`sin nieve acumulada, ${unica.celdas - unica.celdasMalas} de ${unica.celdas} horas de la rejilla no son ✕`);
  if (unica.nieveAcumulada === 1) ok('la nieve acumulada sale una sola vez en la página');
  else mal(`la nieve acumulada sale ${unica.nieveAcumulada} veces`);

  console.log('\n6e. Plan del día resumido');
  await pantalla(pagina, 'ruta');
  const plan0 = await pagina.evaluate(() => ({
    linea: !!document.querySelector('#ruta .rt-linea'),
    boton: document.querySelector('#ruta button[data-completo="1"]')?.textContent.trim() || '',
  }));
  if (!plan0.linea && /Ver el plan completo/.test(plan0.boton)) ok(`el plan abre resumido: «${plan0.boton}»`);
  else mal('el plan no abre resumido');
  await pagina.evaluate(() => document.querySelector('#ruta button[data-completo="1"]')?.click());
  await pagina.waitForFunction(() => document.querySelector('#ruta .rt-linea'), null, { timeout: 15000 }).catch(() => {});
  const plan1 = await pagina.evaluate(() => ({
    linea: !!document.querySelector('#ruta .rt-linea'), mapa: !!document.querySelector('#ruta .rt-mapa'),
    plegar: !!document.querySelector('#ruta button[data-completo="0"]'),
  }));
  if (plan1.linea && plan1.mapa && plan1.plegar) ok('«Ver el plan completo» despliega etapas y mapa, y se puede plegar');
  else mal(`el plan no se despliega (etapas: ${plan1.linea}, mapa: ${plan1.mapa})`);
  await pagina.evaluate(() => document.querySelector('#ruta button[data-completo="0"]')?.click());
  await pagina.waitForTimeout(300);

  console.log('\n6f. Tres vistas, rutas y estado compartido');
  await pantalla(pagina, '/hoy');
  const nav = await pagina.evaluate(() => ({
    pest: [...document.querySelectorAll('#nav a')].map(a => a.textContent.trim()),
    modo: [...document.querySelectorAll('.mu-modo a')].map(a => a.textContent.trim()),
    estacion: document.getElementById('selEstacion').selectedOptions[0]?.textContent,
    marcada: document.querySelector('#nav a[aria-current="page"]')?.textContent.trim(),
  }));
  if (nav.pest.join(' · ') === 'Hoy · Mi plan · Previsión') ok('tres pestañas: Hoy · Mi plan · Previsión'); else mal(`pestañas: ${nav.pest.join(' · ')}`);
  if (nav.modo.join('|') === 'Estación|Travesía') ok('Travesía, en el selector de modo'); else mal(`modo: ${nav.modo.join('|')}`);
  if (nav.estacion === 'Baqueira Beret') ok('selector de estación: Baqueira Beret'); else mal(`estación: ${nav.estacion}`);
  // Las direcciones de antes siguen llevando a su sitio.
  for (const [vieja, vista] of [['hero', 'hoy'], ['mapa', 'hoy'], ['ahora', 'hoy'], ['hoy', 'hoy'], ['ruta', 'plan'], ['prevision', 'prevision']]) {
    await pantalla(pagina, vieja);
    const r = await pagina.evaluate(() => ({ v: document.getElementById('app').dataset.vista, h: location.hash }));
    if (r.v === vista && r.h === `#/${vista}`) ok(`#${vieja} → #/${vista}`); else mal(`#${vieja} lleva a ${r.v} (${r.h})`);
  }
  await pantalla(pagina, '/plan');
  await pantalla(pagina, '/prevision');
  await pagina.goBack(); await pagina.waitForTimeout(400);
  const atr = await pagina.evaluate(() => document.getElementById('app').dataset.vista);
  await pagina.goForward(); await pagina.waitForTimeout(400);
  const ade = await pagina.evaluate(() => document.getElementById('app').dataset.vista);
  if (atr === 'plan' && ade === 'prevision') ok('atrás y adelante del navegador recorren las vistas'); else mal(`atrás: ${atr}, adelante: ${ade}`);

  // Hoy: hora, cota y sector, sincronizados.
  await pantalla(pagina, '/hoy');
  const lee = () => pagina.evaluate(() => ({
    tj: document.querySelector('#decision .mu-tj__pie')?.textContent.replace(/\s+/g, ' ') || '',
    frase: document.getElementById('tjFrase')?.textContent || '',
    kick: document.querySelector('#hojaSector .mu-hs__kick')?.textContent.replace(/\s+/g, ' ') || '',
    hsel: document.querySelector('#hojaSector .mu-hs__h.is-sel')?.dataset.i || null,
    res: document.querySelector('#resumenes .mu-res__met span')?.textContent || '',
    secs: document.querySelectorAll('#decision .mu-tj__secs li').length,
    veredicto: /¿Se esquía|Se esquía bien|Buenas condiciones|Mejor sector/.test(document.getElementById('decision').textContent),
  }));
  const t0h = await lee();
  if (t0h.secs === 4 && !t0h.veredicto && /Previsto/.test(t0h.tj) && /modelo hace/.test(t0h.tj))
    ok(`«Condiciones de hoy»: «${t0h.frase}», condicionante por sector, hora y naturaleza, sin veredicto`);
  else mal(`tarjeta incompleta: ${JSON.stringify(t0h)}`);
  await pagina.click('#segTiempo button[data-v="3"]');
  await pagina.waitForTimeout(400);
  const t3h = await lee();
  if (t3h.tj !== t0h.tj && /hoy a las|mañana a las|Ahora/i.test(t3h.tj)) ok(`+3 h cambia la tarjeta: «${t3h.tj.slice(0, 60)}…»`); else mal('+3 h no cambia la tarjeta');
  const selHora = await pagina.evaluate(() => document.querySelectorAll('#selHora option').length);
  if (selHora > 24) ok(`«Otra hora»: ${selHora - 1} horas sin arrastrar nada`); else mal('«Otra hora» sin horas');
  const tarde = await pagina.evaluate(() => [...document.querySelectorAll('#segTiempo button')].map(b => b.textContent));
  if (tarde.slice(0, 3).join('|') === 'Ahora|+1 h|+3 h' && /tarde/i.test(tarde[3] || '')) ok(`selector: ${tarde.join(' · ')}`); else mal(`selector temporal: ${tarde.join(' · ')}`);
  await pagina.click(`#segCota button[data-cota="baja"]`);
  await pagina.waitForTimeout(400);
  const alta = await lee();
  if (/Cota baja/.test(alta.kick) && alta.res !== t3h.res) ok(`cota baja: hoja «${alta.kick.slice(0, 40)}…» y resúmenes a ${alta.res}`); else mal(`la cota no cambia hoja y mapa: ${JSON.stringify(alta)}`);
  await pagina.click('#segTiempo button[data-v="0"]');
  await pagina.waitForTimeout(300);
  // Lista alternativa al mapa
  await pagina.click('#btnLista');
  await pagina.waitForTimeout(300);
  const lista = await pagina.evaluate(() => ({ filas: document.querySelectorAll('#listaSectores tbody tr').length, vis: !document.getElementById('listaSectores').hidden }));
  if (lista.vis && lista.filas === 4) ok('lista de sectores alternativa al mapa'); else mal(`lista: ${JSON.stringify(lista)}`);
  await pagina.click('#listaSectores button[data-sector="beret"]');
  await pagina.waitForTimeout(300);
  if (/Beret/.test(await pagina.evaluate(() => document.getElementById('hojaTit').textContent))) ok('elegir en la lista abre el sector'); else mal('la lista no elige sector');
  await pagina.click('#btnLista');
  // Leyenda
  await pagina.click('#btnLeyenda');
  await pagina.waitForTimeout(200);
  const ley = await pagina.evaluate(() => document.getElementById('leyendaMapa').textContent);
  await pagina.keyboard.press('Escape');
  await pagina.waitForTimeout(200);
  if (/Condicionante/.test(ley) && /Medido/.test(ley) && /Sin datos/.test(ley) && await pagina.evaluate(() => document.getElementById('leyendaMapa').hidden))
    ok('leyenda accesible, con estados y naturaleza del dato; Escape la cierra'); else mal('leyenda incompleta o no se cierra');
  // Comparar sectores sin perder el mapa
  await pagina.click('#decision [data-accion="comparar"]');
  await pagina.waitForTimeout(400);
  const cmp = await pagina.evaluate(() => ({ filas: [...document.querySelectorAll('#comparar tbody th')].map(t => t.textContent),
    mapa: document.getElementById('escena').getBoundingClientRect().width > 300 }));
  if (cmp.filas.join('|') === 'Condicionante|Viento|Visibilidad|Nieve|Temperatura|Limitación principal' && cmp.mapa) ok('comparar dos sectores con el mapa a la vista');
  else mal(`comparación: ${JSON.stringify(cmp)}`);
  await pagina.selectOption('#comparar select[data-cmp="b"]', 'bonaigua');
  await pagina.waitForTimeout(300);
  if (/Bonaigua/.test(await pagina.evaluate(() => document.querySelector('#comparar thead').textContent))) ok('se elige el segundo sector'); else mal('no cambia el sector B');
  // Trazabilidad y razones: el detalle se pinta al entrar en la vista.
  await pagina.evaluate(() => document.querySelector('#hojaSector .mu-hs__exp')?.scrollIntoView({ block: 'start' }));
  await pagina.waitForFunction(() => document.querySelector('#hojaSector .mu-proc'), null, { timeout: 5000 }).catch(() => {});
  const traza = await pagina.evaluate(() => ({
    filas: document.querySelectorAll('#hojaSector .mu-proc tbody tr').length,
    tipos: [...new Set([...document.querySelectorAll('#hojaSector .mu-proc .mu-natur')].map(x => x.textContent))],
    razones: document.querySelectorAll('#hojaSector .mu-hs__razones li').length,
    viento: [...document.querySelectorAll('#hojaSector .mu-hs__mini dt')].map(d => d.textContent),
    nieve: [...document.querySelectorAll('#hojaSector .mu-hs__nieve dt')].map(d => d.textContent.trim()),
    cierre: /no una decisión de cierre/.test(document.getElementById('hojaSector').textContent),
  }));
  if (traza.filas >= 10 && traza.tipos.includes('Previsto') && traza.tipos.includes('Estimado')) ok(`procedencia de ${traza.filas} datos: ${traza.tipos.join(', ')}`); else mal(`procedencia: ${JSON.stringify(traza)}`);
  if (traza.razones >= 4) ok(`la valoración da ${traza.razones} razones`); else mal('la valoración no da sus razones');
  if (['Sostenido', 'Rachas', 'Dirección', 'Próximas horas'].every(x => traza.viento.includes(x)) && traza.cierre) ok('viento: sostenido, rachas, dirección y evolución; no es un cierre');
  else mal(`viento: ${traza.viento.join(', ')}`);
  if (traza.nieve.length === 5) ok('nieve separada en 5 conceptos con su periodo y unidad'); else mal(`nieve: ${traza.nieve.join(' | ')}`);
  await pagina.screenshot({ path: path.join(SALIDA, 'hoy-escritorio.png') });

  // Mi plan: dos alternativas y restricciones.
  await pantalla(pagina, '/plan');
  await pagina.waitForFunction(() => document.querySelectorAll('#ruta .rt-alt__b small').length === 2
    && ![...document.querySelectorAll('#ruta .rt-alt__b small')].some(s => /calculando/.test(s.textContent)), null, { timeout: 20000 }).catch(() => {});
  const plan = await pagina.evaluate(() => ({
    alt: [...document.querySelectorAll('#ruta .rt-alt__b')].map(b => b.textContent.replace(/\s+/g, ' ').trim()),
    tarjeta: !!document.querySelector('#ruta .rt-tarjeta'), mapa: !!document.querySelector('#ruta .rt-mapa'),
    limites: document.querySelectorAll('#ruta .rt-limites li').length,
    orden: [...document.querySelectorAll('#ruta > *')].map(x => x.className),
    campos: ['#rtDesde', '#rtDur', '#rtNegras'].every(q => document.querySelector(q)),
  }));
  if (plan.alt.length === 2 && /Plan A/.test(plan.alt[0]) && /Plan B/.test(plan.alt[1]) && plan.alt.every(a => /km/.test(a))) ok(`dos alternativas: ${plan.alt.map(a => a.slice(0, 70)).join(' | ')}`);
  else mal(`alternativas: ${JSON.stringify(plan.alt)}`);
  if (plan.tarjeta && plan.mapa && plan.limites >= 3 && plan.campos) ok('tarjeta del recorrido, mapa, límites de la información y pocos controles'); else mal(`plan: ${JSON.stringify(plan)}`);
  await pagina.selectOption('#rtDur', '120');
  await pagina.waitForTimeout(300);
  await pagina.click('#ruta .rt-pref summary');   // «Preferencias», plegadas
  await pagina.check('#rtNegras');
  // Mientras se recalcula, el plan anterior sigue a la vista con aria-busy.
  await pagina.waitForFunction(() => document.querySelector('#ruta .rt-tarjeta')
    && !document.querySelector('#ruta-panel[aria-busy="true"]'), null, { timeout: 20000 }).catch(() => {});
  await pagina.waitForTimeout(500);
  const corto = await pagina.evaluate(async () => {
    const h = document.querySelector('#ruta .rt-tarjeta__datos dd')?.textContent || '';
    const [a, b] = h.split('–').map(x => x.split(':').map(Number)).map(([hh, mm]) => hh * 60 + mm);
    document.querySelector('#ruta button[data-completo="1"]')?.click();
    await new Promise(r => setTimeout(r, 600));
    const negras = [...document.querySelectorAll('#ruta .rt-linea .mu-dif__t--negra')].length;
    return { h, min: b - a, negras, url: location.search };
  });
  if (corto.min > 0 && corto.min <= 140) ok(`2 h disponibles: plan de ${corto.h}`); else mal(`duración no respetada: ${JSON.stringify(corto)}`);
  if (!corto.negras) ok('«Evitar pistas negras»: ninguna negra en el plan'); else mal(`${corto.negras} pistas negras con «evitar negras»`);
  if (/plan_dur=120/.test(corto.url) && /plan_sin_negras=1/.test(corto.url)) ok('el plan se puede compartir: duración y preferencias en la dirección'); else mal(`URL del plan: ${corto.url}`);
  await pagina.uncheck('#rtNegras'); await pagina.waitForTimeout(400); await pagina.selectOption('#rtDur', ''); await pagina.waitForTimeout(400);
  await pagina.evaluate(() => document.querySelector('#ruta button[data-completo="0"]')?.click());

  // Previsión: niveles 2 y 3.
  await pantalla(pagina, '/prevision');
  const det = await pagina.evaluate(() => ({ d: document.querySelector('#prevision .se-detalle')?.textContent.replace(/\s+/g, ' ') || '',
    viento: document.querySelectorAll('#prevision .se-dia__viento').length }));
  if (/Cambios relevantes/.test(det.d) && /Incertidumbre/.test(det.d)) ok('nivel 2: cambios relevantes e incertidumbre del día'); else mal(`nivel 2: «${det.d.slice(0, 80)}»`);
  if (det.viento >= 5) ok('la tira de días dice el viento'); else mal('la tira de días no dice el viento');
  await pagina.click('#prevision [data-modelos]');
  await pagina.waitForFunction(() => document.querySelector('#modelosAv .mo-lectura'), null, { timeout: 15000 }).catch(() => {});
  const mod = await pagina.evaluate(() => ({ h: location.hash, lect: document.querySelector('#modelosAv .mo-lectura')?.textContent || '',
    series: document.querySelectorAll('#modelosAv .mo-serie').length,
    sector: document.querySelector('#modelosAv [aria-label="Sector"] [aria-checked="true"]')?.textContent.trim() }));
  if (mod.h === '#/prevision/modelos' && /mismo punto/.test(mod.lect) && mod.series === 3) ok(`nivel 3: modelos dentro de Previsión, en ${mod.sector}, con lectura y series ocultables`);
  else mal(`nivel 3: ${JSON.stringify(mod)}`);
  await pagina.click('#modelosAv .mo-serie >> nth=0');
  await pagina.waitForTimeout(300);
  if (await pagina.evaluate(() => document.querySelector('#modelosAv .mo-serie')?.getAttribute('aria-pressed') === 'false')) ok('una serie de modelo se oculta y se vuelve a enseñar'); else mal('las series no se ocultan');

  console.log('\n8. Móvil');
  const movil = await contexto.newPage();
  await movil.setViewportSize({ width: 390, height: 844 });
  await movil.goto(URL, { waitUntil: 'networkidle' });
  await movil.waitForTimeout(2500);
  const bv = await movil.evaluate(() => { const b = document.getElementById('bienvenida'); return b && !b.hidden ? Math.round(b.getBoundingClientRect().height) : 0; });
  if (bv && bv <= 56) ok(`móvil: mensaje principal en una fila (${bv} px)`); else if (bv) mal(`móvil: el mensaje principal ocupa ${bv} px`);
  await movil.click('#bienvenida [data-bv="cerrar"]').catch(() => {});
  await movil.waitForTimeout(400);
  const m = await movil.evaluate(() => {
    const vis = [...document.querySelectorAll('#nav a')].filter(a => a.offsetParent);
    const r = vis.map(a => a.getBoundingClientRect());
    return {
      modo: document.getElementById('escenaWrap').dataset.modo,
      desborda: document.documentElement.scrollWidth > window.innerWidth + 1,
      anchoDoc: document.documentElement.scrollWidth, ventana: window.innerWidth,
      sinScroll: document.documentElement.scrollHeight <= innerHeight + 1,
      tabs: vis.length, abajo: r.every(x => x.bottom > innerHeight - 90),
      minAlto: Math.min(...r.map(x => x.height)), minAncho: Math.min(...r.map(x => x.width)),
      modoSel: [...document.querySelectorAll('.mu-modo a')].filter(a => a.offsetParent).length,
      etiquetas: [...document.querySelectorAll('#etiquetasMapa .mu-etq')].filter(b => b.offsetParent).length,
      tarjeta: document.getElementById('decision').getBoundingClientRect().bottom < innerHeight,
      momento: document.getElementById('momento').getBoundingClientRect().bottom < innerHeight,
      hoja: document.getElementById('hoja').dataset.estado,
    };
  });
  if (m.modo === 'recorrer') ok('en móvil el mapa se recorre en horizontal'); else mal(`modo en móvil: ${m.modo}`);
  if (!m.desborda) ok('sin desbordamiento horizontal'); else mal(`la página desborda: ${m.anchoDoc} px en ${m.ventana}`);
  if (m.sinScroll) ok('nada de scroll de página: tarjeta, hora, mapa, hoja y pestañas caben'); else mal('la página necesita scroll vertical');
  if (m.tabs === 3 && m.abajo) ok('tres pestañas fijas abajo'); else mal(`pestañas: ${m.tabs}, abajo: ${m.abajo}`);
  if (m.minAlto >= 48 && m.minAncho >= 48) ok(`pestañas de ${Math.round(m.minAncho)}×${Math.round(m.minAlto)} px`); else mal(`pestañas pequeñas: ${Math.round(m.minAncho)}×${Math.round(m.minAlto)}`);
  if (m.modoSel === 2) ok('selector de modo (Estación | Travesía) en la cabecera'); else mal('falta el selector de modo en móvil');
  if (m.etiquetas === 4) ok('cuatro etiquetas de sector sobre el mapa'); else mal(`${m.etiquetas} etiquetas de sector en el mapa`);
  if (m.tarjeta && m.momento) ok('tarjeta y selector de hora a la vista sin desplazarse'); else mal('tarjeta o selector fuera de la pantalla');
  if (m.hoja === 'intermedio') ok('la hoja arranca intermedia'); else mal(`hoja al arrancar: ${m.hoja}`);
  await movil.screenshot({ path: path.join(SALIDA, 'movil.png'), fullPage: false });
  // Hoja: tres estados, con botones y con gesto.
  await movil.click('#hojaSector button[data-estado="expandido"]');
  await movil.waitForTimeout(350);
  const e1 = await movil.evaluate(() => ({ e: document.getElementById('hoja').dataset.estado, ver: !!document.querySelector('#hojaSector .mu-hs__exp')?.offsetParent }));
  await movil.screenshot({ path: path.join(SALIDA, 'movil-hoja.png'), fullPage: false });
  await movil.click('#hojaCerrar');
  await movil.waitForTimeout(350);
  const e2 = await movil.evaluate(() => ({ e: document.getElementById('hoja').dataset.estado, tira: !!document.querySelector('#hojaSector .mu-hs__tira')?.offsetParent }));
  const asa = await movil.evaluate(() => { const r = document.getElementById('hojaAsa').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await movil.mouse.move(asa.x, asa.y); await movil.mouse.down(); await movil.mouse.move(asa.x, asa.y - 120, { steps: 6 }); await movil.mouse.up();
  await movil.waitForTimeout(350);
  const e3 = await movil.evaluate(() => document.getElementById('hoja').dataset.estado);
  if (e1.e === 'expandido' && e1.ver && e2.e === 'cerrado' && e2.tira && e3 === 'intermedio') ok('hoja: expandida (botón), cerrada (botón, con su tira) e intermedia (deslizando)');
  else mal(`hoja: ${JSON.stringify({ e1, e2, e3 })}`);
  await movil.click('#etiquetasMapa button[data-sector="bonaigua"]');
  await movil.waitForTimeout(350);
  if (/Bonaigua/.test(await movil.evaluate(() => document.getElementById('hojaTit').textContent))) ok('una pulsación en la etiqueta elige el sector'); else mal('la etiqueta del mapa no elige sector');
  const hojaM = await movil.evaluate(() => {
    const h = document.getElementById('hoja').getBoundingClientRect();
    const e = document.getElementById('escena').getBoundingClientRect();
    return { libre: Math.round(h.top - e.top), alto: Math.round(e.height) };
  });
  if (hojaM.alto <= hojaM.libre + 16) ok(`la montaña cabe sobre la hoja (${hojaM.alto} px de escena)`); else mal(`la hoja tapa la montaña: ${JSON.stringify(hojaM)}`);
  for (const [w, h] of [[320, 640], [375, 812], [430, 932], [768, 1024], [1024, 768]]) {
    await movil.setViewportSize({ width: w, height: h });
    await movil.waitForTimeout(500);
    const r = await movil.evaluate(() => ({ x: document.documentElement.scrollWidth <= innerWidth + 1, y: document.documentElement.scrollHeight <= innerHeight + 1,
      cab: document.querySelector('.mu-cabecera').scrollWidth <= innerWidth + 1 }));
    if (r.x && r.y && r.cab) ok(`${w}×${h}: sin desbordes`); else mal(`${w}×${h}: ${JSON.stringify(r)}`);
    await movil.screenshot({ path: path.join(SALIDA, `ancho-${w}.png`), fullPage: false });
  }
  await movil.setViewportSize({ width: 390, height: 844 });
  await movil.waitForTimeout(400);

  console.log('\n8c. En pistas: contexto, sol, guantes y sin conexión');
  await movil.click('#hojaSector button[data-estado="expandido"]');
  await movil.waitForTimeout(300);
  const ir = await movil.evaluate(() => [...document.querySelectorAll('#panelSector .mu-panel__ir a')].map(a => a.getAttribute('href')));
  if (ir.includes('#/prevision') && ir.includes('#/plan')) ok('el detalle del sector lleva a su previsión y a Mi plan'); else mal(`enlaces del sector: ${ir.join(', ')}`);
  await movil.click('#panelSector a[href="#/prevision"]');
  await movil.waitForTimeout(500);
  const ctx = await movil.evaluate(() => ({ v: document.getElementById('app').dataset.vista, tit: document.querySelector('#prevision .mu-cap__tit')?.textContent || '' }));
  if (ctx.v === 'prevision' && /Bonaigua/.test(ctx.tit)) ok(`la previsión se abre en el sector elegido: «${ctx.tit}»`); else mal(`del sector a la previsión: ${JSON.stringify(ctx)}`);
  await pantalla(movil, '/hoy');
  const filete = await movil.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<i id="__p" class="mu-dif__p mu-dif__t--negra"></i>');
    const c = getComputedStyle(document.getElementById('__p'));
    const r = { w: c.borderTopWidth, col: c.borderTopColor };
    document.getElementById('__p').remove();
    return r;
  });
  if (filete.w === '2px' && filete.col === 'rgb(255, 255, 255)') ok('iconos de pista con filete blanco de 2 px'); else mal(`icono de pista sin filete: ${JSON.stringify(filete)}`);
  await movil.evaluate(() => { document.getElementById('btnAjustes').click(); document.getElementById('optContraste').click(); });
  const alto = await movil.evaluate(() => ({ attr: document.documentElement.dataset.contraste, guardado: localStorage.getItem('cota.contraste'),
    capas: [...document.querySelectorAll('#panelAjustes label')].map(l => l.textContent.trim()) }));
  if (alto.attr === 'alto' && alto.guardado === 'alto') ok('«Alto contraste» se aplica y se recuerda'); else mal(`alto contraste: ${JSON.stringify(alto)}`);
  if (alto.capas.length === 4 && /Animación/.test(alto.capas[0])) ok(`panel «Capas»: ${alto.capas.join(' · ')}`); else mal(`capas: ${alto.capas.join(' · ')}`);
  await movil.screenshot({ path: path.join(SALIDA, 'movil-contraste.png'), fullPage: false });
  await movil.evaluate(() => { document.getElementById('optContraste').click(); document.getElementById('optAnim').click(); });
  await movil.waitForTimeout(300);
  const sinAnim = await movil.evaluate(() => document.querySelectorAll('#etiquetasMapa .mu-etq').length);
  if (sinAnim === 4) ok('sin animación el mapa sigue funcionando'); else mal('sin animación el mapa deja de funcionar');
  await movil.evaluate(() => { document.getElementById('optAnim').click(); document.getElementById('btnAjustes').click(); });
  // Sin conexión: con el service worker activo y una visita hecha, la
  // portada vuelve a abrir y dice de cuándo es lo que se ve.
  await movil.evaluate(() => navigator.serviceWorker?.ready);
  await movil.reload({ waitUntil: 'networkidle' });
  await movil.waitForTimeout(1500);
  await contexto.setOffline(true);
  await movil.reload({ waitUntil: 'load' }).catch(() => {});
  await movil.waitForTimeout(3000);
  const red = await movil.evaluate(() => ({ aviso: !document.getElementById('sinConexion').hidden && document.getElementById('sinConexion').textContent,
    etq: document.querySelectorAll('#etiquetasMapa .mu-etq').length, frase: document.getElementById('tjFrase')?.textContent })).catch(e => ({ error: String(e) }));
  await contexto.setOffline(false);
  if (red.etq === 4 && red.frase && /última previsión guardada/.test(red.aviso || '')) ok(`sin conexión abre con lo guardado y lo dice: «${red.aviso}»`);
  else mal(`sin conexión: ${JSON.stringify(red)}`);

  console.log('\n8d. Travesía');
  const erroresTV = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    // Una página por tamaño: al navegar, maplibre (CDN) aborta sus teselas y
    // lo anota como error; eso es de la librería externa, no de COTA.
    const tv = await contexto.newPage();
    tv.on('pageerror', e => erroresTV.push(String(e)));
    tv.on('console', x => { if (x.type() === 'error' && !/maplibre|unpkg|cdn/.test(x.location()?.url || '')) erroresTV.push(`${x.text()} (${x.location()?.url || '?'})`); });
    await tv.setViewportSize({ width: w, height: h });
    // Con la ortofoto activada el 3D pide teselas sin parar: no hay «red en reposo».
    await tv.goto(URL.replace(/\/?(\?.*)?$/, '/travesia.html'), { waitUntil: 'load' });
    await tv.waitForFunction(() => document.querySelectorAll('#selCima option').length > 5, null, { timeout: 15000 }).catch(() => {});
    const t = await tv.evaluate(() => {
      const av = document.querySelector('.tr-aviso');
      const r = av.getBoundingClientRect();
      return { aviso: av.textContent, visible: r.top >= 0 && r.bottom <= innerHeight,
        modo: document.querySelector('.mu-modo a[aria-current="page"]')?.textContent.trim(),
        pestanas: document.querySelectorAll('.mu-nav a').length,
        capas: ['optPendientes', 'optItin', 'optZonas', 'optOrto'].every(id => document.getElementById(id)),
        explica: !!document.querySelector('.tr-capas-que'),
        // El mapa visible: 2D o 3D (con WebGL arranca en 3D).
        mapa: Math.max(document.getElementById('mapa').getBoundingClientRect().height, document.getElementById('mapa3d').getBoundingClientRect().height),
        segura: /ruta segura/i.test(document.getElementById('panel').textContent) || /Se esquía/.test(document.body.textContent),
        sinScroll: document.documentElement.scrollHeight <= innerHeight + 1 };
    });
    const tag = `${w}×${h}`;
    if (/no evalúa el peligro de aludes ni garantiza la seguridad de una ruta/.test(t.aviso) && t.visible) ok(`${tag}: advertencia visible`); else mal(`${tag}: advertencia ${JSON.stringify(t.visible)}`);
    if (t.modo === 'Travesía' && t.pestanas === 0) ok(`${tag}: Travesía es un modo, no una pestaña`); else mal(`${tag}: modo ${t.modo}, pestañas ${t.pestanas}`);
    if (t.capas && t.explica) ok(`${tag}: capas activables y explicadas`); else mal(`${tag}: capas`);
    if (t.mapa > 200 && t.sinScroll) ok(`${tag}: mapa central (${Math.round(t.mapa)} px) sin scroll de página`); else mal(`${tag}: mapa ${t.mapa}, scroll ${!t.sinScroll}`);
    if (!t.segura) ok(`${tag}: ni «ruta segura» ni «¿Se esquía?»`); else mal(`${tag}: lenguaje de seguridad indebido`);
    // Ortofoto activada al abrir; refugios de OSM en el mapa y en su ficha.
    const ref = await tv.evaluate(() => ({ orto: document.getElementById('optOrto').checked,
      refugios: document.querySelectorAll('#capaSVG .refugio').length,
      cerca: document.querySelectorAll('#panel .tr-refs button[data-refugio]').length }));
    if (ref.orto) ok(`${tag}: ortofoto activada al abrir`); else mal(`${tag}: la ortofoto no viene activada`);
    if (ref.refugios >= 30) ok(`${tag}: ${ref.refugios} refugios de OSM en el mapa`); else mal(`${tag}: ${ref.refugios} refugios en el mapa`);
    if (ref.cerca) {
      // El panel se repinta al llegar el boletín de aludes: se espera y se pulsa
      // el botón que haya entonces.
      await tv.waitForTimeout(1500);
      await tv.evaluate(() => document.querySelector('#panel .tr-refs button[data-refugio]')?.click());
      await tv.waitForTimeout(800);
      const ficha = await tv.evaluate(() => ({ tit: document.querySelector('#panel h2')?.textContent || '',
        aviso: /no sabe si hoy está abierto/.test(document.getElementById('panel').textContent),
        osm: !!document.querySelector('#panel a[href*="openstreetmap.org"]') }));
      if (ficha.tit && ficha.aviso && ficha.osm) ok(`${tag}: ficha del refugio «${ficha.tit}», con su fuente y sin prometer apertura`);
      else mal(`${tag}: ficha del refugio ${JSON.stringify(ficha)}`);
      await tv.click('#panel [data-volver]').catch(() => {});
    } else mal(`${tag}: la cima de entrada no lista refugios cerca`);
    // El 3D con WebGL por software puede no dejar capturar a tiempo: no es un fallo de la página.
    await tv.screenshot({ path: path.join(SALIDA, `travesia-${w}.png`), timeout: 8000 }).catch(() => aviso(`${tag}: sin captura de Travesía (WebGL por software)`));
  }
  for (const e of erroresTV) mal(`consola en travesia.html: ${e}`);

  console.log('\n8e. Laboratorio de escenarios');
  const lab = await contexto.newPage();
  await lab.goto(LAB, { waitUntil: 'networkidle' });
  await lab.waitForFunction(() => document.querySelector('#decision .mu-natur--sim'), null, { timeout: 15000 }).catch(() => {});
  const lb = await lab.evaluate(() => ({ aviso: document.querySelector('.mu-lab__aviso')?.textContent || '',
    real: !!document.querySelector('#segEscenario button[data-v="real"]'),
    pildoras: [...document.querySelectorAll('#resumenes .mu-natur')].map(x => x.textContent),
    medido: [...document.querySelectorAll('#hojaSector .mu-natur--obs')].length,
    tarjeta: document.getElementById('decision').textContent }));
  if (/Simulado/.test(lb.aviso) && /inventado/.test(lb.aviso)) ok('etiqueta «Simulado» persistente'); else mal('al laboratorio le falta la etiqueta');
  if (!lb.real && lb.pildoras.every(p => p === 'Simulado')) ok('en el laboratorio no hay datos reales: todo «Simulado»'); else mal(`laboratorio: ${JSON.stringify(lb)}`);
  if (!lb.medido) ok('ningún valor inventado sale como «Medido»'); else mal(`${lb.medido} valores inventados rotulados «Medido»`);
  if (/escenario inventado/.test(lb.tarjeta)) ok('sin valoración ni recomendación con datos inventados'); else mal('la tarjeta valora un escenario');
  const redirige = await contexto.newPage();
  await redirige.goto(URL + '?demo', { waitUntil: 'load' });
  await redirige.waitForTimeout(800);
  if (/lab\.html/.test(redirige.url())) ok('?demo (dirección de antes) lleva al laboratorio'); else mal(`?demo lleva a ${redirige.url()}`);

  console.log('\n8b. Página «Modelos»');
  const pm = await contexto.newPage();
  const erroresPM = [];
  pm.on('console', x => { if (x.type() === 'error') erroresPM.push(x.text()); });
  pm.on('pageerror', e => erroresPM.push(String(e)));
  await pm.goto(URL.replace(/\/?(\?.*)?$/, '/modelos.html'), { waitUntil: 'networkidle' });
  await pm.waitForFunction(() => (document.querySelector('[data-cota-modelos]')?.innerText || '').length > 500,
    null, { timeout: 30000 }).catch(() => {});
  const pmTexto = await pm.evaluate(() => document.querySelector('[data-cota-modelos]')?.innerText || '');
  if (/COTA dice/i.test(pmTexto) && /Acierta/i.test(pmTexto)) ok('modelos.html pinta la comparativa y «¿Acierta?»');
  else mal(`modelos.html no se ha pintado: «${pmTexto.slice(0, 80)}»`);
  // Se abre en el sector de la portada (el contexto comparte localStorage).
  const pmSector = await pm.evaluate(() => document.querySelector('[data-cota-modelos] [aria-label="Sector"] [aria-checked="true"]')?.textContent.trim() || '');
  const sectorGuardado = await pm.evaluate(() => localStorage.getItem('cota.vista.sector'));
  if (pmSector.toLowerCase() === sectorGuardado) ok(`modelos.html se abre en el sector que se miraba en la portada (${pmSector})`);
  else mal(`modelos.html abre en «${pmSector}», no en ${sectorGuardado}`);
  const pmMenu = await pm.evaluate(() => document.querySelector('.mu-nav a[aria-current="page"]')?.textContent.trim() || '');
  if (pmMenu === 'Previsión') ok('modelos.html lleva el mismo menú, con «Previsión» marcada');
  else mal(`modelos.html sin menú o sin la página marcada («${pmMenu}»)`);
  for (const e of erroresPM) mal(`consola en modelos.html: ${e}`);
  await pm.screenshot({ path: path.join(SALIDA, 'modelos.png'), fullPage: false });

  console.log('\n9. Errores de consola');
  if (errores.length === 0) ok('ninguno');
  else for (const e of errores) mal(`consola: ${e}`);

  await navegador.close();
  console.log(`\n${'='.repeat(62)}`);
  console.log(`Fallos: ${fallos.length}   Avisos: ${avisos.length}`);
  for (const f of fallos) console.log(`  ✗ ${f}`);
  for (const a of avisos) console.log(`  ! ${a}`);
  console.log(`Capturas en ${SALIDA}`);
  process.exit(fallos.length ? 1 : 0);
})();
