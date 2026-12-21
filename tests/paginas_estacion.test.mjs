// Páginas de estación y mapa del sitio (pipeline/paginas_estacion.mjs), y que
// el dominio sea el mismo en todo lo que lo nombra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { genera } from '../pipeline/paginas_estacion.mjs';

const WEB = new URL('../web/', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'cota-paginas-test-'));
for (const f of readdirSync(WEB).filter(n => n.endsWith('.html'))) cpSync(join(WEB, f), join(tmp, f));
cpSync(join(WEB, 'mundo'), join(tmp, 'mundo'), { recursive: true });
cpSync(join(WEB, 'datos'), join(tmp, 'datos'), { recursive: true });   // la guía de cada estación sale de sus datos
const { origen, escritas } = await genera(tmp);
const lee = f => readFileSync(join(tmp, f), 'utf8');
const meta = (h, re) => h.match(re)?.[1];

test('el dominio es cotameteo.es en todo lo que lo nombra', () => {
  assert.equal(origen, 'https://cotameteo.es');
  for (const f of readdirSync(WEB).filter(n => n.endsWith('.html'))) {
    const h = readFileSync(join(WEB, f), 'utf8');
    assert.ok(!h.includes('vercel.app'), `${f} nombra todavía vercel.app`);
    for (const u of h.matchAll(/(?:og:url" content|rel="canonical" href)="([^"]+)"/g)) {
      assert.ok(u[1].startsWith(`${origen}/`), `${f}: ${u[1]}`);
    }
  }
  assert.match(readFileSync(join(WEB, 'robots.txt'), 'utf8'), new RegExp(`Sitemap: ${origen}/sitemap.xml`));
  const vercel = JSON.parse(readFileSync(join(WEB, 'vercel.json'), 'utf8'));
  assert.ok(vercel.redirects.some(r => r.destination === `${origen}/$1` && r.permanent));
  assert.ok(vercel.redirects.some(r => r.source === '/panticosa.html' && r.destination === '/formigal.html' && r.permanent));
});

test('una página por zona, con su estación fija y sin rastro de Baqueira', () => {
  // Panticosa tuvo página hasta el 2026-12-13; vercel.json la lleva a Formigal.
  assert.deepEqual(escritas, ['formigal.html', 'sierra-nevada.html', 'grandvalira.html', 'cerler.html', 'astun-candanchu.html']);
  for (const [f, estacion, zona, nombre] of [['formigal.html', 'formigal-panticosa', 'formigal', 'Formigal'],
    ['sierra-nevada.html', 'sierra-nevada', 'sierra-nevada', 'Sierra Nevada'],
    ['grandvalira.html', 'grandvalira', 'grandvalira', 'Grandvalira'],
    ['cerler.html', 'cerler', 'cerler', 'Cerler'],
    ['astun-candanchu.html', 'astun-candanchu', 'astun-candanchu', 'Astún-Candanchú']]) {
    const h = lee(f);
    assert.equal(meta(h, /<title>([^<]+)<\/title>/), `COTA: el tiempo en ${nombre} a 14 días, por sector y cota`);
    assert.equal(meta(h, /<meta name="cota:estacion" content="([^"]+)">/), estacion);
    assert.equal(meta(h, /<meta name="cota:zona" content="([^"]+)">/), zona);
    assert.equal(meta(h, /<link rel="canonical" href="([^"]+)">/), `${origen}/${f}`);
    assert.equal(meta(h, /<meta property="og:url" content="([^"]+)">/), `${origen}/${f}`);
    assert.equal(meta(h, /<span id="nombreEstacion">([^<]+)<\/span>/), nombre);
    const desc = meta(h, /<meta name="description" content="([^"]+)">/);
    assert.ok(desc.includes(nombre) && !desc.includes('Baqueira'), desc);
    const ld = JSON.parse(meta(h, /id="datosEstructurados">\n([^\n]+)\n<\/script>/));
    assert.equal(ld['@graph'][1].about.name, nombre);
    assert.equal(ld['@graph'][1].url, `${origen}/${f}`);
    // La precarga de los datos de Baqueira se salta en estas páginas.
    assert.ok(h.indexOf('name="cota:estacion"') < h.indexOf('querySelector(\'meta[name="cota:estacion"]\')'));
  }
});

test('el mapa del sitio lista las páginas públicas y no las de noindex', () => {
  const s = lee('sitemap.xml');
  const locs = [...s.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.equal(locs[0], `${origen}/`);
  assert.ok(!locs.includes(`${origen}/panticosa.html`));
  for (const f of ['formigal.html', 'sierra-nevada.html', 'grandvalira.html', 'cerler.html', 'astun-candanchu.html', 'modelos.html', 'plan.html', 'webcams.html', 'travesia.html', 'planifica.html', 'privacidad.html', 'como-funciona.html', 'quien-hace-cota.html']) {
    assert.ok(locs.includes(`${origen}/${f}`), f);
  }
  for (const f of ['index.html', '404.html']) assert.ok(!locs.includes(`${origen}/${f}`), f);
});

test('los escenarios de demostración no son texto de la portada', () => {
  const h = readFileSync(join(WEB, 'index.html'), 'utf8').replace(/<template[\s\S]*?<\/template>/g, '');
  assert.ok(!/inventad/.test(h.replace(/<!--[\s\S]*?-->/g, '')), 'queda texto de la demostración fuera de <template>');
});
