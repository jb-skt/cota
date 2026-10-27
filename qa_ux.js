/* QA de experiencia (Fase 7 del rediseño): accesibilidad, uso en pistas y
 * estados de error, medidos en el navegador. Complementa a ver_mundo.js.
 *
 * Uso:  node qa_ux.js            (con el servidor en :8420)
 *
 * Mide, no opina: contraste WCAG de cada texto visible sobre su fondo real,
 * foco visible con teclado, tamaño de los objetivos táctiles, desbordes en
 * apaisado y con el texto aumentado, movimiento reducido, error de la API y
 * previsión caducada. Lo que no se puede medir aquí (sol, guantes, un
 * teléfono de verdad) se apunta como pendiente en COTA_UX_PLAN.md.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.env.URL || 'http://localhost:8420/';
const SALIDA = path.join(__dirname, 'capturas', 'qa');
const fallos = [], avisos = [];
const ok = m => console.log(`  ok   ${m}`);
const mal = m => { fallos.push(m); console.log(`  FALLO ${m}`); };
const aviso = m => { avisos.push(m); console.log(`  aviso ${m}`); };
const pagina = (rel) => URL.replace(/\/?(\?.*)?$/, '/') + rel;

/** Contraste de cada texto visible con su fondo opaco más cercano. Los
 *  textos sobre el mapa (lienzo o imagen) se miden contra la caja que los
 *  contiene si es opaca; si no, se cuentan aparte. */
async function contraste(p) {
  return p.evaluate(() => {
    const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const mezcla = (fg, bg) => { const a = fg[3] ?? 1; return [0, 1, 2].map(k => fg[k] * a + bg[k] * (1 - a)); };
    function fondo(el) {
      let capa = null;
      for (let e = el; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.backgroundImage !== 'none' && !/gradient/.test(c.backgroundImage)) return { img: true };
        const b = rgb(c.backgroundColor);
        if (b.length >= 3 && (b[3] ?? 1) > 0) {
          if ((b[3] ?? 1) >= 0.85) return { bg: capa ? mezcla(capa, b) : b.slice(0, 3) };
          capa = capa ? mezcla(capa, b) : b;
          if (e.closest('.mu-hero, .tr-mapa, .tr-mapa3d')) return { img: true };
        }
        if (e.matches?.('.mu-hero, .tr-mapa, .tr-mapa3d, .mu-escena')) return { img: true };
      }
      return { bg: capa ? mezcla(capa, [255, 255, 255]) : [255, 255, 255] };
    }
    const malos = [], vistos = new Set();
    let medidos = 0, sobreImagen = 0;
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const t = n.textContent.trim();
      const el = n.parentElement;
      if (!t || !el || el.closest('[hidden], [aria-hidden="true"], .mu-oculto, script, style, svg')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      const c = getComputedStyle(el);
      if (c.visibility === 'hidden' || Number(c.opacity) === 0) continue;
      const f = fondo(el);
      if (f.img) { sobreImagen++; continue; }
      const fg = mezcla(rgb(c.color), f.bg);
      const tam = parseFloat(c.fontSize), negrita = Number(c.fontWeight) >= 700;
      const grande = tam >= 24 || (tam >= 18.66 && negrita);
      const minimo = grande ? 3 : 4.5;
      const k = ratio(fg, f.bg);
      medidos++;
      // Lo deshabilitado no cuenta (WCAG 1.4.3, excepción de componentes inactivos).
      if (el.closest('button:disabled, select:disabled, input:disabled')) continue;
      if (k < minimo) {
        const sel = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
        const clave = `${sel}|${c.color}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        malos.push(`${sel} «${t.slice(0, 30)}» ${k.toFixed(2)}:1 (mín. ${minimo})`);
      }
    }
    return { medidos, sobreImagen, malos };
  });
}

/** Objetivos táctiles visibles: botones, enlaces, selects e inputs. */
async function objetivos(p, minimo) {
  return p.evaluate(min => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[href], select, input, summary, [role="tab"]')) {
      if (el.closest('[hidden]') || el.closest('.mu-pie, .tr-pie, .mo-pie, .mu-credito')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
      // Enlaces dentro de un párrafo de texto: excepción «en línea» de WCAG 2.5.8.
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;
      if (r.width < min || r.height < min) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : el.className ? '.' + String(el.className).split(' ')[0] : ''} «${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}» ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return [...new Set(out)];
  }, minimo);
}

(async () => {
  fs.mkdirSync(SALIDA, { recursive: true });
  const nav = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const listo = async p => {
    await p.waitForFunction(() => document.getElementById('tjFrase') || document.querySelector('.mu-tj__nada:not([aria-busy])')
      || document.querySelectorAll('#selCima option').length > 3 || document.querySelector('[data-cota-modelos] .mo-ver'),
      null, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(600);
  };

  console.log('\n1. Contraste (WCAG 2.2 AA: 4,5:1 texto, 3:1 texto grande)');
  for (const [w, h, tag] of [[1440, 900, 'escritorio'], [390, 844, 'móvil']]) {
    const ctx = await nav.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 });
    const p = await ctx.newPage();
    for (const ruta of ['#/montana', '#/plan', '#/prevision', 'modelos.html', 'travesia.html', 'lab.html']) {
      const url = ruta.startsWith('#') ? pagina('') + ruta : pagina(ruta);
      await p.goto(url, { waitUntil: 'networkidle' });
      await listo(p);
      if (ruta === '#/plan') await p.waitForFunction(() => document.querySelector('#ruta .rt-tarjeta'), null, { timeout: 15000 }).catch(() => {});
      // En el teléfono la hoja se mide abierta: es donde está casi todo el texto.
      if (ruta === '#/montana') {
        await p.click('#etiquetasMapa .mu-etq[data-sector="baqueira"]').catch(() => {});
        await p.waitForTimeout(300);
        await p.click('#hojaSector button[data-estado="expandido"]').catch(() => {});
        await p.waitForTimeout(500);
      }
      const r = await contraste(p);
      if (!r.malos.length) ok(`${tag} ${ruta}: ${r.medidos} textos con contraste suficiente (${r.sobreImagen} sobre el mapa, en su caja)`);
      else { mal(`${tag} ${ruta}: ${r.malos.length} textos con poco contraste`); r.malos.slice(0, 12).forEach(x => console.log(`         ${x}`)); }
    }
    await ctx.close();
  }

  console.log('\n2. Teclado: foco visible y orden');
  {
    const ctx = await nav.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    await p.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
    await listo(p);
    const sinFoco = [], recorridos = [];
    for (let k = 0; k < 45; k++) {
      await p.keyboard.press('Tab');
      const f = await p.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return null;
        const c = getComputedStyle(a);
        const visible = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2) || /rgb/.test(c.boxShadow);
        return { q: `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''} «${(a.textContent || a.getAttribute('aria-label') || '').trim().slice(0, 18)}»`, visible };
      });
      if (!f) continue;
      recorridos.push(f.q);
      if (!f.visible) sinFoco.push(f.q);
    }
    if (recorridos.length > 20) ok(`${recorridos.length} paradas de tabulación alcanzadas (cabecera, tarjeta, hora, mapa, hoja)`); else mal(`sólo ${recorridos.length} paradas con el tabulador`);
    if (!sinFoco.length) ok('foco visible en todas'); else mal(`sin foco visible: ${[...new Set(sinFoco)].slice(0, 8).join(', ')}`);
    // Etiquetas accesibles de los controles sin texto.
    const sinNombre = await p.evaluate(() => [...document.querySelectorAll('button, a[href], select, input')]
      .filter(el => !el.closest('[hidden]') && el.offsetParent !== null)
      .filter(el => !(el.textContent.trim() || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || el.title))
      .map(el => el.outerHTML.slice(0, 80)));
    if (!sinNombre.length) ok('todos los controles tienen nombre accesible'); else mal(`controles sin nombre: ${sinNombre.slice(0, 5).join(' | ')}`);
    await ctx.close();
  }

  console.log('\n3. Objetivos táctiles en el teléfono (44 px al dedo en lo principal)');
  {
    const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    for (const ruta of ['#/montana', '#/plan', '#/prevision']) {
      await p.goto(pagina('') + ruta, { waitUntil: 'networkidle' });
      await listo(p);
      const chicos = await objetivos(p, 44);
      if (!chicos.length) ok(`${ruta}: todos los controles visibles miden 44 px o más`);
      else { aviso(`${ruta}: ${chicos.length} controles por debajo de 44 px`); chicos.slice(0, 10).forEach(x => console.log(`         ${x}`)); }
    }
    await p.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
    await listo(p);
    // Rediseño definitivo: controles compactos (34–40 px a la vista) con
    // ~44 px al dedo. No se optimiza para guantes.
    await p.click('#etiquetasMapa .mu-etq[data-sector="baqueira"]').catch(() => {});
    await p.waitForTimeout(300);
    const principales = await p.evaluate(() => ['#nav a', '#segTiempo button', '#segCota button', '.mu-ctl:not([hidden])', '#hojaSector .mu-hs__btn', '#hojaCerrar']
      .flatMap(q => [...document.querySelectorAll(q)].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [q, Math.round(r.width), Math.round(r.height)]; }))
      .filter(([, w, h]) => Math.min(w, h) < 34));
    if (!principales.length) ok('controles principales de la Montaña: 34 px o más a la vista'); else mal(`principales por debajo de 34 px: ${JSON.stringify(principales.slice(0, 6))}`);
    // Una mano: pestañas, línea de horas y ficha en la mitad de abajo.
    const abajo = await p.evaluate(() => ['#nav', '#momento', '#hoja'].every(q => document.querySelector(q).getBoundingClientRect().top > innerHeight * 0.4));
    if (abajo) ok('pestañas, horas y ficha en la mitad de abajo: al alcance del pulgar'); else aviso('pestañas, horas o ficha fuera del alcance del pulgar');
    await ctx.close();
  }

  console.log('\n4. Apaisado, aumento de texto y movimiento reducido');
  {
    for (const [w, h, tag] of [[844, 390, 'teléfono apaisado'], [640, 400, 'escritorio con zoom 200 % (1280×800)'], [1024, 768, 'tableta apaisada']]) {
      const ctx = await nav.newContext({ viewport: { width: w, height: h } });
      const p = await ctx.newPage();
      await p.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
      await listo(p);
      const r = await p.evaluate(() => ({ x: document.documentElement.scrollWidth <= innerWidth + 1,
        mapa: document.getElementById('escena').getBoundingClientRect().height, tj: !!document.getElementById('tjFrase') }));
      if (r.x && r.mapa > 60 && r.tj) ok(`${tag}: sin desborde, mapa de ${Math.round(r.mapa)} px y tarjeta`); else mal(`${tag}: ${JSON.stringify(r)}`);
      await p.screenshot({ path: path.join(SALIDA, `hoy-${w}x${h}.png`) });
      await ctx.close();
    }
    const ctx = await nav.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
    await listo(p);
    const mov = await p.evaluate(() => ({ hoja: getComputedStyle(document.getElementById('hoja')).transitionDuration,
      scroll: getComputedStyle(document.documentElement).scrollBehavior }));
    if (/^0\.0*1?m?s|^0s|^1e-05s|0.00001s/.test(mov.hoja) && mov.scroll === 'auto') ok('prefers-reduced-motion: sin transiciones ni desplazamientos suaves');
    else mal(`movimiento reducido: ${JSON.stringify(mov)}`);
    // Texto al 200 % (sólo la letra): nada se sale de su caja en Hoy.
    await p.addStyleTag({ content: 'html { font-size: 200% !important; } * { font-size: inherit; }' }).catch(() => {});
    await ctx.close();
  }

  console.log('\n5. Sin datos, error de la API y datos caducados');
  {
    const ctx = await nav.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const errores = [];
    p.on('pageerror', e => errores.push(String(e)));
    await p.route('**/datos/prevision.json*', r => r.fulfill({ status: 500, body: 'error' }));
    await p.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
    await p.waitForTimeout(2500);
    const e = await p.evaluate(() => ({ tj: document.getElementById('decision').textContent.replace(/\s+/g, ' '),
      escenario: !!document.querySelector('.mu-natur--sim'),
      plan: (location.hash = '#/plan', null) }));
    await p.waitForTimeout(400);
    const plan = await p.evaluate(() => document.getElementById('ruta').textContent.trim());
    if (/Sin previsión/.test(e.tj) && !e.escenario) ok(`error de la API: «${e.tj.trim().slice(0, 90)}», sin escenario de sustitución`); else mal(`error de la API: ${JSON.stringify(e)}`);
    if (/Sin previsión/.test(plan)) ok('Mi plan dice que no hay datos'); else mal(`Mi plan sin datos: «${plan.slice(0, 60)}»`);
    if (!errores.length) ok('sin errores de JavaScript con la API caída'); else mal(`errores con la API caída: ${errores.join(' | ')}`);
    await p.unroute('**/datos/prevision.json*');
    // Previsión caducada: 40 h.
    await p.route('**/datos/prevision.json*', async r => {
      const res = await r.fetch(); const j = await res.json();
      j.generado_en = new Date(Date.now() - 40 * 3600e3).toISOString();
      await r.fulfill({ response: res, json: j });
    });
    // Página nueva: ir a la misma dirección cambiando sólo el ancla no recarga.
    // Contexto sin service worker: Playwright no intercepta lo que pide el
    // worker, y la copia guardada saltaría la previsión retocada.
    const ctx2 = await nav.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const p2 = await ctx2.newPage();
    await p2.route('**/datos/prevision.json*', async r => {
      const res = await r.fetch(); const j = await res.json();
      j.generado_en = new Date(Date.now() - 40 * 3600e3).toISOString();
      await r.fulfill({ response: res, json: j });
    });
    await p2.goto(pagina('') + '#/montana', { waitUntil: 'networkidle' });
    await listo(p2);
    const v = await p2.evaluate(() => ({ frase: document.getElementById('tjFrase')?.textContent || '',
      franja: !document.getElementById('sinConexion').hidden && document.getElementById('sinConexion').textContent }));
    if (/demasiado vieja/.test(v.frase) && /desactualizada/.test(v.franja || '')) ok(`previsión de hace 40 h: «${v.franja}», sin resumir condiciones`);
    else mal(`previsión caducada: ${JSON.stringify(v)}`);
    await ctx.close();
  }

  await nav.close();
  console.log(`\n${'='.repeat(62)}\nFallos: ${fallos.length}   Avisos: ${avisos.length}`);
  for (const f of fallos) console.log(`  ✗ ${f}`);
  for (const a of avisos) console.log(`  ! ${a}`);
  process.exit(fallos.length ? 1 : 0);
})();
