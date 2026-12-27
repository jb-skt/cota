/* «Dónde y cuándo hay pegas»: lo que distingue a un sector de otro. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-pegas-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { pegasDelDia, detalleSector, nieblaSinSector, frasePegas } = await import(join(tmp, 'prevision.js'));
const { derivaCota } = await import(join(tmp, 'meteo.js'));

const cota = (m, x) => derivaCota({ temperatura: -2, rocio: -3, viento: 10, rachas: 30, nubosidad: 100,
  nubosidadBaja: 0, visibilidad: 9000, precipitacion: 0.2, nieve: 0.5, fase: 'nieve', ...x }, m, null);
const hora = (h, vis, sectores) => ({ i: h, hora: h, estado: { sectores: Object.fromEntries(
  Object.entries(sectores).map(([id, s]) => [id, { cotas: {
    alta: cota(2500, { visibilidad: vis, rachas: s.rachas }), media: cota(2200, { visibilidad: vis }),
    baja: cota(s.base, { visibilidad: vis, fase: s.fase }) } }])) } });
const SECS = { beret: { rachas: 53, base: 1838, fase: 'nieve' }, baqueira: { rachas: 39, base: 1473, fase: 'lluvia' } };
const ids = Object.keys(SECS), nombre = { beret: 'Beret', baqueira: 'Baqueira' };
const dia = { horas: [hora(9, 400, SECS), hora(10, 100, SECS), hora(11, 400, SECS), hora(12, 100, SECS)] };

test('con la misma etiqueta, cada sector dice lo suyo', () => {
  assert.equal(pegasDelDia(dia, ids, null).uniforme, true);
  assert.equal(detalleSector(dia, 'beret'), 'Arriba, 2 cm de nieve nueva y rachas de hasta 53 km/h a las 9 h.');
  assert.equal(detalleSector(dia, 'baqueira'),
    'Arriba, 2 cm de nieve nueva y rachas de hasta 39 km/h a las 9 h. En la base (1.473 m), lluvia de 9 a 12 h.');
});

test('la niebla con la misma visibilidad en todos no es un dato por sector', () => {
  assert.equal(nieblaSinSector(dia, ids), true);
  const otra = { horas: [hora(9, 100, SECS)] };
  otra.horas[0].estado.sectores.beret.cotas.alta.visibilidad = 9000;
  assert.equal(nieblaSinSector(otra, ids), false);
  assert.equal(nieblaSinSector({ horas: [hora(9, 9000, SECS)] }, ids), false);
});

test('la frase junta las pegas que salen en los mismos sectores', () => {
  assert.equal(frasePegas(pegasDelDia(dia, ids, null), ids, nombre, dia), 'Nieve y niebla en toda la estación.');
});

test('la humedad en la cota decide la nube, no la visibilidad de la celda', () => {
  const dentro = cota(2500, { visibilidad: 50, humedadCota: 95 }), fuera = cota(1838, { visibilidad: 50, humedadCota: 70 });
  assert.equal(dentro.enNube, true);
  assert.equal(dentro.visibilidad, 50);
  assert.equal(fuera.enNube, false);
  assert.equal(fuera.visibilidad, null, 'los modelos se contradicen: sin dato, no una cifra inventada');
  assert.equal(cota(2500, { visibilidad: 50 }).enNube, true, 'sin humedad, como hasta ahora');
});

test('dice en qué cota hay niebla y a qué horas', () => {
  const d = { horas: [11, 12, 13].map(h => hora(h, 100, SECS)) };
  for (const h of d.horas) for (const [id, s] of Object.entries(h.estado.sectores)) {
    s.cotas.alta = cota(2500, { visibilidad: 100, humedadCota: h.hora === 13 ? 95 : 80 });
    s.cotas.media = cota(2200, { visibilidad: 100, humedadCota: 80 });
    s.cotas.baja = cota(SECS[id].base, { visibilidad: 100, humedadCota: 95 });
  }
  assert.match(detalleSector(d, 'beret'), /Niebla en la cota alta a las 13 h y la base de 11 a 13 h\./);
});
