// web/mundo/aludes.js: cuándo se enseña un grado de peligro de aludes.
//
// Sin red ni navegador. Los datos tienen la forma de
// web/datos/aludes_aragon.json (pipeline/boletin_aludes.py). Se ejecuta con
// `node --test tests/aludes.test.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-aludes-'));
copyFileSync(new URL('../web/mundo/aludes.js', import.meta.url), join(tmp, 'aludes.js'));
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { situacion, fraseGrados, cuando, juntaAludes, boletinAragonHtml, pieAragon } = await import(join(tmp, 'aludes.js'));

const g = (grado, desde = null, hasta = null, periodo = 'todo', motivo = null) => ({ grado, motivo, desde, hasta, periodo });
const horas = { emitido: '2026-12-21T16:00:00Z', desde: '2026-12-21T16:00:00Z', hasta: '2026-12-22T16:00:00Z' };
const PORTALET = { id: 'ES-AR-04', nombre: 'Canal Roya-Portalet' };
const COLLARADA = { id: 'ES-AR-06', nombre: 'Collarada-Telera' };
const bol = (zonas = {}) => ({
  estado: 'ok', leido: '2026-12-21T17:20:00Z', emitido: horas.emitido,
  zonas: {
    'ES-AR-04': { nombre: PORTALET.nombre, ...horas, grado_max: 4, grados: [g(4, 2200), g(3, null, 2200)], frase: 'Placas de viento.' },
    'ES-AR-06': { nombre: COLLARADA.nombre, ...horas, grado_max: 3, grados: [g(3)], frase: null },
    ...zonas,
  },
});
const DENTRO = new Date('2026-12-22T09:00:00Z');
const ENLACE = '<a href="https://aludes.aragon.es/">oficial</a>';
const una = { zonas: [PORTALET], fuera_pct: 0 };
const html = (b, a = una, ahora = DENTRO) => boletinAragonHtml(b, a, ENLACE, ahora).replace(/\s+/g, ' ');
// Ni la pastilla del grado ni un número con nombre de grado.
const sinGrado = h => {
  assert.doesNotMatch(h, /tr-grado|\d \((Débil|Limitado|Notable|Fuerte|Muy fuerte)\)/);
  assert.match(h, /no significa peligro bajo/);
  assert.match(h, /aludes\.aragon\.es|Météo-France/);
};

test('en vigor: grado, reparto por altitud, fuente, emisión y validez', () => {
  const h = html(bol());
  assert.match(h, /tr-grado" style="--c:#FF0000">4</);
  assert.match(h, /Peligro de aludes 4 \(Fuerte\), el más alto de la zona/);
  assert.match(h, /4 \(Fuerte\) por encima de 2\.200 m; 3 \(Notable\) por debajo de 2\.200 m\./);
  assert.match(h, /AEMET y el Gobierno de Aragón para «Canal Roya-Portalet»/);
  assert.match(h, /Emitido el 21 dic a las 17:00\. Válido hasta el 22 dic a las 17:00\./);
  assert.match(h, /Placas de viento\./);
  assert.match(h, /Boletín completo: <a /);
});

test('un solo grado para toda la zona no repite el reparto', () => {
  const h = html(bol(), { zonas: [COLLARADA], fuera_pct: 0 });
  assert.match(h, /Peligro de aludes 3 \(Notable\)<\/b>/);
  assert.doesNotMatch(h, /el más alto de la zona/);
});

test('caduca a su hora exacta y deja de enseñar el grado', () => {
  assert.equal(situacion(bol(), 'ES-AR-04', new Date('2026-12-22T15:59:59Z')), 'vigente');
  assert.equal(situacion(bol(), 'ES-AR-04', new Date('2026-12-22T16:00:00Z')), 'caducado');
  const h = html(bol(), una, new Date('2026-12-22T16:00:00Z'));
  assert.match(h, /caducado\. El último que ha leído COTA valía hasta el 22 dic a las 17:00/);
  sinGrado(h);
});

test('sin boletín: cargando, pendiente, con error o sin fichero', () => {
  assert.match(html(null), /cargando/);
  assert.match(html({ estado: 'pendiente' }), /COTA no lee todavía.*la zona «Canal Roya-Portalet»/);
  sinGrado(html({ estado: 'pendiente' }));
  for (const b of [{ estado: 'error' }, {}, { estado: 'ok' }]) sinGrado(html(b));
  assert.match(html({ estado: 'error' }), /COTA no lo ha podido leer/);
});

test('zona ausente, ilegible, futura o sin valorar: nunca un grado', () => {
  const con = z => bol({ 'ES-AR-04': { nombre: 'x', ...horas, ...z } });
  const sin = bol(); delete sin.zonas['ES-AR-04'];
  sinGrado(html(sin));
  sinGrado(html(con({ ilegible: 'grado que no se entiende' })));
  sinGrado(html(con({ grados: [] })));
  sinGrado(html(con({ grados: [g(6)] })));
  sinGrado(html(con({ grados: [g(4)], hasta: 'mañana' })));
  assert.equal(situacion(con({ grados: [g(4)] }), 'ES-AR-04', new Date('2026-12-21T15:00:00Z')), 'futuro');
  const nieve = html(con({ grados: [g(null, null, null, 'todo', 'sin nieve')] }));
  assert.match(nieve, /no da grado \(sin nieve\)/);
  assert.doesNotMatch(nieve, /tr-grado/);
});

test('entre dos zonas se enseñan las dos, primero la de más peligro', () => {
  const h = html(bol(), { zonas: [COLLARADA, PORTALET], fuera_pct: 25 });
  assert.ok(h.indexOf('aludes 4 (Fuerte)') < h.indexOf('aludes 3 (Notable)'));
  assert.match(h, /varias zonas del boletín\. Mira el grado de cada una/);
  assert.match(h, /Una parte queda fuera de las zonas/);
});

test('dos zonas con la misma lectura van en una tarjeta con los dos nombres', () => {
  const b = bol(); b.zonas['ES-AR-06'] = { ...b.zonas['ES-AR-04'], nombre: COLLARADA.nombre };
  const h = html(b, { zonas: [PORTALET, COLLARADA], fuera_pct: 0 });
  assert.equal(h.match(/tr-grado/g).length, 1);
  assert.match(h, /para «Canal Roya-Portalet» y «Collarada-Telera»\. Emitido/);
  b.zonas['ES-AR-06'].grados = [g(4, 2000), g(3, null, 2000)];       // otra altitud: dos tarjetas
  assert.equal(html(b, { zonas: [PORTALET, COLLARADA], fuera_pct: 0 }).match(/tr-grado/g).length, 2);
});

test('fuera de las zonas no se da el grado de la vecina', () => {
  sinGrado(html(bol(), { zonas: [], fuera_pct: 100 }));
  sinGrado(html(bol(), null));
});

test('dos partes del periodo, cada una con su grado', () => {
  assert.equal(fraseGrados([g(2, null, null, 'primero'), g(3, 2400, null, 'despues'), g(2, null, 2400, 'despues')]),
    'Primera parte del periodo: 2 (Limitado). Más tarde: 3 (Notable) por encima de 2.400 m; 2 (Limitado) por debajo de 2.400 m.');
  assert.equal(fraseGrados([g(2, 'bosque'), g(1, null, 'bosque')]),
    '2 (Limitado) por encima del límite del bosque; 1 (Débil) por debajo del límite del bosque.');
  assert.equal(fraseGrados([g(2)]), '');
});

test('los tramos de una ruta juntan sus zonas sin repetir', () => {
  const j = juntaAludes([{ zonas: [PORTALET], fuera_pct: 0 }, { zonas: [PORTALET, COLLARADA], fuera_pct: 12 }]);
  assert.deepEqual(j, { zonas: [PORTALET, COLLARADA], fuera_pct: 12 });
  assert.equal(juntaAludes([undefined]).fuera_pct, 100);
});

test('horas de Madrid también en verano, y el pie dice si se ha leído', () => {
  assert.equal(cuando('2026-04-10T15:00:00Z'), '10 abr a las 17:00');
  assert.match(pieAragon(bol()), /leído por COTA el 21 dic a las 18:20/);
  assert.match(pieAragon({ estado: 'pendiente' }), /no lo ha leído/);
});

test('el texto del boletín no puede meter HTML', () => {
  const b = bol(); b.zonas['ES-AR-04'].frase = '<img src=x onerror=alert(1)>';
  assert.doesNotMatch(html(b), /<img/);
});

test('ningún texto lleva «·»', () => {
  for (const b of [bol(), null, { estado: 'pendiente' }, { estado: 'error' }]) assert.doesNotMatch(html(b), /·/);
});
