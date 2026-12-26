// «La estación hoy» con un parte sencillo (parte.js → resumenSimple): el de
// ATUDEM (cifra y total aparte) y el de Aramón ({abiertos, total}).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Los módulos de web/ son ES y el package.json del repo dice CommonJS: como en
// plan_dia.test.mjs, se copian a una carpeta temporal marcada como módulo.
const tmp = mkdtempSync(join(tmpdir(), 'cota-parte-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { resumenSimple, cuandoParte } = await import(join(tmp, 'parte.js'));

const atudem = {
  estado: 'ok', fuente: 'Parte de nieve de ATUDEM', url: 'https://www.atudem.es/20151009/Partes-nieve.aspx',
  emitido: '2026-12-14T19:30', hora_propia: false, consultado_en: '2026-12-14T18:44:10Z', abierta: true, aviso: null,
  cifras: { remontes: 8, pistas: 9, km: 6, temperatura_c: null, espesor_cm: { min: 20, max: 40 }, calidad: 'polvo' },
  totales: { remontes: 24, pistas: 134, km: 112.5 },
};

test('ATUDEM: cifras con su total, espesor y hora de la consulta, no la de su página', () => {
  const r = resumenSimple(atudem);
  assert.equal(r.simple, true);
  assert.deepEqual(r.remontes, { abiertos: 8, total: 24 });
  assert.deepEqual(r.km, { abiertos: 6, total: 112.5 });
  assert.deepEqual(r.espesor, { min: 20, max: 40 });
  assert.equal(r.vig.fecha, '2026-12-14');
  assert.equal(r.vig.hora, '19:44');
  assert.equal(r.vig.horaPropia, false);
  assert.equal(r.vig.texto, 'Parte de nieve de ATUDEM, consultado a las 19:44. ATUDEM no indica a qué hora envió su parte la estación.');
  assert.equal(cuandoParte(atudem), 'en ATUDEM (consultado el 14 de diciembre a las 19:44)');
});

test('cerrada: sin espesor ni tipo de nieve (0/0 no es una medida)', () => {
  const r = resumenSimple({ ...atudem, abierta: false,
    cifras: { ...atudem.cifras, remontes: 0, espesor_cm: { min: 0, max: 0 }, calidad: null } });
  assert.equal(r.abierta, false);
  assert.equal(r.espesor, null);
  assert.equal(r.calidad, null);
  assert.deepEqual(r.remontes, { abiertos: 0, total: 24 });
});

test('Aramón: {abiertos, total} tal cual, y sin cifra no se inventa', () => {
  const r = resumenSimple({ estado: 'ok', fuente: 'Parte de nieve de Formigal-Panticosa (Aramón)', emitido: '2026-12-14T08:10',
    abierta: true, cifras: { remontes: { abiertos: 10, total: 19 }, km: null, pistas: null, espesor_cm: { min: 25, max: 45 } } });
  assert.deepEqual(r.remontes, { abiertos: 10, total: 19 });
  assert.equal(r.km, null);
  assert.equal(r.pistas, null);
  // Aramón sí da la hora a la que emite el parte: esa se queda.
  assert.equal(r.vig.hora, '08:10');
  assert.match(r.vig.texto, /\(Aramón\), actualizado a las 08:10\.$/);
  // Y, si se sabe, a qué hora lo ha mirado COTA (parte.js → vigilaParte).
  assert.match(resumenSimple({ estado: 'ok', emitido: '2026-12-14T08:10', consultado_en: '2026-12-14T15:03:00Z' }).vig.texto,
    /actualizado a las 08:10\. COTA lo ha consultado a las 16:03\.$/);
  assert.equal(cuandoParte({ emitido: '2026-12-14T08:10' }), 'del 14 de diciembre a las 08:10');
});

test('Cerler: sin rótulo ni totales, abierta si funciona algún remonte', () => {
  const cerler = { estado: 'ok', fuente: 'Parte de nieve de Cerler (Aramón)', emitido: '2026-12-14T16:32', abierta: null,
    cifras: { remontes: 10, km: 22, pistas: 15, temperatura_c: 3, espesor_cm: { min: 25, max: 45 } } };
  const r = resumenSimple(cerler);
  assert.equal(r.abierta, true);
  assert.deepEqual(r.remontes, { abiertos: 10, total: null });
  assert.deepEqual(r.espesor, { min: 25, max: 45 });
  // Cero remontes sin rótulo: no se sabe, no «cerrada».
  assert.equal(resumenSimple({ ...cerler, cifras: { ...cerler.cifras, remontes: 0 } }).abierta, null);
});

test('pendiente, con error o sin hora: nada', () => {
  assert.equal(resumenSimple(null), null);
  assert.equal(resumenSimple({ estado: 'pendiente_autorizacion' }), null);
  assert.equal(resumenSimple({ ...atudem, estado: 'error' }), null);
  assert.equal(resumenSimple({ ...atudem, emitido: null }), null);
});
