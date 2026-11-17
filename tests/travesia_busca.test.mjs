// web/mundo/travesia_busca.js: el buscador de Travesía.
//
// Sin red ni navegador: unas pocas cimas, refugios, pueblos y salidas con la
// forma de los datos publicados. Se ejecuta con
// `node --test tests/travesia_busca.test.mjs`. Los módulos de web/mundo se
// copian a una carpeta temporal con {"type": "module"}, como en
// travesia_ruta.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-busca-'));
cpSync(new URL('../web/mundo/', import.meta.url), join(tmp, 'mundo'), { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { normal, indiceBusqueda, busca, zonaDe, salidasDeCima } = await import(join(tmp, 'mundo', 'travesia_busca.js'));

const KM_LAT = 1 / 111.32;               // grados de latitud por km
const p = (km = 0) => ({ lat: 42.70 + km * KM_LAT, lon: 0.90 });

const DATOS = {
  cimas: [
    { nombre: 'Tuc de Beret', z: 2581, ...p(3) },
    { nombre: 'Tuc des Molassi', alias: 'Tuca de Betren', z: 2240, ...p(20) },
    { nombre: 'Montardo', z: 2833, ...p(-20) },
    { nombre: 'Tuc de Bargadèra', z: 2440, ...p(30) },
  ],
  refugios: [
    { id: 'node/1', nombre: 'Refugi dera Restanca', tipo: 'guardado', ele: 2010, ...p(-18) },
    { id: 'node/2', nombre: null, tipo: 'cabana', ...p(-18) },
  ],
  salidas: [
    { id: 'c2c-1', nombre: 'Plan de Beret', z: 1840, ...p(0), cimas: [{ nombre: 'Tuc de Beret', itinerarios: 1 }] },
    { id: 'c2c-2', nombre: "Plan de Beret - l'Orri", z: 1850, ...p(2.4), cimas: [{ nombre: 'Tuc de Beret', itinerarios: 2 }] },
    { id: 'c2c-3', nombre: 'Bonaigua de Baix', z: 1510, ...p(-40), cimas: [] },
    { id: 'c2c-4', nombre: 'Casau', z: 1120, ...p(30.8), cimas: [] },
  ],
  pueblos: [
    { nombre: 'Vielha', ...p(30) },
    { nombre: 'la Bonaigua de Baix', ...p(-40.2) },
    { nombre: 'Era Bordeta', ...p(50) },
    { nombre: 'Era Bordeta', ...p(51) },
  ],
};
const IND = indiceBusqueda(DATOS);
const nombres = (q, tipo) => busca(IND, q).find(g => g.tipo === tipo)?.items.map(i => i.nombre) ?? [];

test('normal quita acentos, apóstrofos y mayúsculas', () => {
  assert.equal(normal("Pòrt d'Aulà"), 'port d aula');
  assert.equal(normal('  Tuc de LLUÇÀ '), 'tuc de lluca');
});

test('«beret» da primero las salidas y después la cima', () => {
  const r = busca(IND, 'beret');
  assert.deepEqual(r.map(g => g.tipo), ['zona', 'cima']);
  assert.deepEqual(r[0].items.map(i => i.nombre), ['Plan de Beret', "Plan de Beret - l'Orri"]);
  assert.deepEqual(r[1].items.map(i => i.nombre), ['Tuc de Beret']);
});

test('busca por el otro nombre de la cima: «tuca»', () => {
  assert.deepEqual(nombres('tuca', 'cima'), ['Tuc des Molassi (Tuca de Betren)']);
});

test('sin acentos, en otro orden y a medio escribir', () => {
  assert.deepEqual(nombres('bargadera', 'cima'), ['Tuc de Bargadèra']);
  assert.deepEqual(nombres('orri beret', 'zona'), ["Plan de Beret - l'Orri"]);
  assert.deepEqual(nombres('resta', 'refugio'), ['Refugi dera Restanca']);
});

test('lo que no coincide no sale, y vacío no da nada', () => {
  assert.deepEqual(busca(IND, 'zzz'), []);
  assert.deepEqual(busca(IND, '   '), []);
});

test('un pueblo con una salida del mismo nombre al lado sale una vez, y los repetidos también', () => {
  assert.deepEqual(nombres('bonaigua', 'zona'), ['Bonaigua de Baix']);
  assert.equal(nombres('bordeta', 'zona').length, 1);
});

test('los refugios sin nombre no se buscan', () => {
  assert.equal(IND.filter(i => i.tipo === 'refugio').length, 1);
});

test('la zona de una salida junta las salidas del mismo sitio con sus cimas', () => {
  const z = zonaDe('salida:c2c-1', DATOS);
  assert.equal(z.nombre, 'Plan de Beret');
  assert.deepEqual(z.salidas.map(x => x.s.nombre), ['Plan de Beret', "Plan de Beret - l'Orri"]);
  assert.deepEqual(z.cimas, ['Tuc de Beret']);
  assert.deepEqual(z.enRecta, []);
});

test('la zona de un pueblo son las salidas cercanas; sin itinerarios, las cimas en línea recta', () => {
  const z = zonaDe('pueblo:Vielha', DATOS);
  assert.deepEqual(z.salidas.map(x => x.s.nombre), ['Casau']);
  assert.deepEqual(z.cimas, []);
  assert.deepEqual(z.enRecta.map(x => x.c.nombre), ['Tuc de Bargadèra']);
});

test('una clave que no existe no da zona', () => {
  assert.equal(zonaDe('salida:nada', DATOS), null);
  assert.equal(zonaDe('Montardo', DATOS), null);
});

test('salidas de una cima, la de más itinerarios primero', () => {
  assert.deepEqual(salidasDeCima('Tuc de Beret', DATOS.salidas).map(x => x.s.nombre), ["Plan de Beret - l'Orri", 'Plan de Beret']);
  assert.deepEqual(salidasDeCima('Montardo', DATOS.salidas), []);
});
