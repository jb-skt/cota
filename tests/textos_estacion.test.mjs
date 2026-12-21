// El texto propio de cada estación (pipeline/textos_estacion.mjs): que esté en
// el HTML, que sea distinto en cada una y que no diga nada que los datos nieguen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { entreMarcas, genera } from '../pipeline/paginas_estacion.mjs';
import { aciertoEscrito, afirmaciones, datosDeSectores, idsConTexto, previsionEscrita } from '../pipeline/textos_estacion.mjs';

const WEB = new URL('../web/', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'cota-textos-'));
cpSync(WEB, tmp, { recursive: true });
await genera(tmp);
const PAGINAS = { 'baqueira-beret': 'index.html', 'formigal-panticosa': 'formigal.html', 'sierra-nevada': 'sierra-nevada.html', grandvalira: 'grandvalira.html', cerler: 'cerler.html', 'astun-candanchu': 'astun-candanchu.html' };
const guia = f => readFileSync(join(tmp, f), 'utf8').match(/<!-- guia:inicio -->([\s\S]*?)<!-- guia:fin -->/)[1];
const texto = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { ESTACIONES } = await import(join(tmp, 'mundo/datos.js'));

test('todas las estaciones de la web tienen su texto', () => {
  assert.deepEqual([...idsConTexto].sort(), Object.keys(ESTACIONES).sort());
});

test('cada página lleva al menos 300 palabras propias en el HTML', () => {
  const frases = {};
  for (const [id, f] of Object.entries(PAGINAS)) {
    const t = texto(guia(f));
    assert.ok(t.split(' ').length >= 300, `${f}: ${t.split(' ').length} palabras`);
    assert.ok(!/undefined|NaN|null|·|!/.test(t), `${f}: ${t.match(/.{30}(undefined|NaN|null|·|!).{0,30}/)?.[0]}`);
    for (const p of guia(f).match(/<p>[\s\S]*?<\/p>/g)) (frases[p] ||= []).push(id);
  }
  const repetidos = Object.entries(frases).filter(([, e]) => e.length > 1).map(([p]) => p);
  assert.ok(repetidos.length <= 1, `párrafos repetidos entre estaciones: ${repetidos.join('\n')}`);
});

test('lo que el texto dice de cada ladera está en los datos', () => {
  for (const id of idsConTexto) {
    const z = Object.values(ESTACIONES[id].zonas)[0];
    const { s } = datosDeSectores(join(tmp, 'mundo', z.datos), z.sectores);
    for (const [sector, rumbo, minimo] of afirmaciones(id)) {
      const hay = s[sector].rumbos.find(r => r.r === rumbo)?.pct || 0;
      assert.ok(hay >= minimo, `${id}, ${sector}: ${hay} % al ${rumbo}, el texto cuenta con ${minimo}`);
    }
  }
  const dato = (id, k) => { const z = Object.values(ESTACIONES[id].zonas)[0]; return Object.entries(datosDeSectores(join(tmp, 'mundo', z.datos), z.sectores).s).sort((a, b) => k(b[1]) - k(a[1]))[0][0]; };
  assert.equal(dato('baqueira-beret', x => x.alta - x.baja), 'baqueira');
  assert.equal(dato('baqueira-beret', x => x.alta), 'baciver');
  assert.equal(dato('baqueira-beret', x => x.negra), 'bonaigua');
  assert.equal(dato('formigal-panticosa', x => x.negra), 'anayet');
  assert.equal(dato('formigal-panticosa', x => x.alta), 'izas');
  assert.equal(dato('grandvalira', x => x.pistas), 'soldeu');
  assert.equal(dato('grandvalira', x => x.alta), 'grau-roig');
  assert.equal(dato('cerler', x => x.negra), 'gallinero');
  assert.equal(dato('astun-candanchu', x => x.alta), 'raca');
  assert.equal(dato('astun-candanchu', x => -x.alta), 'tobazo');
});

const serie = v => Array(48).fill(v);
const cotas = Object.fromEntries(['alta', 'baja'].map(c => [c, { series: { temperatura: serie(c === 'alta' ? -6.4 : -0.2), rachas: serie(41), nieve: serie(0.5) } }]));
const horas = ['2026-12-21', '2026-12-22'].flatMap(d => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
const prev = { generado_en: '2026-12-21T11:44:00Z', horas, sectores: { a: { cotas } } };

test('la previsión escrita da los días con su fecha, y nunca una caducada', () => {
  const t = texto(previsionEscrita(prev, { a: 'Beret' }, new Date('2026-12-21T12:00:00Z')));
  assert.match(t, /Lunes 21 de diciembre/); assert.match(t, /Martes 22 de diciembre/);
  assert.match(t, /−6 a −6 °C 0 a 0 °C 41 km\/h 12 cm/);
  assert.ok(!/Lunes 21/.test(previsionEscrita(prev, { a: 'Beret' }, new Date('2026-12-22T06:00:00Z'))));
  assert.equal(previsionEscrita(prev, { a: 'Beret' }, new Date('2026-12-23T06:00:00Z')), '');
  assert.equal(previsionEscrita(null, { a: 'Beret' }), '');
});

test('el acierto sólo se escribe con días suficientes', () => {
  assert.equal(aciertoEscrito({ suficiente_para_decidir: false }), '');
  assert.equal(aciertoEscrito(null), '');
});

test('generar dos veces deja lo mismo', () => {
  const h = '<!-- guia:inicio -->viejo<!-- guia:fin -->';
  const una = entreMarcas(h, 'guia', 'nuevo');
  assert.equal(entreMarcas(una, 'guia', 'nuevo'), una);
  assert.equal(entreMarcas(una, 'guia', ''), '<!-- guia:inicio --><!-- guia:fin -->');
});
