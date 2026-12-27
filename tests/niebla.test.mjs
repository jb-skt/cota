// El dato «Visibilidad» de la portada (web/mundo/prevision.js →
// nieblaDelDia): dice cuándo y dónde hay niebla, no cuántas horas.
// Ejecutar: node --test tests/niebla.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-niebla-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { nieblaDelDia } = await import(join(tmp, 'prevision.js'));

/** Un día de 9 a 17 h; `en` = { hora: { Sector: 'media' | 'alta' | 'ambas' } }. */
function dia(en, sectores = ['Baqueira', 'Beret', 'Bonaigua'], desde = 9) {
  const horas = [];
  for (let hora = desde; hora <= 17; hora++) {
    const secs = {};
    for (const nombre of sectores) {
      const c = en[hora]?.[nombre];
      secs[nombre] = { nombre, cotas: { media: { enNube: c === 'media' || c === 'ambas' },
                                        alta: { enNube: c === 'alta' || c === 'ambas' } } };
    }
    horas.push({ hora, estado: { sectores: secs } });
  }
  return nieblaDelDia(horas, horas.filter(h => en[h.hora]));
}
const rango = (a, b, v) => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, k) => [a + k, v]));

test('sin niebla no hay dato', () => assert.equal(dia({}), null));

test('todo el día, con los sectores y la cota', () => {
  assert.deepEqual(dia(rango(9, 17, { Beret: 'alta', Bonaigua: 'alta' })),
    { texto: 'Niebla todo el día', pie: 'En cota alta de Beret y Bonaigua' });
});

test('unas horas seguidas, en todos los sectores', () => {
  assert.deepEqual(dia(rango(9, 12, { Baqueira: 'ambas', Beret: 'alta', Bonaigua: 'media' })),
    { texto: 'Niebla de 9 a 12 h', pie: 'En cota media y alta de todos los sectores' });
});

test('una hora y a ratos', () => {
  assert.equal(dia({ 10: { Beret: 'media' } }).texto, 'Niebla a las 10 h');
  assert.deepEqual(dia({ 10: { Beret: 'media' }, 15: { Beret: 'media' } }),
    { texto: 'Niebla a ratos', pie: 'En cota media de Beret, entre las 10 y las 15 h' });
});

test('casi todo el día, con un claro', () => {
  const en = rango(9, 17, { Baqueira: 'alta', Beret: 'alta', Bonaigua: 'alta' });
  delete en[13];
  assert.deepEqual(dia(en), { texto: 'Niebla casi todo el día', pie: 'En cota alta de todos los sectores' });
});

test('empezado el día no se dice «todo el día»', () => {
  assert.equal(dia(rango(13, 17, { Beret: 'alta' }), undefined, 13).texto, 'Niebla de 13 a 17 h');
});

test('un solo sector: no se nombra', () => {
  assert.equal(dia(rango(9, 17, { Formigal: 'alta' }), ['Formigal']).pie, 'En cota alta');
});
