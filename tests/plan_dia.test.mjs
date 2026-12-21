// El plan del día (web/mundo/ruta.js → calculaRuta) tiene que cumplir lo que
// pidió Javier, sea cual sea la previsión: el principiante no sale de su
// sector, nadie repite más de la cuenta, se respeta el horario y lo que se
// pide evitar, y siempre se vuelve al coche. Se prueba con los datos
// publicados (web/datos), todos los días, niveles y aparcamientos.
// Ejecutar: node --test tests/plan_dia.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Los módulos de web/ son ES y el package.json del repo dice CommonJS: se
// copian a una carpeta temporal marcada como módulo, como en balance.test.mjs.
const tmp = mkdtempSync(join(tmpdir(), 'cota-plan-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { calculaRuta, usaEstacion, cerradaPorTemporada, estadoPorParte, ENTRADAS, NIVELES_ESQUI, ABRE, ULTIMA_SUBIDA, CIERRA } = await import(join(tmp, 'ruta.js'));
const { normaliza } = await import(join(tmp, 'meteo.js'));

const dato = f => JSON.parse(readFileSync(new URL(`../web/datos/${f}`, import.meta.url)));
const doc = dato('prevision.json'), sol = dato('pistas_sol.json'), pano = dato('panorama.json');
const FECHAS = [...new Set(doc.horas.map(h => h.slice(0, 10)))];
const MARGEN = 20;          // minutos que el plan puede pasar del cierre bajando al coche
const REPITE_MAX = 5;       // 3, o 5 con condiciones excepcionales

const plan = (fecha, nivel, inicio, mas = {}) =>
  calculaRuta(doc, pano, sol, normaliza, { fecha, iAhora: 0, nivel, inicio, ...mas });
const etapas = r => r.items.filter(x => x.tipo === 'etapa');
const vueltas = r => etapas(r).flatMap(e => e.filas.filter(f => f.tipo === 'bloque').flatMap(b => b.vueltas));
const difDe = r => vueltas(r).flatMap(v => (v.baja?.d.tramos || []).map(t => sol.tramos[t].dif)).filter(d => d && d !== 'desconocida');
const cada = fn => { for (const f of FECHAS) for (const n of NIVELES_ESQUI) for (const e of ENTRADAS) fn(f, n, e, `${f} ${n.id} ${e.id}`); };

const planes = new Map();
cada((f, n, e, k) => planes.set(k, plan(f, n.id, e.id)));

test('hay plan para cada día, nivel y aparcamiento', () => {
  cada((f, n, e, k) => {
    const r = planes.get(k);
    assert.ok(r?.resumen && etapas(r).length, `sin plan: ${k}`);
    assert.equal(r.items[0].tipo, 'inicio', k);
    assert.equal(r.items.at(-1).tipo, 'fin', k);
  });
});

test('el horario se respeta y se vuelve al coche', () => {
  cada((f, n, e, k) => {
    const r = planes.get(k), fin = r.items.at(-1);
    assert.ok(r.resumen.desde >= ABRE, `${k}: empieza antes de abrir`);
    assert.ok(!fin.aprox, `${k}: no hay camino de vuelta al coche`);
    assert.ok(r.resumen.hasta + (fin.min || 0) <= CIERRA + MARGEN + 0.01, `${k}: llega al coche a las ${(r.resumen.hasta + (fin.min || 0)) / 60}`);
    for (const v of vueltas(r)) assert.ok(v.sube.t <= ULTIMA_SUBIDA + 0.01, `${k}: sube en ${v.sube.r.nombre} después de la última subida`);
  });
});

test('las horas del plan no retroceden', () => {
  cada((f, n, e, k) => {
    let t = 0;
    for (const v of vueltas(planes.get(k))) { assert.ok(v.sube.t >= t - 0.01, `${k}: ${v.sube.r.nombre}`); t = v.sube.t; }
  });
});

test('el principiante no sale del sector donde aparca ni pisa rojas o negras', () => {
  for (const f of FECHAS) for (const e of ENTRADAS) {
    const r = planes.get(`${f} debutante ${e.id}`);
    assert.deepEqual(r.resumen.orden, [e.sector], `${f} ${e.id}`);
    for (const v of vueltas(r)) assert.equal(v.sube.r.sector, e.sector, `${f} ${e.id}: sube en ${v.sube.r.nombre}`);
    assert.deepEqual(difDe(r).filter(d => !['novice', 'easy'].includes(d)), [], `${f} ${e.id}`);
  }
});

test('nadie baja por una dificultad que no es de su nivel', () => {
  cada((f, n, e, k) => {
    assert.deepEqual([...new Set(difDe(planes.get(k)).filter(d => !n.dif.includes(d)))], [], k);
  });
});

test('nadie repite más de la cuenta la misma pista o el mismo remonte', () => {
  cada((f, n, e, k) => {
    const usoR = new Map(), usoP = new Map();
    for (const v of vueltas(planes.get(k))) {
      usoR.set(v.sube.r.id, (usoR.get(v.sube.r.id) || 0) + 1);
      for (const nombre of new Set(v.baja?.d.nombres || [])) usoP.set(nombre, (usoP.get(nombre) || 0) + 1);
    }
    for (const [id, veces] of usoR) assert.ok(veces <= REPITE_MAX, `${k}: remonte ${id}, ${veces} veces`);
    for (const [nombre, veces] of usoP) assert.ok(veces <= REPITE_MAX, `${k}: ${nombre}, ${veces} veces`);
  });
});

test('«Evitar pistas negras» las quita todas', () => {
  for (const f of FECHAS) for (const e of ENTRADAS) {
    const r = plan(f, 'experto', e.id, { sinNegras: true });
    assert.deepEqual(difDe(r).filter(d => d === 'advanced' || d === 'expert' || d === 'freeride'), [], `${f} ${e.id}`);
  }
});

test('la hora de empezar y la duración mandan', () => {
  const f = FECHAS.at(-1);
  for (const n of NIVELES_ESQUI) {
    const r = plan(f, n.id, 'baqueira', { desdeMin: 10 * 60, durMin: 180 });
    const fin = r.items.at(-1);
    assert.equal(r.resumen.desde, 600, n.id);
    assert.ok(r.resumen.hasta + (fin.min || 0) <= 600 + 180 + MARGEN + 0.01, `${n.id}: acaba a las ${r.resumen.hasta / 60}`);
    assert.ok(!r.items.some(x => x.tipo === 'comida'), `${n.id}: con tres horas no se para a comer`);
  }
});

test('la pausa para comer no alarga el plan más allá de la hora de acabar', () => {
  for (const f of FECHAS) for (const dur of [240, 270, 300]) for (const desde of [10 * 60, 10 * 60 + 30]) {
    const r = plan(f, 'experto', 'baqueira', { desdeMin: desde, durMin: dur });
    const fin = r.items.at(-1);
    assert.ok(r.resumen.hasta + (fin.min || 0) <= desde + dur + MARGEN + 0.01,
      `${f}, de ${desde / 60} h y ${dur} min: acaba a las ${((r.resumen.hasta + (fin.min || 0)) / 60).toFixed(2)}`);
  }
});

test('la pausa para comer se puede quitar', () => {
  const f = FECHAS.at(-1);
  const con = plan(f, 'intermedio', 'baqueira'), sin = plan(f, 'intermedio', 'baqueira', { sinComida: true });
  assert.equal(con.items.filter(x => x.tipo === 'comida').length, 1);
  assert.equal(sin.items.filter(x => x.tipo === 'comida').length, 0);
  assert.ok(sin.resumen.subidas >= con.resumen.subidas);
});

test('sin tiempo antes del cierre no hay plan, y se dice', () => {
  const r = plan(FECHAS.at(-1), 'intermedio', 'baqueira', { desdeMin: 16 * 60 + 30 });
  assert.equal(r.items.length, 0);
  assert.match(r.titular, /no da tiempo/);
});

test('el Plan C sólo mete itinerarios con nieve nueva y buen tiempo', () => {
  for (const f of FECHAS) {
    const r = plan(f, 'experto', 'baqueira', { objetivo: 'C' });
    assert.ok(r.itinerarios, f);
    if (!r.itinerarios.aptos) assert.deepEqual(difDe(r).filter(d => d === 'freeride'), [], f);
  }
});

// Va la última: `usaEstacion` cambia las entradas de todo el módulo.
test('Sierra Nevada: plan para cada día, nivel y aparcamiento, con las mismas reglas', async () => {
  const en = f => dato(`sierra-nevada/${f}`);
  const docS = en('prevision.json'), solS = en('pistas_sol.json'), panoS = en('panorama.json');
  usaEstacion('sierra-nevada');
  const { ENTRADAS: entradas } = await import(join(tmp, 'ruta.js'));
  assert.deepEqual(entradas.map(e => e.id).includes('pradollano'), true);
  for (const fecha of new Set(docS.horas.map(h => h.slice(0, 10)))) for (const n of NIVELES_ESQUI) for (const e of entradas) {
    const k = `${fecha} ${n.id} ${e.id}`;
    const r = calculaRuta(docS, panoS, solS, normaliza, { fecha, iAhora: 0, nivel: n.id, inicio: e.id });
    if (n.id === 'debutante' && e.sinPrincipiante) { assert.equal(r.titular, e.sinPrincipiante, k); continue; }
    assert.ok(r?.resumen && etapas(r).length, `sin plan: ${k}`);
    const fin = r.items.at(-1);
    assert.equal(fin.tipo, 'fin', k);
    assert.ok(!fin.aprox, `${k}: no hay camino de vuelta al coche`);
    assert.ok(r.resumen.hasta + (fin.min || 0) <= CIERRA + MARGEN + 0.01, `${k}: llega tarde al coche`);
    for (const v of vueltas(r)) assert.ok(v.sube.t <= ULTIMA_SUBIDA + 0.01, `${k}: ${v.sube.r.nombre}`);
    if (n.id === 'debutante') {
      const dif = vueltas(r).flatMap(v => (v.baja?.d.tramos || []).map(t => solS.tramos[t].dif)).filter(d => d && d !== 'desconocida');
      assert.deepEqual(dif.filter(d => !['novice', 'easy'].includes(d)), [], k);
    }
  }
});

// Las estaciones completas que llegaron después (2026-12-14), con las mismas
// reglas. En Astún-Candanchú, además, el plan no cambia de estación: ningún
// remonte une Astún y Candanchú.
// Formigal y Cerler, igual (2026-12-14). Formigal guarda el panorama y las
// pistas en la carpeta de su zona.
for (const [id, dominio, zona = ''] of [['grandvalira', null],
  ['astun-candanchu', { tuca: 'Candanchú', tobazo: 'Candanchú', raca: 'Astún', sarrios: 'Astún' }],
  ['formigal-panticosa', null, 'formigal/'], ['cerler', null]]) {
  test(`${id}: plan para cada día, nivel y aparcamiento, con las mismas reglas`, async () => {
    const en = f => dato(`${id}/${f}`);
    const docE = en('prevision.json'), solE = en(`${zona}pistas_sol.json`), panoE = en(`${zona}panorama.json`);
    usaEstacion(id);
    const { ENTRADAS: entradas } = await import(join(tmp, 'ruta.js'));
    for (const fecha of new Set(docE.horas.map(h => h.slice(0, 10)))) for (const n of NIVELES_ESQUI) for (const e of entradas) {
      const k = `${id} ${fecha} ${n.id} ${e.id}`;
      const r = calculaRuta(docE, panoE, solE, normaliza, { fecha, iAhora: 0, nivel: n.id, inicio: e.id });
      if (n.id === 'debutante' && e.sinPrincipiante) { assert.equal(r.titular, e.sinPrincipiante, k); continue; }
      assert.ok(r?.resumen && etapas(r).length, `sin plan: ${k}`);
      const fin = r.items.at(-1);
      assert.equal(fin.tipo, 'fin', k);
      assert.ok(!fin.aprox, `${k}: no hay camino de vuelta al coche`);
      assert.ok(r.resumen.hasta + (fin.min || 0) <= CIERRA + MARGEN + 0.01, `${k}: llega tarde al coche`);
      for (const v of vueltas(r)) assert.ok(v.sube.t <= ULTIMA_SUBIDA + 0.01, `${k}: ${v.sube.r.nombre}`);
      if (n.id === 'debutante') {
        const dif = vueltas(r).flatMap(v => (v.baja?.d.tramos || []).map(t => solE.tramos[t].dif)).filter(d => d && d !== 'desconocida');
        assert.deepEqual(dif.filter(d => !['novice', 'easy'].includes(d)), [], k);
      }
      if (dominio) {
        const donde = new Set(vueltas(r).map(v => dominio[v.sube.r.sector]));
        assert.deepEqual([...donde], [dominio[e.sector]], `${k}: cambia de estación`);
      }
    }
    usaEstacion('baqueira-beret');
  });
}

// Javier, 2026-12-14: «si la estación está cerrada NO PUEDES proponer plan
// del día». Fuera de las fechas que ha anunciado la estación, o sin fecha de
// apertura, cerradaPorTemporada da el motivo y pintaRuta no calcula nada.
test('con la estación cerrada no hay plan', () => {
  const t = { abre: '2026-12-19', cierra: '2027-04-04', visto: '2026-12-14', fuente: 'la estación' };
  assert.match(cerradaPorTemporada('2026-12-14', t), /abre el sábado 19 de diciembre/);
  assert.equal(cerradaPorTemporada('2026-12-19', t), null);
  assert.equal(cerradaPorTemporada('2027-04-04', t), null);
  assert.match(cerradaPorTemporada('2027-04-05', t), /acabó/);
  assert.match(cerradaPorTemporada('2027-01-10', { ...t, abre: null }), /no ha anunciado/);
  assert.match(cerradaPorTemporada('2027-01-10', null), /no tiene las fechas/);
  // Abrió y volvió a cerrar: cerrada desde la pausa hasta que reabra.
  const p = { ...t, abre: '2026-12-04', pausa: { desde: '2026-12-11', hasta: null, motivo: 'a la espera de nieve' } };
  assert.equal(cerradaPorTemporada('2026-12-10', p), null);
  assert.match(cerradaPorTemporada('2026-12-14', p), /cerrada desde el viernes 11 de diciembre a la espera de nieve y aún no ha dicho/);
  const p2 = { ...p, pausa: { ...p.pausa, hasta: '2026-12-19' } };
  assert.match(cerradaPorTemporada('2026-12-14', p2), /vuelve a abrir el sábado 19 de diciembre/);
  assert.equal(cerradaPorTemporada('2026-12-19', p2), null);
  // Cada estación con plan tiene sus fechas.
  for (const id of ['baqueira-beret', 'sierra-nevada', 'grandvalira', 'astun-candanchu', 'formigal-panticosa', 'cerler']) {
    usaEstacion(id);
    assert.doesNotMatch(cerradaPorTemporada('2027-01-10') || '', /no tiene las fechas/, id);
  }
  usaEstacion('baqueira-beret');
});

// El parte de la estación del día manda sobre las fechas (2026-12-14): si
// dice cerrada, no hay plan aunque el calendario diga abierta; si funciona
// algún remonte, hay plan aunque el calendario no lo sepa. Vale para su día
// y, emitido por la tarde, para el siguiente.
test('el parte del día manda sobre las fechas de temporada', () => {
  const cerrada = { estado: 'ok', emitido: '2026-12-03T12:54', abierta: false, cifras: { remontes: null } };
  assert.match(estadoPorParte(cerrada, '2026-12-03').cerrada, /parte de la estación del 3 de diciembre a las 12:54, está cerrada/);
  assert.equal(estadoPorParte(cerrada, '2026-12-04'), null);       // de mediodía: no vale para mañana
  assert.equal(estadoPorParte(cerrada, '2026-12-14'), null);
  // ATUDEM no da la hora del parte: se dice cuándo se consultó.
  assert.match(estadoPorParte({ ...cerrada, hora_propia: false, consultado_en: '2026-12-03T12:10:00Z' }, '2026-12-03').cerrada,
    /parte de la estación en ATUDEM \(consultado el 3 de diciembre a las 13:10\), está cerrada/);
  const abierta = { estado: 'ok', emitido: '2026-12-14T16:32', abierta: null, cifras: { remontes: 10 } };
  assert.deepEqual(estadoPorParte(abierta, '2026-12-14'), { abierta: true });
  assert.deepEqual(estadoPorParte(abierta, '2026-12-15'), { abierta: true });
  assert.equal(estadoPorParte(abierta, '2026-12-16'), null);
  assert.equal(estadoPorParte({ estado: 'pendiente' }, '2026-12-14'), null);
  assert.equal(estadoPorParte(null, '2026-12-14'), null);
});

