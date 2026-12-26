// Los partes de Formigal y Cerler leídos al momento (web/api/parte-aramon.mjs):
// lo mismo que el lector de Python con la misma página, cerrada y abierta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lee, GET, PAGINAS } from '../web/api/parte-aramon.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CERRADA = readFileSync(new URL('fixtures/aramon_parte_cerrada.html', import.meta.url), 'utf8');
const cifra = (v, e) => `<p class="item-stats__value">${v}</p>\n<p class="item-stats__label">${e}</p>`;
// Como la de Cerler el 2026-12-26: abierta, el bloque de etiquetas va sin <p>.
const ABIERTA = `<div class="intro-page__tags"> <div class="badge"><span>Après-ski</span></div></div></div><p>22 km</p>
  <p>Emitido a las 8:09 h del 6 de diciembre de 2026</p>
  ${cifra('16', 'Remontes Abiertos')}${cifra(' 39,5 ', 'Kil&oacute;metros esquiables')}${cifra('30/60', 'Pistas abiertas')}
  ${cifra('-5,7', 'Temperatura')}${cifra('60/90', 'Espesor de nieve')}${cifra('99', 'Pistas abiertas')}`;

const conFetch = async (falso, fn) => {
  const antes = globalThis.fetch;
  globalThis.fetch = falso;
  try { return await fn(); } finally { globalThis.fetch = antes; }
};
const pide = (falso, q = '') => conFetch(falso, () => GET(new Request(`https://x.es/api/parte-aramon${q}`)));

test('dice lo mismo que cota/parte_aramon.py, con la estación cerrada y abierta', () => {
  const cuando = '2026-12-06T09:00:00Z';
  for (const html of [CERRADA, ABIERTA, ABIERTA.replace('60/90', ''), ABIERTA.replace('30/60', '—')]) {
    for (const e of Object.keys(PAGINAS)) {
      const py = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c',
        'import json,sys\nfrom cota import parte_aramon as A\n'
        + 'print(json.dumps(A.normaliza(sys.stdin.read(),sys.argv[1],*A.PAGINAS[sys.argv[2]])))', cuando, e],
        { cwd: RAIZ, input: html, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }));
      assert.equal(py.estado, 'ok');
      assert.deepEqual(lee(html, e, new Date(cuando)), py);
    }
  }
  assert.equal(lee(CERRADA, 'cerler').abierta, false);
  assert.equal(lee(ABIERTA, 'cerler').cifras.remontes, 16);
});

test('si cambia la página no hay parte, nunca uno inventado', async () => {
  assert.equal(lee(ABIERTA.replace('Emitido a las', 'Hora'), 'cerler'), null);
  const r = await pide(async () => new Response('<html></html>'));
  assert.equal(r.status, 502);
  assert.match(r.headers.get('Cache-Control'), /s-maxage=60$/);
});

test('las dos estaciones en una respuesta de 3 min, sin parámetros', async () => {
  const pedidas = [];
  const falso = async u => { pedidas.push(u); return new Response(ABIERTA); };
  const r = await pide(falso);
  assert.match(r.headers.get('Cache-Control'), /s-maxage=180$/);
  assert.deepEqual(Object.keys((await r.json()).estaciones), ['formigal-panticosa', 'cerler']);
  assert.equal((await pide(falso, '?a=1')).status, 400);
  assert.equal(pedidas.length, 2);
});

test('si falla una estación sale la otra, y se reintenta antes', async () => {
  const r = await pide(async u => (/cerler/.test(u) ? new Response('', { status: 500 }) : new Response(ABIERTA)));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Cache-Control'), /s-maxage=60$/);
  const d = await r.json();
  assert.deepEqual(Object.keys(d.estaciones), ['formigal-panticosa']);
  assert.match(d.errores.cerler, /500/);
});
