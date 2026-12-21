// El parte de ATUDEM leído al momento (web/api/parte-atudem.mjs): tiene que
// decir lo mismo que el lector de Python con la misma página, y la portada
// quedarse con el más reciente (parte.js → parteAlDia).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lee, GET, TIPO_NIEVE } from '../web/api/parte-atudem.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const FIXTURE = join(RAIZ, 'tests/fixtures/atudem_partes_20261214.html');
const HTML = readFileSync(FIXTURE, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cota-vivo-'));
cpSync(join(RAIZ, 'web/mundo'), join(tmp, 'mundo'), { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { parteAlDia } = await import(join(tmp, 'mundo/parte.js'));

const conFetch = async (falso, fn) => {
  const antes = globalThis.fetch;
  globalThis.fetch = falso;
  try { return await fn(); } finally { globalThis.fetch = antes; }
};

test('dice lo mismo que cota/parte_atudem.py, de día y a la mañana siguiente', () => {
  for (const cuando of ['2026-12-14T18:45:00Z', '2026-12-15T05:10:00Z']) {
    const py = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c',
      'import json,sys\nfrom cota import parte_atudem as A\nh=open(sys.argv[1],encoding="utf-8").read()\n'
      + 'print(json.dumps({e:A.normaliza(h,sys.argv[2],e) for e in A.ESTACIONES}))', FIXTURE, cuando], { cwd: RAIZ }));
    assert.deepEqual(lee(HTML, new Date(cuando)), py);
  }
});

test('el tipo de nieve en inglés sale traducido, con las mismas palabras que en Python', () => {
  const py = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c',
    'import json\nfrom cota.parte import _TIPO_NIEVE\nprint(json.dumps(_TIPO_NIEVE))'], { cwd: RAIZ }));
  assert.deepEqual(TIPO_NIEVE, py);
  assert.match(HTML, />\s*polvo\s*</i);
  assert.equal(lee(HTML.replaceAll(/>\s*polvo\s*</gi, '>Fresh<'))['sierra-nevada'].cifras.calidad, 'reciente');
});

test('si cambia la página no hay parte, nunca uno inventado', async () => {
  assert.deepEqual(lee(HTML.replace('Última actualización', 'Actualizado')), {});
  assert.equal(lee(HTML.replaceAll('Baqueira Beret', 'Otra'))['baqueira-beret'], undefined);
  const r = await conFetch(async () => new Response('<html></html>'), () => GET(new Request('https://x.es/api/parte-atudem')));
  assert.equal(r.status, 502);
});

test('la respuesta se guarda 10 min y no admite parámetros', async () => {
  let n = 0;
  const falso = async () => { n++; return new Response(HTML); };
  const r = await conFetch(falso, () => GET(new Request('https://x.es/api/parte-atudem')));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Cache-Control'), /s-maxage=600/);
  assert.equal((await r.json()).estaciones['sierra-nevada'].cifras.remontes, 8);
  assert.equal((await conFetch(falso, () => GET(new Request('https://x.es/api/parte-atudem?a=1')))).status, 400);
  assert.equal(n, 1);
});

test('la portada se queda con el parte más reciente', async () => {
  const p = (emitido, estado = 'ok') => ({ estado, emitido });
  const sirve = emitido => async () => Response.json({ estaciones: { 'baqueira-beret': p(emitido) } });
  const prueba = (falso, actual) => conFetch(falso, () => parteAlDia(actual, 'baqueira-beret'));
  assert.equal((await prueba(sirve('2026-12-21T16:30'), p('2026-12-21T12:30'))).emitido, '2026-12-21T16:30');
  assert.equal((await prueba(sirve('2026-12-21T12:30'), p('2026-12-21T16:30'))).emitido, '2026-12-21T16:30');
  assert.equal((await prueba(sirve('2026-12-21T16:30'), null)).emitido, '2026-12-21T16:30');
  assert.equal((await prueba(async () => { throw new Error('sin red'); }, p('2026-12-21T12:30'))).emitido, '2026-12-21T12:30');
  assert.equal((await prueba(async () => new Response('', { status: 404 }), null)), null);
});

test('con la fuente pendiente no pide nada', async () => {
  const actual = { estado: 'pendiente_autorizacion' };
  assert.equal(await conFetch(() => assert.fail('no debe pedir'), () => parteAlDia(actual, 'baqueira-beret')), actual);
});
