// El balance de energía del navegador (web/mundo/balance.js) tiene que dar lo
// mismo que el de Python (cota/balance_nieve.py), que es el que publica la
// nieve por zona. Los casos los genera Python en tests/fixtures/balance_casos.json.
// Ejecutar: node --test tests/balance.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Los módulos de web/ son ES y el package.json del repo dice CommonJS: se
// copian a una carpeta temporal marcada como módulo, como en travesia_ruta.test.mjs.
const tmp = mkdtempSync(join(tmpdir(), 'cota-balance-'));
cpSync(new URL('../web/mundo/balance.js', import.meta.url), join(tmp, 'balance.js'));
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { superficie, transmitanciaNubes, nubosidadEfectiva } = await import(join(tmp, 'balance.js'));

const F = JSON.parse(readFileSync(new URL('./fixtures/balance_casos.json', import.meta.url)));

test('la superficie y la fusión coinciden con Python', () => {
  for (const c of F.superficie) {
    const [t, r, v, rad, alb, nub, z, tm] = c.entrada;
    const s = superficie(t, r, v, rad, alb, nub, z, tm);
    assert.ok(Math.abs(s.tSup - c.t_sup) < 0.05, `T_sup ${s.tSup} frente a ${c.t_sup} en ${c.entrada}`);
    assert.ok(Math.abs(s.fusion - c.fusion) < 0.01, `fusión ${s.fusion} frente a ${c.fusion} en ${c.entrada}`);
  }
});

test('las nubes coinciden con Python', () => {
  for (const c of F.nubes) {
    assert.ok(Math.abs(transmitanciaNubes(c.entrada) - c.k) < 1e-9, JSON.stringify(c));
    assert.ok(Math.abs(nubosidadEfectiva(c.entrada) - c.n_ef) < 1e-9, JSON.stringify(c));
  }
});

test('una noche despejada rehiela aunque el aire esté sobre cero; cubierta, no', () => {
  const despejada = superficie(1, -2, 1, 0, 0.65, 0, 2000, -1);
  const cubierta = superficie(1, -2, 1, 0, 0.65, 1, 2000, -1);
  assert.ok(despejada.tSup < -0.5, `despejada ${despejada.tSup}`);
  assert.ok(cubierta.tSup > despejada.tSup + 2, `cubierta ${cubierta.tSup}`);
});

test('con sol fuerte funde aunque el aire esté bajo cero', () => {
  assert.ok(superficie(-2, -8, 2, 800, 0.65, 0, 2300, -3).fusion > 0.3);
});
