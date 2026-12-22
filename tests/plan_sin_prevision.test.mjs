// plan.html con la previsión caducada (web/mundo/ruta.js → pintaRuta): si la
// previsión guardada acaba antes de hoy, no queda ningún día que planear. La
// sección no puede quedarse vacía: dice que no hay previsión vigente y hasta
// qué día llegaba la última, sin proponer recorrido.
// Ejecutar: node --test tests/plan_sin_prevision.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Los módulos de web/ son ES y el package.json del repo dice CommonJS: se
// copian a una carpeta temporal marcada como módulo, como en plan_dia.test.mjs.
const tmp = mkdtempSync(join(tmpdir(), 'cota-plan-caducado-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { pintaRuta } = await import(join(tmp, 'ruta.js'));
const { normaliza } = await import(join(tmp, 'meteo.js'));

/** Lo mínimo del contenedor que pintaRuta toca antes de decidir. */
const contenedor = () => ({
  innerHTML: '<p>lo de antes</p>', hidden: true, dataset: {},
  classList: { add() {}, remove() {}, toggle() {} },
  querySelector: () => null, querySelectorAll: () => [],
});

test('con la previsión caducada dice hasta qué día llegaba, sin recorrido', () => {
  // Como web/datos/sierra-nevada/prevision.json del repositorio: del 8 al 10
  // de diciembre, hasta las 19 h. Con el reloj después, indiceDeHora da la
  // última hora, ya fuera del horario de esquí: no queda ningún día.
  const horas = [];
  for (const d of ['2026-12-08', '2026-12-09', '2026-12-10'])
    for (let h = 0; h < 24 && !(d === '2026-12-10' && h > 19); h++) horas.push(`${d}T${String(h).padStart(2, '0')}:00`);
  const doc = { horas, sectores: {} };
  const cont = contenedor();
  pintaRuta(cont, doc, {}, { tramos: [] }, normaliza, { fecha: '2026-12-22', iAhora: horas.length - 1 });
  assert.equal(cont.hidden, false);
  assert.match(cont.innerHTML, /No hay previsión vigente/);
  assert.match(cont.innerHTML, /jueves 10 de diciembre/);
  assert.doesNotMatch(cont.innerHTML, /rt-linea|Plan A|Calculando/);
  assert.doesNotMatch(cont.innerHTML, /·/);
});
