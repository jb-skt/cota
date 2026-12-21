/* Pruebas visuales y funcionales de la portada COTAN.
 *
 * No se da por buena la portada porque "compile". Esto la abre de verdad,
 * recorre los cinco escenarios, comprueba invariantes que tienen que
 * cumplirse sí o sí, mide el ritmo de la animación y deja capturas.
 *
 * Uso:  node ver_mundo.js                    monta y sirve su propio sitio
 *                                          (tests/sitio_prueba.cjs): datos
 *                                          publicados un día concreto y el
 *                                          reloj a la hora de esos datos. Da
 *                                          lo mismo a cualquier hora y con
 *                                          las estaciones abiertas o no.
 *       node ver_mundo.js --solo planifica   sólo un bloque: portada (1–7),
 *                                          paginas (8–8d) o planifica (8e)
 *       URL=http://localhost:8420/ node ver_mundo.js
 *                                          contra un servidor en marcha, con
 *                                          sus datos y la hora de ahora
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { montaSitio, boletin } = require('./tests/sitio_prueba.cjs');

let URL = process.env.URL || null;
const BLOQUES = ['portada', 'paginas', 'planifica'];
const SOLO = process.argv.includes('--solo') ? process.argv[process.argv.indexOf('--solo') + 1] : null;
if (SOLO && !BLOQUES.includes(SOLO)) { console.error(`--solo ${SOLO}: tiene que ser ${BLOQUES.join(', ')}`); process.exit(2); }
const SALIDA = path.join(__dirname, 'capturas', 'mundo');
// Las 14 atmósferas de referencia del libro de marca, más la previsión real.
const ESCENARIOS = ['real', 'despejado', 'intervalos', 'cubierto', 'nieblaBaja',
                    'nieblaDensa', 'lluvia', 'nevada', 'temporal', 'atardecer',
                    'noche', 'nocheNubosa', 'nocheNieve', 'lluviaNieve', 'solNiebla'];

const fallos = [];
const avisos = [];
const ok = m => console.log(`  ok   ${m}`);
const mal = (m) => { fallos.push(m); console.log(`  FALLO ${m}`); };
const aviso = (m) => { avisos.push(m); console.log(`  aviso ${m}`); };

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

// Las funciones de web/api sólo existen en Vercel: el servidor local da 404 y
// la portada se queda con el fichero (parte.js → parteAlDia). No es un fallo.
const soloVercel = m => /\/api\//.test(m.location()?.url || '');

let sitio = null;        // el de tests/sitio_prueba.cjs, o null contra un servidor en marcha
const PUNTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4cecOAAUgApFUwbAFAAAAAElFTkSuQmCC', 'base64');   // un píxel gris

/** Un navegador nuevo, en hora de Madrid (los escenarios usan la hora local:
 *  en un servidor en UTC se moverían) y, con el sitio de prueba, con el
 *  reloj a la hora de sus datos: arranca en ese instante y avanza normal. */
async function abreContexto(navegador, opciones = {}) {
  const c = await navegador.newContext({ timezoneId: 'Europe/Madrid', ...opciones });
  if (sitio) {
    await c.addInitScript(t0 => {
      const Real = Date, desfase = t0 - Real.now();
      window.Date = class Date extends Real {
        constructor(...a) { if (a.length) super(...a); else super(Real.now() + desfase); }
        static now() { return Real.now() + desfase; }
      };
    }, sitio.instante + (Date.now() - sitio.montado));
  }
  // Las fotos de las cámaras y las teselas del IGN son de otros servidores:
  // que uno no conteste (o vete al de las pruebas) no es un fallo de COTA.
  await c.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), ruta => {
    const pide = ruta.request();
    if (pide.resourceType() === 'image' || /ign\.es$/.test(new globalThis.URL(pide.url()).hostname)) {
      return ruta.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PUNTO });
    }
    return ruta.fallback();
  });
  return c;
}

/* ------------------------------------------------- portada, plan y modelos */

async function portada(navegador) {
  const contexto = await abreContexto(navegador, { viewport: { width: 1440, height: 900 } });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('console', m => { if (m.type() === 'error' && !soloVercel(m)) errores.push(m.text()); });
  pagina.on('pageerror', e => errores.push(String(e)));

  const t0 = Date.now();
  // Con ?demo: los escenarios de demostración ya no están en la portada.
  await pagina.goto(URL + (URL.includes('?') ? '&' : '?') + 'demo', { waitUntil: 'networkidle' });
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
        titular: f.querySelector('.mu-tj__que').textContent.trim(),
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

  console.log('\n6. Panel de sector y teclado');
  await escenario(pagina, 'solNiebla');
  await pagina.click('#resumenes button[data-sector="baqueira"]');
  await pagina.waitForTimeout(350);
  const panel = await pagina.evaluate(() => {
    const p = document.getElementById('panelSector');
    return { visible: !p.hidden, texto: p.textContent.replace(/\s+/g, ' ').slice(0, 160),
             inventario: p.querySelector('.mu-lista--panel')?.textContent || '',
             nieve: [...p.querySelectorAll('.mu-cota__n')].some(n => n.textContent.trim() === 'Nieve') };
  });
  if (panel.visible) ok('el panel de sector se abre sin cambiar de página');
  else mal('el panel de sector no se abre');
  if (/Pistas y remontes/.test(panel.inventario) && /Pistas\s*[–\d]+\/\d+/.test(panel.inventario) && /Remontes\s*[–\d]+\/\d+/.test(panel.inventario)) ok('el panel lleva las pistas y remontes del sector');
  else mal('al panel le faltan las pistas y remontes');
  if (/Nieve/.test(panel.texto + panel.inventario) || panel.nieve) ok('el panel dice la nieve del sector');
  else mal('al panel le falta la nieve del sector');
  console.log(`       ${panel.texto}`);
  await pagina.screenshot({ path: path.join(SALIDA, 'panel-sector.png') });
  await pagina.keyboard.press('Escape');
  await pagina.waitForTimeout(250);
  if (await pagina.evaluate(() => document.getElementById('panelSector').hidden)) ok('Escape cierra el panel');
  else mal('Escape no cierra el panel');

  console.log('\n6b. Previsión: sólo la tabla, desde «Ahora»');
  const plegada = await pagina.evaluate(() => ({
    tabla: !!document.querySelector('#prevision .pv-tabla'),
    dias: document.querySelectorAll('#prevision .se-dia').length,
  }));
  if (plegada.tabla && !plegada.dias) ok('la previsión abre con la tabla entera, sin la tira de días encima');
  else mal(`previsión: tabla ${plegada.tabla}, ${plegada.dias} días en una tira que ya no debería estar`);
  const vistaPrev = async v => {
    await pagina.evaluate(x => {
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
  // Los tres días observados se quitan de momento: la tabla empieza en «Ahora».
  if (!atras.obs && !/Observado/.test(atras.franja)) ok('«Hora a hora» empieza en «Ahora», sin los tres días observados');
  else mal(`siguen los días observados: ${atras.obs} columnas, «${atras.franja}»`);

  console.log('\n6b2. Sin «Ahora» en la portada');
  const sinAhora = await pagina.evaluate(() => !document.getElementById('ahora') && !document.querySelector('.mu-nav a[href="#ahora"]'));
  if (sinAhora) ok('sin el bloque «Ahora» ni su enlace: no hay mediciones por zona de la estación');
  else mal('sigue el bloque «Ahora» o su enlace en el menú');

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
  if (semana.chips && !semana.chipsSinTexto) ok('«Condicionante» con icono y texto, sin semáforo');
  else mal('«Condicionante» sin icono o sin texto accesible');
  // Elegir un sector en el hero cambia también la previsión, y cambiar de
  // vista conserva sector y cota.
  await pagina.evaluate(() => document.querySelector('#prevision button[data-nivel="alta"]').click());
  await pagina.waitForTimeout(300);
  await pagina.click('#resumenes button[data-sector="bonaigua"]');
  await pagina.waitForTimeout(400);
  await pagina.keyboard.press('Escape');
  await pagina.waitForTimeout(250);
  const tit = () => pagina.evaluate(() => document.querySelector('#prevision .mu-cap__punto')?.textContent || '');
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

  console.log('\n6d. Una sola valoración y la nieve acumulada una vez');
  const unica = await pagina.evaluate(async () => {
    const doc = await fetch('datos/prevision.json').then(r => r.json());
    const filas = [...document.querySelectorAll('main tbody th[scope="row"]')].map(t => t.textContent.trim());
    const pegas = document.querySelector('#hoy .pv-pegas');
    const textos = [...document.querySelectorAll('main .pv-dato__etq, main .pv-franja .pv-dato__etq')]
      .map(e => e.textContent.trim());
    return {
      paraEsquiar: filas.filter(f => f.startsWith('Para esquiar')).length,
      seEsquia: filas.filter(f => f.startsWith('Condicionante')).length,
      viejo: document.querySelector('main').textContent.includes('¿Se esquía?'),
      sinNieve: doc.nieve_suelo?.estado === 'sin_nieve',
      pegas: !!pegas, libres: pegas ? Number(pegas.dataset.libres) : null,
      nieveAcumulada: textos.filter(t => /nieve acumulada/i.test(t)).length,
    };
  });
  if (!unica.paraEsquiar && !unica.viejo && unica.seEsquia >= 1) ok(`«Condicionante» en ${unica.seEsquia === 1 ? 'la tabla' : `${unica.seEsquia} tablas`}, ningún «¿Se esquía?» ni «Para esquiar»`);
  else mal(`valoraciones con nombres distintos: ${unica.paraEsquiar} «Para esquiar», ${unica.seEsquia} «Condicionante», «¿Se esquía?» ${unica.viejo ? 'sigue' : 'no está'}`);
  if (!unica.pegas) mal('falta «Dónde y cuándo hay pegas» en «El día»');
  else if (!unica.sinNieve) ok('hay nieve acumulada: «Dónde y cuándo hay pegas» valora el tiempo');
  else if (unica.libres === 0) ok('sin nieve acumulada, ninguna hora sale «sin pegas»');
  else mal(`sin nieve acumulada, ${unica.libres} horas de sector salen sin pegas`);
  if (unica.nieveAcumulada === 1) ok('la nieve acumulada sale una sola vez en la página');
  else mal(`la nieve acumulada sale ${unica.nieveAcumulada} veces`);

  console.log('\n6e. El plan, en su página (plan.html)');
  const enPortada = await pagina.evaluate(() => ({ ruta: !!document.getElementById('ruta'), menu: document.querySelector('.mu-nav a[href="plan.html"]')?.textContent }));
  if (!enPortada.ruta && enPortada.menu === 'Plan') ok('la portada no lleva el plan; el menú enlaza a plan.html');
  else mal(`plan en la portada: ${JSON.stringify(enPortada)}`);
  {
    const ctxPlan = await abreContexto(navegador, { viewport: { width: 1440, height: 900 } });
    const pp = await ctxPlan.newPage();
    await pp.goto(URL + 'plan.html', { waitUntil: 'networkidle' });
    await pp.waitForFunction(() => document.querySelector('#ruta .rt-linea, #ruta .rt-espera:not([aria-busy]) p'), null, { timeout: 30000 }).catch(() => {});
    const plan1 = await pp.evaluate(() => ({
      linea: !!document.querySelector('#ruta .rt-linea'), mapa: !!document.querySelector('#ruta .rt-mapa'),
      boton: !!document.querySelector('#ruta button[data-completo]'),
      alt: [...document.querySelectorAll('.rt-alt__b b')].map(b => b.textContent),
      horario: ['rtDesde', 'rtHasta', 'rtDur'].every(id => document.getElementById(id)),
      pisadas: !!document.getElementById('rtPisadas'),
      espera: document.querySelector('#ruta .rt-espera:not([aria-busy])') ? document.querySelector('.rt-res .mu-cap__tit')?.textContent : null,
    }));
    // Sin nieve acumulada (o con la estación cerrada) el plan no se calcula:
    // lo dice y espera a que la haya. Con el sitio de prueba hay nieve y está
    // abierta: tiene que salir (la estación cerrada se prueba en 8d).
    if (plan1.espera && sitio) mal(`con nieve y la estación abierta, el plan no se calcula: «${plan1.espera}»`);
    else if (plan1.espera) {
      if (/nieve acumulada|remonte abierto|está cerrada/.test(plan1.espera) && !plan1.linea && !plan1.alt.length) ok(`sin nieve, el plan espera: «${plan1.espera}»`);
      else mal(`plan en espera: ${JSON.stringify(plan1)}`);
    } else {
      if (plan1.linea && plan1.mapa && !plan1.boton) ok('el plan sale completo (etapas y mapa), sin botón para desplegarlo');
      else mal(`plan: etapas ${plan1.linea}, mapa ${plan1.mapa}, botón de desplegar ${plan1.boton}`);
      if (plan1.alt.length === 2 && /^Plan A/.test(plan1.alt[0]) && /^Plan B/.test(plan1.alt[1])) ok(`alternativas: ${plan1.alt.join(' | ')}`);
      else mal(`alternativas del plan: ${plan1.alt.join(' | ')}`);
    }
    if (plan1.pisadas) ok('se puede elegir «Sólo pistas pisadas»'); else mal('falta la opción de pistas pisadas');
    if (plan1.horario) ok('se elige cuándo se empieza, a qué hora se acaba o cuánto tiempo'); else mal('falta el horario del plan');
    // Mañana: hoy no se puede empezar antes de la hora que es.
    await pp.click('#ruta .pv-dias button:last-child');
    await pp.waitForTimeout(300);
    await pp.selectOption('#rtDesde', '540');
    await pp.waitForTimeout(300);
    await pp.selectOption('#rtHasta', '780');
    await pp.waitForTimeout(400);
    const dur = await pp.evaluate(() => [document.getElementById('rtDur')?.value, location.search]);
    if (dur[0] === '240' && /plan_dur=240/.test(dur[1])) ok('acabar a las 13:00 empezando a las 9:00 son 4 h, y va en la dirección');
    else mal(`acabar a las 13:00: ${JSON.stringify(dur)}`);
    await ctxPlan.close();
  }
  const tablaAbierta = await pagina.evaluate(() => ({
    tabla: !!document.querySelector('#prevision .pv-tabla'), boton: !!document.querySelector('#prevision button[data-tabla="0"], #prevision .pv-plegar'),
  }));
  if (tablaAbierta.tabla && !tablaAbierta.boton) ok('la tabla de previsión sale entera, sin botón para desplegarla');
  else mal(`tabla de previsión: ${JSON.stringify(tablaAbierta)}`);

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

  console.log('\n8. Móvil');
  const movil = await contexto.newPage();
  await movil.setViewportSize({ width: 390, height: 844 });
  await movil.goto(URL, { waitUntil: 'networkidle' });
  await movil.waitForTimeout(2500);
  const m = await movil.evaluate(() => ({
    modo: document.getElementById('escenaWrap').dataset.modo,
    desborda: document.documentElement.scrollWidth > window.innerWidth + 1,
    anchoDoc: document.documentElement.scrollWidth, ventana: window.innerWidth,
    sectores: !!document.getElementById('sectores'),
    menu: [...document.querySelectorAll('.mu-nav a')].map(a => a.textContent.trim()).join(' · '),
    demo: !!document.getElementById('demo') && !document.getElementById('demo').hidden,
    modelos: !!document.querySelector('[data-cota-modelos]'),
    enlaceModelos: !!document.querySelector('.mu-nav a[href="modelos.html"]'),
    enlaces: document.querySelectorAll('.mu-nav a').length,
    chips: [...document.querySelectorAll('#chipsSector .mu-chip-sec')].filter(b => b.offsetParent).length,
    detalle: !!document.getElementById('detalle'),
  }));
  if (m.modo === 'recorrer') ok('en móvil el panorama se recorre en horizontal');
  else mal(`modo en móvil: ${m.modo}`);
  if (!m.desborda) ok('sin desbordamiento horizontal de la página');
  else mal(`la página desborda: ${m.anchoDoc} px en una ventana de ${m.ventana}`);
  if (!m.sectores) ok('sin «Sector a sector»: el detalle de cada sector, en su panel');
  else mal('sigue la sección «Sector a sector»');
  if (m.menu === 'Hoy · 14 días · Plan · Webcams · Travesía · Modelos') ok(`menú: ${m.menu}`);
  else mal(`menú inesperado: ${m.menu}`);
  if (!m.demo) ok('sin escenarios de demostración en la portada');
  else mal('los escenarios de demostración siguen en la portada');
  if (!m.modelos && m.enlaceModelos) ok('«Modelos» fuera de la portada, enlazada en el menú');
  else mal('«Modelos» sigue en la portada o falta su enlace');
  if (m.enlaces <= 6) ok(`${m.enlaces} enlaces en el menú`); else mal(`${m.enlaces} enlaces en el menú`);
  if (m.chips === 4) ok('los cuatro sectores se ven bajo la montaña en el teléfono'); else mal(`${m.chips} sectores bajo la montaña en móvil`);
  if (!m.detalle) ok('«Pistas y remontes» ya no es una sección aparte'); else mal('sigue la sección «Pistas y remontes»');
  await movil.screenshot({ path: path.join(SALIDA, 'movil.png'), fullPage: false });

  console.log('\n8a. Portada sin previsión');
  // Si prevision.json no llega, la montaña y el aviso; ningún tiempo inventado.
  // Contexto aparte y sin service worker, que serviría la copia guardada.
  const ctxSin = await abreContexto(navegador, { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const sin = await ctxSin.newPage();
  const erroresSin = [];
  sin.on('pageerror', e => erroresSin.push(String(e)));
  await sin.route('**/prevision.json*', r => r.abort());
  await sin.goto(URL, { waitUntil: 'networkidle' });
  await sin.waitForTimeout(1500);
  const mira = () => sin.evaluate(() => ({
    titulo: document.querySelector('h1').innerText.replace(/\s+/g, ' ').trim(),
    tarjetas: document.querySelectorAll('#resumenes button, #chipsSector button').length,
    demo: !!document.getElementById('demo') || /simulad|inventad/i.test(document.body.innerText),
    hoy: !document.getElementById('hoy').hidden,
    relieve: [...document.querySelectorAll('.mu-lamina')].some(i => i.naturalWidth > 0),
  }));
  const s0 = await mira();
  if (/sin previsión/i.test(s0.titulo) && !s0.tarjetas && !s0.hoy && !s0.demo) ok('sin previsión lo dice y no pinta ningún tiempo');
  else mal(`sin previsión la portada enseña: ${JSON.stringify(s0)}`);
  if (s0.relieve) ok('sin previsión se sigue viendo la montaña'); else mal('sin previsión no se ve la montaña');
  await sin.screenshot({ path: path.join(SALIDA, 'sin_prevision.png'), fullPage: false });
  await sin.unroute('**/prevision.json*');
  await sin.evaluate(() => dispatchEvent(new Event('online')));
  await sin.waitForFunction(() => document.querySelectorAll('#chipsSector button').length > 0, null, { timeout: 15000 }).catch(() => {});
  const s1 = await mira();
  if (s1.tarjetas && s1.hoy && /ahora/i.test(s1.titulo)) ok('cuando llega la previsión, se pinta sola');
  else mal(`la previsión ha llegado y no se pinta: ${JSON.stringify(s1)}`);
  for (const e of erroresSin) mal(`error sin previsión: ${e}`);
  await ctxSin.close();

  console.log('\n8b. Página «Modelos»');
  const pm = await contexto.newPage();
  const erroresPM = [];
  pm.on('console', x => { if (x.type() === 'error' && !soloVercel(x)) erroresPM.push(x.text()); });
  pm.on('pageerror', e => erroresPM.push(String(e)));
  await pm.goto(URL.replace(/\/?(\?.*)?$/, '/modelos.html'), { waitUntil: 'networkidle' });
  await pm.waitForFunction(() => (document.querySelector('[data-cota-modelos]')?.innerText || '').length > 500,
    null, { timeout: 15000 }).catch(() => {});
  const pmTexto = await pm.evaluate(() => document.querySelector('[data-cota-modelos]')?.innerText || '');
  if (/COTA dice/i.test(pmTexto) && /Acierta/i.test(pmTexto)) ok('modelos.html pinta la comparativa y «¿Acierta?»');
  else mal(`modelos.html no se ha pintado: «${pmTexto.slice(0, 80)}»`);
  // Se abre en el sector de la portada (el contexto comparte localStorage).
  const pmSector = await pm.evaluate(() => document.querySelector('[data-cota-modelos] [aria-label="Sector"] [aria-checked="true"]')?.textContent.trim() || '');
  if (/Bonaigua/.test(pmSector)) ok('modelos.html se abre en el sector que se miraba en la portada');
  else mal(`modelos.html abre en «${pmSector}», no en Bonaigua`);
  const pmMenu = await pm.evaluate(() => document.querySelector('.mu-nav a[aria-current="page"]')?.textContent.trim() || '');
  if (pmMenu === 'Modelos') ok('modelos.html lleva el mismo menú, con «Modelos» marcado');
  else mal(`modelos.html sin menú o sin la página marcada («${pmMenu}»)`);
  for (const e of erroresPM) mal(`consola en modelos.html: ${e}`);
  await pm.screenshot({ path: path.join(SALIDA, 'modelos.png'), fullPage: false });

  console.log('\n9. Errores de consola');
  if (errores.length === 0) ok('ninguno');
  else for (const e of errores) mal(`consola: ${e}`);
  await contexto.close();
}

/* ------------------------- otras estaciones y elección de la primera visita */

async function estaciones(navegador) {
  console.log('\n8c. Segunda estación: Formigal (elección desde la cabecera)');
  // Contexto aparte: elegir estación se recuerda en la visita y no debe
  // tocar lo que se ha comprobado de Baqueira.
  const ctxF = await abreContexto(navegador, { viewport: { width: 1440, height: 900 } });
  const pf = await ctxF.newPage();
  const erroresF = [];
  pf.on('console', x => { if (x.type() === 'error' && !soloVercel(x)) erroresF.push(x.text()); });
  pf.on('pageerror', e => erroresF.push(String(e)));
  const raiz = URL.replace(/\/?(\?.*)?$/, '/');
  const miraZona = async (zona, sectores) => {
    await pf.goto(`${raiz}?estacion=formigal-panticosa&zona=${zona}`, { waitUntil: 'networkidle' });
    await pf.waitForFunction(() => document.querySelectorAll('#resumenes [data-sector]').length > 0,
      null, { timeout: 15000 }).catch(() => {});
    const v = await pf.evaluate(() => ({
      nombre: document.getElementById('nombreEstacion')?.textContent,
      tarjetas: [...document.querySelectorAll('#resumenes button[data-sector]')].map(b => b.dataset.sector),
      lamina: [...document.querySelectorAll('.mu-lamina')].find(i => i.style.opacity === '1')?.src || '',
      soloBaqueira: [...document.querySelectorAll('.mu-nav a')].filter(a => !a.hidden).map(a => a.textContent)
        .filter(t => /Plan|Modelos/.test(t)),
      travesia: [...document.querySelectorAll('.mu-nav a')].find(a => !a.hidden && /Travesía/.test(a.textContent))?.getAttribute('href') || '',
      sub: document.getElementById('subtitulo')?.textContent || '',
      picos: [...document.querySelectorAll('.mu-res__caja')].filter(c => getComputedStyle(c, '::after').clipPath.startsWith('polygon')).length,
      sobra: document.querySelectorAll('.mu-dominio, .mu-res__palito').length,
    }));
    const nombreZ = 'Formigal';
    if (v.nombre === nombreZ) ok(`${nombreZ}: título`);
    else mal(`${nombreZ}: título «${v.nombre}»`);
    if (JSON.stringify([...v.tarjetas].sort()) === JSON.stringify([...sectores].sort())) ok(`${nombreZ}: sectores ${v.tarjetas.join(', ')}`);
    else mal(`${nombreZ}: sectores ${v.tarjetas.join(', ')} en vez de ${sectores.join(', ')}`);
    if (v.lamina.includes('formigal-panticosa/formigal/relieve/')) ok(`${nombreZ}: lámina de relieve propia`);
    else mal(`${nombreZ}: lámina «${v.lamina}»`);
    // Completa desde el 2026-12-14 (datos.js → tiene): Plan y Modelos propios.
    if (v.soloBaqueira.length === 2) ok(`${nombreZ}: el menú enlaza ${v.soloBaqueira.join(' y ')}`);
    else mal(`${nombreZ}: el menú enlaza ${v.soloBaqueira.join(', ') || 'ni Plan ni Modelos'}`);
    // Travesía del Valle de Tena (2026-12-13).
    if (v.travesia.includes('estacion=formigal-panticosa')) ok(`${nombreZ}: Travesía en el menú, la del Valle de Tena`);
    else mal(`${nombreZ}: Travesía en el menú «${v.travesia}»`);
    // Desde el 2026-11-15 la portada no explica el método (está en Modelos).
    if (v.picos === sectores.length && !v.sobra) ok(`${nombreZ}: un pico bajo cada caja, sin líneas ni palitos`);
    else mal(`${nombreZ}: ${v.picos} picos para ${sectores.length} sectores (${v.sobra} líneas o palitos)`);
    if (!v.sub.trim()) ok(`${nombreZ}: sin subtítulo de método en la portada`);
    else mal(`${nombreZ}: subtítulo «${v.sub.slice(0, 90)}»`);
  };
  await miraZona('formigal', ['sextas', 'izas', 'anayet', 'portalet']);
  // Panticosa ya no es una zona (2026-12-13): un enlace viejo abre Formigal.
  await miraZona('panticosa', ['sextas', 'izas', 'anayet', 'portalet']);
  // Elegida otra estación, el plan (sólo Baqueira) sigue siendo el de Baqueira.
  await pf.goto(raiz.replace(/\/$/, '/plan.html'), { waitUntil: 'networkidle' });
  await pf.waitForTimeout(1500);
  const planF = await pf.evaluate(() => document.body.innerText);
  if (/Baqueira|Beret|Bonaigua/.test(planF) && !/Anayet|Sextas/.test(planF)) ok('plan.html sigue en Baqueira aunque se haya elegido Formigal');
  else mal('plan.html no enseña el plan de Baqueira tras elegir Formigal');
  // La elección de estación (2026-12-14, sustituye al buscador): desde el
  // botón de la cabecera, un sector lleva a su estación con el panel abierto…
  const eligeEn = async (texto) => {
    await pf.click('#botonEstacion');
    await pf.waitForSelector('dialog.mu-eleccion[open] [data-filtro]');
    await pf.fill('dialog.mu-eleccion [data-filtro]', texto);
    await Promise.all([pf.waitForNavigation({ waitUntil: 'networkidle' }), pf.press('dialog.mu-eleccion [data-filtro]', 'Enter')]);
  };
  await eligeEn('anay');
  // Formigal tiene su página (formigal.html) desde que cada estación tiene dirección propia.
  const trasBuscar = await pf.evaluate(() => [location.pathname + location.search, localStorage.getItem('cota.mi-estacion'),
    document.getElementById('botonEstacionNombre')?.textContent]);
  if (/formigal\.html/.test(trasBuscar[0]) && /sector=anayet/.test(trasBuscar[0])) ok(`elección: «anay» → ${trasBuscar[0]}`);
  else mal(`elección: «anay» dio ${JSON.stringify(trasBuscar)}`);
  if (/"id":"formigal-panticosa"/.test(trasBuscar[1] || '')) ok('elección: Formigal queda guardada como tu estación');
  else mal(`elección: guardado ${trasBuscar[1]}`);
  if (trasBuscar[2] === 'Formigal') ok('cabecera: el botón dice Formigal');
  else mal(`cabecera: el botón dice «${trasBuscar[2]}»`);
  // …la portada, la siguiente vez, abre en ella…
  await pf.goto(raiz, { waitUntil: 'networkidle' });
  if (/formigal\.html$/.test(pf.url())) ok('siguiente visita: la portada lleva a formigal.html');
  else mal(`siguiente visita: la portada se queda en ${pf.url()}`);
  // …y elegir «baq» devuelve a Baqueira, sin parámetros en la dirección.
  await eligeEn('baq');
  await pf.waitForFunction(() => document.querySelectorAll('#resumenes [data-sector]').length > 0,
    null, { timeout: 15000 }).catch(() => {});
  const vuelta = await pf.evaluate(() => [location.search, document.getElementById('nombreEstacion')?.textContent,
    document.querySelectorAll('#resumenes button[data-sector]').length]);
  if (vuelta[0] === '' && vuelta[1] === 'Baqueira Beret' && vuelta[2] === 4) ok('la elección vuelve a Baqueira (sin parámetros en la dirección)');
  else mal(`vuelta a Baqueira: ${JSON.stringify(vuelta)}`);
  for (const e of erroresF) mal(`consola (Formigal): ${e}`);
  await ctxF.close();

  console.log('\n8c bis. Primera visita: elegir estación');
  // Con un navegador «de persona»: a los robots (y al Chromium sin pantalla,
  // que se anuncia «HeadlessChrome») no se les pone la pantalla delante.
  const ctxP = await abreContexto(navegador, { viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const pp = await ctxP.newPage();
  const erroresP = [];
  pp.on('pageerror', e => erroresP.push(String(e)));
  await pp.goto(raiz, { waitUntil: 'networkidle' });
  await pp.waitForSelector('dialog.mu-eleccion[open]', { timeout: 8000 }).catch(() => {});
  const vp = await pp.evaluate(() => {
    const d = document.querySelector('dialog.mu-eleccion[open]');
    return d && {
      titulo: d.querySelector('h1')?.textContent, hay: d.querySelectorAll('.mu-el__func').length,
      foto: d.querySelector('.mu-el__foto')?.naturalWidth || 0,
      cerrar: !d.querySelector('[data-cierra]').hidden,
      zonas: [...d.querySelectorAll('.mu-el__zcab h2')].map(h => h.textContent),
      tarjetas: d.querySelectorAll('.mu-el-est').length,
      ancho: document.documentElement.scrollWidth,
    };
  });
  if (vp && /El tiempo cambia/.test(vp.titulo) && vp.hay === 4 && !vp.cerrar) ok('primera visita: el lema, las cuatro funcionalidades y sin «Cerrar»');
  else mal(`primera visita: ${JSON.stringify(vp)}`);
  if (vp && vp.zonas[0] === 'Pirineo catalán' && vp.tarjetas >= 6) ok(`primera visita: ${vp.tarjetas} estaciones en ${vp.zonas.join(', ')}`);
  else mal(`primera visita: zonas ${JSON.stringify(vp?.zonas)}`);
  if (vp && vp.foto >= 1600) ok(`primera visita: la foto del libro, ${vp.foto} px de ancho`);
  else mal(`primera visita: foto de ${vp?.foto} px`);
  if (vp && vp.ancho <= 390) ok('primera visita: cabe en 390 px');
  else mal(`primera visita: ancho ${vp?.ancho}`);
  // Todas las estaciones a un toque y a la vista, sin escribir ni bajar.
  const directas = await pp.evaluate(() => [...document.querySelectorAll('.mu-el__directas button')]
    .map(b => [b.textContent, b.getBoundingClientRect().bottom <= innerHeight, b.offsetHeight >= 44]));
  if (directas.length === vp?.tarjetas && directas.every(d => d[1] && d[2])) ok(`primera visita: ${directas.length} estaciones a un toque en la primera pantalla`);
  else mal(`primera visita, estaciones directas: ${JSON.stringify(directas)}`);
  // Lo que no está en COTA no acaba en un desplegable vacío.
  await pp.fill('#elBusca', 'la molina');
  const nada = await pp.evaluate(() => [document.querySelector('.mu-el__sugnada')?.textContent, document.querySelectorAll('#elSugerencias [role="option"]').length,
    document.querySelectorAll('#elSugerencias [aria-selected="true"]').length]);
  if (/no tiene «la molina»/.test(nada[0]) && nada[1] === vp?.tarjetas && nada[2] === 0) ok('buscador de la portada: sin resultado, propone las que hay y no elige ninguna');
  else mal(`buscador sin resultado: ${JSON.stringify(nada)}`);
  // El acierto sale del fichero medido, o no sale.
  const prueba = await pp.evaluate(async () => {
    const a = await (await fetch('datos/acierto.json')).json(), s = document.querySelector('[data-prueba]');
    return { debe: a.suficiente_para_decidir, hay: !s.hidden, pct: Math.round(a.cota.temperatura.acierto_2c_pct), dd: s.querySelector('dd')?.textContent };
  });
  if (prueba.debe === prueba.hay && (!prueba.hay || prueba.dd === `${prueba.pct} %`)) ok(`primera visita: acierto ${prueba.hay ? prueba.dd : 'oculto, faltan días'}`);
  else mal(`primera visita, acierto: ${JSON.stringify(prueba)}`);
  // El buscador de la portada: desplegable al escribir; «anay» es un sector.
  await pp.fill('#elBusca', 'anay');
  const sug = await pp.evaluate(() => ({
    abierto: document.getElementById('elBusca').getAttribute('aria-expanded'),
    ops: [...document.querySelectorAll('#elSugerencias [role="option"]')].map(li => li.innerText.replace(/\s+/g, ' ')),
  }));
  if (sug.abierto === 'true' && sug.ops.length === 1 && /Formigal/.test(sug.ops[0]) && /Anayet/.test(sug.ops[0])) ok('buscador de la portada: «anay» propone Formigal, sector Anayet');
  else mal(`buscador de la portada: ${JSON.stringify(sug)}`);
  await pp.keyboard.press('Escape');   // cierra el desplegable
  await pp.keyboard.press('Escape');
  if (await pp.$('dialog.mu-eleccion[open]')) ok('primera visita: Esc no la cierra');
  else mal('primera visita: Esc la cerró sin elegir');
  // Las demostraciones: pulsar un paso cambia la pantalla y la deja quieta.
  const demo = await pp.evaluate(async () => {
    const a = document.querySelector('[data-demo="travesia"]');
    const imgs = a.querySelectorAll('.mu-el__marco img');
    a.querySelector('[data-paso="3"]').click();
    await new Promise(r => setTimeout(r, 4500));
    return { pasos: document.querySelectorAll('[data-paso]').length, imgs: imgs.length,
      activa: [...imgs].findIndex(i => i.classList.contains('is-activa')),
      pulsado: a.querySelector('[aria-pressed="true"]')?.dataset.paso, alt: imgs[3].alt };
  });
  if (demo.pasos === 13 && demo.imgs === 4 && demo.activa === 3 && demo.pulsado === '3' && /topográfico/.test(demo.alt)) ok('primera visita: 13 pasos; pulsar «Mapa» lo enseña y se queda ahí');
  else mal(`primera visita, demostraciones: ${JSON.stringify(demo)}`);
  // El desplegable del buscador sale por debajo, sin taparlo.
  await pp.evaluate(() => { document.querySelector('dialog.mu-eleccion').scrollTop = 0; document.querySelector('#elBusca').click(); });
  await pp.waitForTimeout(400);
  const hueco = await pp.evaluate(() => { const s = document.querySelector('.mu-el__sug'), c = document.querySelector('.mu-el__combo'); return s.hidden ? null : s.getBoundingClientRect().top - c.getBoundingClientRect().bottom; });
  if (hueco !== null && hueco >= 0 && hueco < 20) ok('primera visita: el desplegable no tapa el buscador');
  else mal(`primera visita, desplegable: hueco ${hueco}`);
  await pp.keyboard.press('Escape');
  // Y en la propia pantalla: cada punto lleva a su paso y sólo se ven los suyos.
  const toca = await pp.evaluate(async () => {
    const malos = [];
    for (const a of document.querySelectorAll('[data-demo]')) for (const b of a.querySelectorAll('.mu-el__punto')) {
      a.querySelector(`[data-paso="${b.dataset.de}"]`).click();
      if (b.hidden) malos.push('escondido');
      b.click();
      if (a.querySelector('[aria-pressed="true"]').dataset.paso !== b.dataset.ir) malos.push(`${a.dataset.demo} ${b.dataset.de}→${b.dataset.ir}`);
      if ([...a.querySelectorAll('.mu-el__punto:not([hidden])')].some(x => x.dataset.de !== b.dataset.ir)) malos.push('puntos de otro paso');
    }
    return { n: document.querySelectorAll('.mu-el__punto').length, malos };
  });
  if (toca.n >= 13 && !toca.malos.length) ok(`primera visita: ${toca.n} puntos que se pulsan en las pantallas`);
  else mal(`primera visita, puntos: ${JSON.stringify(toca)}`);
  await pp.screenshot({ path: path.join(SALIDA, 'eleccion.png'), fullPage: false });
  // Quien llega de un buscador va a Baqueira sin pantalla delante.
  const pg = await ctxP.newPage();
  await pg.goto(raiz, { waitUntil: 'networkidle', referer: 'https://www.google.com/' });
  await pg.waitForTimeout(800);
  if (!(await pg.$('dialog.mu-eleccion[open]'))) ok('desde Google: sin pantalla de elección');
  else mal('desde Google: sale la pantalla de elección');
  for (const e of erroresP) mal(`consola (primera visita): ${e}`);
  await ctxP.close();

  console.log('\n8d. Tercera estación: Sierra Nevada');
  const ctxS = await abreContexto(navegador, { viewport: { width: 1440, height: 900 } });
  const ps = await ctxS.newPage();
  const erroresS = [];
  ps.on('console', x => { if (x.type() === 'error' && !soloVercel(x)) erroresS.push(x.text()); });
  ps.on('pageerror', e => erroresS.push(String(e)));
  await ps.goto(`${raiz}?estacion=sierra-nevada`, { waitUntil: 'networkidle' });
  await ps.waitForFunction(() => document.querySelectorAll('#resumenes [data-sector]').length > 0,
    null, { timeout: 15000 }).catch(() => {});
  const vs = await ps.evaluate(() => ({
    nombre: document.getElementById('nombreEstacion')?.textContent,
    tarjetas: document.querySelectorAll('#resumenes button[data-sector]').length,
    lamina: [...document.querySelectorAll('.mu-lamina')].find(i => i.style.opacity === '1')?.src || '',
    menu: [...document.querySelectorAll('.mu-nav a')].filter(a => !a.hidden).map(a => a.textContent.trim()),
  }));
  if (vs.nombre === 'Sierra Nevada' && vs.tarjetas === 5) ok('Sierra Nevada: título y cinco sectores');
  else mal(`Sierra Nevada: «${vs.nombre}» con ${vs.tarjetas} sectores`);
  // La cámara mira al sudeste: en el dibujo el norte queda a la izquierda y algo abajo.
  const giroN = await ps.evaluate(() => document.querySelector('.mu-norte span').style.transform);
  if (giroN === 'rotate(-99deg)') ok('Sierra Nevada: la flecha del norte sigue a la cámara');
  else mal(`Sierra Nevada: flecha del norte «${giroN}»`);
  if (vs.lamina.includes('sierra-nevada/relieve/')) ok('Sierra Nevada: lámina de relieve propia');
  else mal(`Sierra Nevada: lámina «${vs.lamina}»`);
  if (vs.menu.some(t => /Plan/.test(t)) && vs.menu.includes('Modelos') && vs.menu.some(t => /Travesía/.test(t))) ok(`Sierra Nevada: menú ${vs.menu.join(', ')}`);
  else mal(`Sierra Nevada: menú ${vs.menu.join(', ')}`);
  for (const [pag, espera] of [['plan', /Pradollano/], ['modelos', /Borreguiles/], ['webcams', /Borreguiles/]]) {
    await ps.goto(raiz.replace(/\/$/, `/${pag}.html?estacion=sierra-nevada`), { waitUntil: 'networkidle' });
    await ps.waitForFunction(x => new RegExp(x).test(document.body.innerText), espera.source, { timeout: 15000 }).catch(() => {});
    const t = await ps.evaluate(() => document.body.innerText);
    if (espera.test(t) && !/Bonaigua|Orri/.test(t)) ok(`${pag}.html enseña Sierra Nevada y nada de Baqueira`);
    else mal(`${pag}.html de Sierra Nevada: ${espera.test(t) ? 'nombra sectores de Baqueira' : 'no sale ' + espera}`);
  }
  for (const e of erroresS) mal(`consola (Sierra Nevada): ${e}`);
  await ctxS.close();
  if (sitio) {
    // El mismo día, abierta y cerrada: sólo cambia lo que dice su parte.
    const miraPlan = async abierta => {
      const c = await abreContexto(navegador, { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      const p = await c.newPage();
      if (!abierta) {
        await p.route('**/sierra-nevada/parte_atudem.json*', async ruta => {
          const r = await ruta.fetch();
          await ruta.fulfill({ response: r, json: { ...await r.json(), abierta: false, rotulo: 'Estación cerrada' } });
        });
      }
      await p.goto(raiz.replace(/\/$/, '/plan.html?estacion=sierra-nevada'), { waitUntil: 'networkidle' });
      await p.waitForFunction(() => document.querySelector('#ruta .rt-linea, #ruta .rt-espera:not([aria-busy]) p'), null, { timeout: 30000 }).catch(() => {});
      const v = await p.evaluate(() => ({
        salidas: [...document.querySelectorAll('#ruta button, #ruta option')].map(b => b.textContent.trim()).filter(t => /Pradollano|Peñones/.test(t)),
        titular: document.querySelector('#ruta .rt-res .mu-cap__tit')?.textContent || '',
        etapas: document.querySelectorAll('#ruta .rt-linea .rt-bloque__cab').length,
        nota: document.querySelector('#ruta .rt-espera p')?.textContent || '',
      }));
      await c.close();
      return v;
    };
    const abre = await miraPlan(true), cierra = await miraPlan(false);
    if (abre.etapas > 0 && abre.salidas.length === 2) ok(`Sierra Nevada abierta: plan de ${abre.etapas} etapas, «${abre.titular}», saliendo de ${abre.salidas.join(' o ')}`);
    else mal(`Sierra Nevada abierta: ${JSON.stringify(abre)}`);
    if (!cierra.etapas && cierra.titular === 'La estación está cerrada' && /parte de la estación/.test(cierra.nota) && cierra.salidas.length === 2) ok('Sierra Nevada cerrada según su parte: lo dice y no propone recorrido');
    else mal(`Sierra Nevada cerrada: ${JSON.stringify(cierra)}`);
  }

}

/* ----------------------------------------------------- planifica tu travesía */

/** Un dedo (o dos) que baja, se arrastra `dy` px y se levanta: toques de
 *  verdad, que el navegador reparte entre la página y el mapa. */
async function arrastra(pagina, x, y, dy, dedos = 1) {
  const cdp = await pagina.context().newCDPSession(pagina);
  const puntos = d => Array.from({ length: dedos }, (_, i) => ({ x: x + i * 70, y: y + d, id: i }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: puntos(0) });
  for (let k = 1; k <= 12; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: puntos(dy * k / 12) });
    await pagina.waitForTimeout(25);
  }
  await pagina.waitForTimeout(120);        // quieto antes de soltar: sin inercia
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function planifica(navegador) {
  console.log('\n8e. Planifica tu travesía');
  const raiz = URL.replace(/\/?(\?.*)?$/, '/');
  const errores = [];
  // El boletín, el guardado de ese día; con `boletinCaido`, sin respuesta.
  const abre = async (opciones, { boletinCaido = false } = {}) => {
    const c = await abreContexto(navegador, opciones);
    if (sitio || boletinCaido) {
      await c.route('https://bpa.icgc.cat/**', r => (boletinCaido ? r.abort()
        : r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: boletin() })));
    }
    const p = await c.newPage();
    p.on('console', x => {
      if (x.type() === 'error' && !soloVercel(x) && !(boletinCaido && /bpa\.icgc/.test(x.location()?.url || ''))) errores.push(x.text());
    });
    p.enVuelo = new Set();
    p.on('request', x => p.enVuelo.add(x));
    for (const fin of ['requestfinished', 'requestfailed']) p.on(fin, x => p.enVuelo.delete(x));
    p.on('pageerror', e => errores.push(String(e)));
    return p;
  };
  // Irse de la página con teselas a medio bajar las corta, y MapLibre lo
  // apunta como error: se espera a que no quede ninguna.
  const calma = async p => {
    for (let k = 0, quieto = 0; k < 150 && quieto < 5; k++) { quieto = p.enVuelo.size ? 0 : quieto + 1; await p.waitForTimeout(100); }
  };
  const conMapa = p => p.waitForFunction(() => !document.getElementById('mapaCargando') && document.querySelector('#mapaML .maplibregl-marker'),
    null, { timeout: 60000 }).then(() => true, () => false);
  const elige = (p, destino) => p.locator('.pl-destino', { hasText: destino }).locator('button[data-paso]').first().click();

  const grafo = await (await fetch(`${raiz}datos/travesia_grafo.json`)).json();
  const tramoDe = new Map(grafo.tramos.map(t => [t.id, t]));
  /** Lo que tiene que decir el resumen, sumado aquí desde el grafo. */
  const sumaDe = url => {
    const pasos = new globalThis.URL(url).searchParams.get('ruta').split(';').at(-1).split('|')[1].split(',').filter(Boolean)
      .map(x => x.split('~')).map(([id, s]) => ({ t: tramoDe.get(id), s: Number(s) }));
    const suma = f => pasos.reduce((a, x) => a + f(x), 0);
    return { km: suma(x => x.t.largo_m) / 1000, sube: suma(x => (x.s > 0 ? x.t.sube_m : x.t.baja_m)), baja: suma(x => (x.s > 0 ? x.t.baja_m : x.t.sube_m)) };
  };
  const num = t => Number(String(t).replace(/\./g, '').replace(',', '.'));
  const enMin = t => { const m = /^(\d\d):(\d\d)$/.exec(t); return m ? m[1] * 60 + +m[2] : NaN; };
  // Las cifras se mueven hasta su valor nuevo (0,4 s, o más sin GPU): se leen
  // cuando llevan medio segundo quietas.
  const quietas = p => p.waitForFunction(() => {
    const t = [...document.querySelectorAll('#recorrido [data-kpi]')].map(e => e.textContent).join('|');
    if (window.__kpi !== t) { window.__kpi = t; window.__kpiDesde = performance.now(); }
    return t && performance.now() - window.__kpiDesde > 500;
  }, null, { timeout: 20000, polling: 100 }).catch(() => mal('las cifras del recorrido no se quedan quietas'));
  const lee = async p => (await quietas(p), p.evaluate(() => {
    const kpi = k => document.querySelector(`#recorrido [data-kpi="${k}"]`)?.textContent ?? null;
    return {
      paradas: [...document.querySelectorAll('.pl-parada')].map(li => ({
        nombre: li.querySelector('h3').firstChild.textContent.trim(), hora: li.querySelector('.pl-hora').textContent,
        tiempo: li.querySelectorAll('.pl-tiempo li').length, sinDatos: !!li.querySelector('.pl-sindatos') })),
      kpi: Object.fromEntries(['km', 'sube', 'baja', 'dur', 'zmax', 'llega'].map(k => [k, kpi(k)])),
      perfil: document.querySelectorAll('#perfil2 polygon').length,
      claves: [...document.querySelectorAll('.pl-claves b')].map(b => b.textContent),
    };
  }));

  // --- Escritorio: elegir salida y paradas
  const p = await abre({ viewport: { width: 1440, height: 900 } });
  await p.goto(`${raiz}planifica.html`, { waitUntil: 'load' });
  await p.waitForSelector('#ruta [data-salida]', { timeout: 20000 });
  const salidas = await p.evaluate(() => [...document.querySelectorAll('.pl-opcion[data-salida]')].map(b => b.innerText.replace(/\s+/g, ' ')));
  if (salidas.length === 8 && salidas.every(t => /A las 08:00: −?\d+ °C/.test(t))) ok(`${salidas.length} salidas, cada una con su tiempo a las 8:00`);
  else mal(`salidas: ${salidas.length}, «${salidas.find(t => !/A las 08:00: −?\d+ °C/.test(t)) || salidas[0]}»`);
  await p.locator('.pl-opcion[data-salida]', { hasText: 'Pònt deth Ressèc' }).click();
  await elige(p, 'Cabana de Rius');
  await elige(p, 'Refugi dera Restanca');
  const r = await lee(p), url1 = p.url();
  const nombres = r.paradas.map(x => x.nombre).join(' → ');
  if (nombres === 'Pònt deth Ressèc → Cabana de Rius → Refugi dera Restanca') ok(`recorrido: ${nombres}`);
  else mal(`recorrido: «${nombres}»`);
  const horas = r.paradas.map(x => enMin(x.hora));
  if (horas[0] === 480 && horas.every((h, i) => !i || h > horas[i - 1])) ok(`horas de paso: ${r.paradas.map(x => x.hora).join(', ')}`);
  else mal(`horas de paso: ${r.paradas.map(x => x.hora).join(', ')}`);
  if (r.paradas.every(x => x.tiempo === 4 && !x.sinDatos)) ok('cada parada con su temperatura, viento, visibilidad y cielo');
  else mal(`tiempo en las paradas: ${JSON.stringify(r.paradas)}`);

  // Las cifras, contra la suma hecha aquí con los tramos del grafo.
  const s = sumaDe(url1);
  if (r.kpi.km === s.km.toFixed(1).replace('.', ',') && num(r.kpi.sube) === s.sube && num(r.kpi.baja) === s.baja) ok(`cifras: ${r.kpi.km} km, +${r.kpi.sube} m y −${r.kpi.baja} m, las que suman sus tramos`);
  else mal(`cifras: ${JSON.stringify(r.kpi)} y los tramos suman ${JSON.stringify(s)}`);
  const dur = /^(?:(\d+) h ?)?(?:(\d+) min)?$/.exec(r.kpi.dur || '');
  const durMin = dur ? (dur[1] || 0) * 60 + +(dur[2] || 0) : NaN;
  if (r.kpi.llega === r.paradas.at(-1).hora && Math.abs(enMin(r.kpi.llega) - 480 - durMin) <= 1) ok(`llegada a las ${r.kpi.llega}: ${r.kpi.dur} desde las 8:00`);
  else mal(`llegada ${r.kpi.llega} con ${r.kpi.dur} de duración y la última parada a las ${r.paradas.at(-1).hora}`);
  if (num(r.kpi.zmax) >= 2000 && num(r.kpi.zmax) <= 2100) ok(`altitud máxima ${r.kpi.zmax} m, la de la Restanca`);
  else mal(`altitud máxima ${r.kpi.zmax} m con el refugio a 2.010`);
  if (r.perfil > 0 && ['Pònt deth Ressèc', 'Cabana de Rius', 'Refugi dera Restanca', 'Punto más alto'].every(x => r.claves.includes(x))) ok(`perfil dibujado y puntos clave: ${r.claves.join(', ')}`);
  else mal(`perfil de ${r.perfil} trozos y puntos clave ${r.claves.join(', ')}`);

  // El recorrido, también en el mapa: las tres paradas y la línea.
  if (await conMapa(p)) {
    await p.waitForTimeout(2500);
    const enMapa = await p.evaluate(() => [...document.querySelectorAll('#mapaML .plm-parada .plm-txt')].map(t => t.textContent.trim()));
    if (['Pònt deth Ressèc', 'Cabana de Rius', 'Refugi dera Restanca'].every(x => enMapa.includes(x))) ok(`en el mapa: ${enMapa.join(', ')}`);
    else mal(`paradas en el mapa: ${enMapa.join(', ')}`);
    // Los colores de las bandas de pendiente sólo los lleva la ruta: sin
    // teselas (son un punto liso) y con la capa de pendientes apagada.
    // Las marcas y la cabecera se esconden: también llevan azul.
    await p.uncheck('#optPendientes');
    await p.screenshot({ path: path.join(SALIDA, 'planifica.png') });
    await p.addStyleTag({ content: '#mapaML .maplibregl-marker, .mu-cabecera { visibility: hidden !important }' });
    const pinta = async () => {
      await p.waitForTimeout(700);
      const png = (await p.locator('#mapaML').screenshot()).toString('base64');
      return p.evaluate(async b64 => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const bandas = [[27, 110, 243], [245, 158, 11], [239, 68, 68], [124, 58, 237]];
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (bandas.some(b => Math.abs(d[i] - b[0]) + Math.abs(d[i + 1] - b[1]) + Math.abs(d[i + 2] - b[2]) < 45)) n++;
        return n;
      }, png);
    };
    const conRuta = await pinta();
    await p.evaluate(() => document.querySelector('[data-accion="otra"]').click());
    const sinRuta = await pinta();
    if (conRuta > 400 && sinRuta < 40) ok(`la ruta se dibuja en el mapa (${conRuta} píxeles suyos; sin ruta, ${sinRuta})`);
    else mal(`la ruta no se ve en el mapa: ${conRuta} píxeles con ella y ${sinRuta} sin ella`);
    await calma(p);
    await p.goto(url1, { waitUntil: 'load' });
    await p.waitForSelector('.pl-parada');
  } else mal('el mapa de Planifica no ha cargado');

  // Aludes: el grado del boletín de Arán, con número y nombre.
  const bol = JSON.parse(boletin()).find(z => z.id_zona == 1);
  await p.waitForSelector('#aludes .tr-grado', { timeout: 10000 }).catch(() => {});
  const aludes = await p.evaluate(() => document.getElementById('aludes').innerText.replace(/\s+/g, ' '));
  if (!sitio) aviso('boletín de aludes: el del día, sin comprobar el grado');
  else if (aludes.includes(`Peligro de aludes ${bol.grau_perill_primari} (Notable)`)) ok(`boletín del ICGC en su zona: grado ${bol.grau_perill_primari} (Notable)`);
  else mal(`boletín de aludes: «${aludes.slice(0, 160)}»`);

  // Otro día, otro ritmo y noche en el refugio.
  await p.click('#dias button:nth-child(2)');
  const otro = await p.evaluate(() => [new URLSearchParams(location.search).get('dia'), document.querySelector('#dias [aria-pressed="true"]').dataset.dia,
    document.querySelectorAll('.pl-sindatos').length]);
  if (otro[0] && otro[0] === otro[1] && !otro[2]) ok(`cambiar de día: ${otro[0]}, con su previsión y en la dirección`);
  else mal(`cambiar de día: ${JSON.stringify(otro)}`);
  await p.click('#ritmos [data-ritmo="rapido"]');
  const rapido = await lee(p);
  if (enMin(rapido.paradas.at(-1).hora) < horas.at(-1)) ok(`ritmo rápido: se llega a las ${rapido.paradas.at(-1).hora} en vez de a las ${r.kpi.llega}`);
  else mal(`ritmo rápido: se llega a las ${rapido.paradas.at(-1).hora}`);
  await p.click('#ritmos [data-ritmo="normal"]');
  await p.click('#dias button:nth-child(1)');
  await p.click('[data-accion="duermo"]');
  await elige(p, 'Tuc des Monges');
  const dia2 = await lee(p), url2 = p.url();
  const pest = await p.evaluate(() => [...document.querySelectorAll('.pl-pestanas button')].map(b => b.getAttribute('aria-pressed')));
  if (pest.join() === 'false,true' && dia2.paradas.map(x => x.nombre).join(' → ') === 'Refugi dera Restanca → Tuc des Monges' && dia2.paradas.every(x => !x.sinDatos)) ok(`duermo en la Restanca: el día 2 sale de allí, ${dia2.paradas.map(x => x.nombre).join(' → ')}`);
  else mal(`día 2: ${JSON.stringify([pest, dia2.paradas])}`);

  // La dirección lleva la ruta entera: otro navegador ve lo mismo.
  const q = await abre({ viewport: { width: 1440, height: 900 } }, { boletinCaido: true });
  await q.goto(url2, { waitUntil: 'load' });
  await q.waitForSelector('.pl-parada', { timeout: 20000 }).catch(() => {});
  const copia = await lee(q);
  if (JSON.stringify([copia.paradas, copia.kpi]) === JSON.stringify([dia2.paradas, dia2.kpi])) ok('la dirección compartida abre la misma ruta en otro navegador');
  else mal(`dirección compartida: ${JSON.stringify(copia.paradas)} en vez de ${JSON.stringify(dia2.paradas)}`);
  // Sin boletín, ni grado ni calma.
  const sinBol = await q.evaluate(() => [document.getElementById('aludes').innerText.replace(/\s+/g, ' '), document.querySelectorAll('#aludes .tr-grado').length]);
  if (/sin datos \(no se ha podido leer\)/.test(sinBol[0]) && !sinBol[1]) ok('sin respuesta del ICGC, dice que no hay datos y no da grado');
  else mal(`sin respuesta del ICGC: «${sinBol[0].slice(0, 160)}»`);
  // De Travesía a Planifica y vuelta (D-22).
  await conMapa(q); await calma(q);
  await q.goto(`${raiz}travesia.html?cima=Montardo`, { waitUntil: 'load' });
  await q.waitForSelector('a.tr-planifica', { timeout: 20000 }).catch(() => {});
  await calma(q);
  // Clic del DOM: con el 3D dibujándose sin GPU, el del ratón espera de más.
  await Promise.all([q.waitForURL(/planifica\.html/, { timeout: 30000 }), q.evaluate(() => document.querySelector('a.tr-planifica').click())]).catch(e => mal(`de Travesía a Planifica: ${e.message.split('\n')[0]}`));
  await q.waitForSelector('.pl-filtro', { timeout: 20000 }).catch(() => {});
  const filtro = await q.evaluate(() => [document.querySelector('.pl-filtro')?.textContent.replace(/\s+/g, ' ').trim(),
    [...document.querySelectorAll('.pl-opcion[data-salida] b')].map(b => b.textContent)]);
  if (/Montardo/.test(filtro[0]) && filtro[1].includes('Pònt deth Ressèc')) ok(`desde la ficha del Montardo, las ${filtro[1].length} salidas que llegan a él`);
  else mal(`desde la ficha del Montardo: ${JSON.stringify(filtro)}`);
  await conMapa(q); await calma(q);
  await q.context().close();
  await conMapa(p); await calma(p);
  await p.context().close();

  // --- Teléfono: el mapa no atrapa el dedo y se amplía
  console.log('\n8e bis. Planifica en el teléfono');
  const t = await abre({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await t.goto(url1, { waitUntil: 'load' });
  await t.waitForSelector('.pl-parada', { timeout: 20000 });
  const tl = await lee(t);
  const ancho = await t.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  if (JSON.stringify(tl.kpi) === JSON.stringify(r.kpi) && ancho[0] <= ancho[1]) ok('en el teléfono, las mismas cifras y sin desbordar');
  else mal(`en el teléfono: ${JSON.stringify(tl.kpi)}, ${ancho[0]} px en ${ancho[1]}`);
  if (!(await conMapa(t))) mal('el mapa de Planifica no ha cargado en el teléfono');
  await t.waitForTimeout(2000);
  await t.evaluate(() => { const m = document.getElementById('mapa').getBoundingClientRect(); scrollTo(0, scrollY + m.top - 200); });
  await t.waitForTimeout(500);
  /** Dónde está la página, y dónde la salida dentro del mapa (si el mapa se
   *  mueve o cambia de escala, cambia). */
  const ahora = () => t.evaluate(() => {
    const m = document.getElementById('mapa').getBoundingClientRect(), n = [...document.querySelectorAll('#mapaML .plm-parada .plm-num')].map(e => e.getBoundingClientRect());
    return { y: scrollY, mapa: n.map(b => [Math.round(b.left - m.left), Math.round(b.top - m.top)]), caja: { x: m.left, y: m.top, w: m.width, h: m.height } };
  });
  // Se lee cuando página y mapa llevan medio segundo parados.
  const donde = async () => {
    let antes = await ahora();
    for (let k = 0, igual = 0; k < 60 && igual < 2; k++) {
      await t.waitForTimeout(250);
      const d = await ahora();
      igual = JSON.stringify(d) === JSON.stringify(antes) ? igual + 1 : 0;
      antes = d;
    }
    return antes;
  };
  const movido = (a, b) => Math.max(...a.mapa.map((v, i) => Math.hypot(v[0] - b.mapa[i][0], v[1] - b.mapa[i][1])));
  const enMedio = d => [d.caja.x + d.caja.w * 0.4, d.caja.y + d.caja.h * 0.7];
  const a0 = await donde();
  await arrastra(t, ...enMedio(a0), -220);
  const a1 = await donde();
  if (a1.y - a0.y > 150 && movido(a0, a1) < 3) ok(`un dedo sobre el mapa mueve la página (${Math.round(a1.y - a0.y)} px) y el mapa se queda quieto`);
  else mal(`un dedo sobre el mapa: la página se mueve ${Math.round(a1.y - a0.y)} px y el mapa ${Math.round(movido(a0, a1))}`);
  await t.evaluate(y => scrollTo(0, y), a0.y);
  const a2 = await donde();
  await arrastra(t, ...enMedio(a2), -120, 2);
  const a3 = await donde();
  if (movido(a2, a3) > 40) ok(`dos dedos mueven el mapa (${Math.round(movido(a2, a3))} px)`);
  else mal(`dos dedos: el mapa sólo se mueve ${Math.round(movido(a2, a3))} px`);

  await t.tap('#ampliar');
  await t.waitForTimeout(1500);
  const estadoMapa = () => t.evaluate(() => {
    const c = document.querySelector('.pl-mapa-caja'), r = c.getBoundingClientRect(), m = document.getElementById('mapa').getBoundingClientRect(), b = document.getElementById('ampliar');
    const rb = b.getBoundingClientRect();
    return { ampliado: c.classList.contains('is-ampliado'), llena: r.left <= 0 && r.top <= 0 && r.width >= innerWidth && r.height >= innerHeight,
      alto: Math.round(m.height), boton: b.textContent, dedo: b.offsetHeight, aMano: b.contains(document.elementFromPoint(rb.left + rb.width / 2, rb.top + rb.height / 2)),
      detras: document.getElementById('ruta').closest('[inert]') !== null, foco: document.activeElement === b };
  });
  const g = await estadoMapa();
  if (g.ampliado && g.llena && g.alto > 500 && g.detras) ok(`«Ampliar mapa» lo abre a toda la pantalla (${g.alto} px de mapa)`);
  else mal(`mapa ampliado: ${JSON.stringify(g)}`);
  if (g.boton === 'Cerrar mapa' && g.aMano && g.dedo >= 44) ok('ampliado, «Cerrar mapa» queda a mano y mide 44 px');
  else mal(`botón del mapa ampliado: ${JSON.stringify(g)}`);
  await t.screenshot({ path: path.join(SALIDA, 'planifica-movil-mapa.png') });
  const b0 = await donde();
  await arrastra(t, ...enMedio(b0), -120);
  const b1 = await donde();
  if (movido(b0, b1) > 40 && Math.abs(b1.y - b0.y) < 2) ok(`ampliado, un dedo sí mueve el mapa (${Math.round(movido(b0, b1))} px) y la página no`);
  else mal(`ampliado, un dedo: el mapa se mueve ${Math.round(movido(b0, b1))} px y la página ${Math.round(b1.y - b0.y)}`);
  await t.tap('#ampliar');
  await t.waitForTimeout(800);
  const f = await estadoMapa(), b2 = await donde();
  if (!f.ampliado && f.boton === 'Ampliar mapa' && !f.detras && f.foco && Math.abs(b2.y - b0.y) < 2) ok('«Cerrar mapa» vuelve a la página, donde estaba');
  else mal(`al cerrar el mapa: ${JSON.stringify(f)}, la página en ${b2.y} y estaba en ${b0.y}`);
  await calma(t);
  await t.context().close();

  for (const e of errores) mal(`consola (Planifica): ${e.split('\n')[0]}`);
}

(async () => {
  if (!URL) {
    sitio = await montaSitio();
    sitio.montado = Date.now();
    URL = sitio.url;
    console.log(`Sitio de prueba en ${URL}, con el reloj a las ${new Date(sitio.instante).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}`);
  }
  fs.mkdirSync(SALIDA, { recursive: true });
  const navegador = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const [id, prueba] of [['portada', portada], ['paginas', estaciones], ['planifica', planifica]]) {
      if (SOLO && SOLO !== id) continue;
      const t0 = Date.now();
      // Que un bloque se rompa a medias es un fallo más, y los demás siguen.
      await prueba(navegador).catch(e => mal(`${id}: se ha parado en «${String(e.message || e).split('\n').slice(0, 3).join(' ')}»`));
      console.log(`\n   (${id}: ${Math.round((Date.now() - t0) / 1000)} s)`);
    }
  } finally {
    await navegador.close();
    sitio?.cierra();
  }
  console.log(`\n${'='.repeat(62)}`);
  console.log(`Fallos: ${fallos.length}   Avisos: ${avisos.length}`);
  for (const f of fallos) console.log(`  ✗ ${f}`);
  for (const a of avisos) console.log(`  ! ${a}`);
  console.log(`Capturas en ${SALIDA}`);
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
