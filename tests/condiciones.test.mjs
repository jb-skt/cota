// Dónde y cuándo se esquía mejor (web/mundo/condiciones.js y la nota del
// tiempo de prevision.js → puntuaTiempo): rangos, coherencia, datos ausentes,
// fiabilidad, orden del ranking y ventanas. Con los datos publicados y con
// cotas inventadas para mover una variable cada vez.
// Ejecutar: node --test tests/condiciones.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-cond-'));
cpSync(new URL('../web/mundo/', import.meta.url), tmp, { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { condicionesDia, rankingHora, celda, fiabilidad, mejorVentana, CONDICIONES } = await import(join(tmp, 'condiciones.js'));
const { normaliza, derivaCota } = await import(join(tmp, 'meteo.js'));
const { valoraCota, puntuaTiempo, sueloDelDia, PUNTUACION } = await import(join(tmp, 'prevision.js'));
const { calculaRuta } = await import(join(tmp, 'ruta.js'));

const dato = f => JSON.parse(readFileSync(new URL(`../web/datos/${f}`, import.meta.url)));
const doc = dato('prevision.json'), sol = dato('pistas_sol.json'), pano = dato('panorama.json');
const FECHAS = [...new Set(doc.horas.map(h => h.slice(0, 10)))];
const AHORA = new Date(doc.generado_en).getTime() + 3600000;
const dia = (fecha, d = doc) => condicionesDia(d, sol, normaliza, { fecha, iAhora: 0, suelo: sueloDelDia(d, fecha, 0, normaliza), ahora: AHORA });

// Una cota con buen tiempo; cada prueba cambia lo suyo.
const BUENA = { temperatura: -4, rocio: -12, viento: 8, rachas: 15, direccion: 300, precipitacion: 0, fase: null, nieve: 0,
  nubosidad: 10, nubosidadBaja: 0, nubosidadMedia: 0, nubosidadAlta: 10, visibilidad: 40000, congelacion: 1800, miembros: 3, acuerdo: 'coinciden' };
const cota = (cambios = {}) => derivaCota({ ...BUENA, ...cambios }, 2400, 1600);
const sector = c => ({ id: 'x', nombre: 'X', cotas: { alta: c, media: c, baja: c } });
const NIEVE = { puntos: 83, estado: 'fria', etq: 'Fría, sin transformar', sol: 100, pistas: 5 };

test('las 12 combinaciones de sector y cota salen a cada hora de esquí', () => {
  for (const f of FECHAS) {
    const c = dia(f);
    assert.ok(c, `sin condiciones el ${f}`);
    assert.equal(c.horas.length, 8, 'ocho horas, de 9 a 17');
    for (const h of c.horas) {
      const l = c.porHora.get(h.hora);
      assert.equal(l.length, 12, `${f} ${h.hora} h`);
      assert.equal(new Set(l.map(x => `${x.sector}|${x.cota}`)).size, 12);
    }
  }
});

test('la puntuación y la fiabilidad están siempre entre 0 y 100', () => {
  for (const f of FECHAS) for (const x of dia(f).celdas) {
    assert.ok(x.puntos >= 0 && x.puntos <= 100 && Number.isInteger(x.puntos), `${x.sector} ${x.cota} ${x.hora}: ${x.puntos}`);
    assert.ok(x.fiabilidad.valor >= 0 && x.fiabilidad.valor <= 100);
    for (const v of Object.values(x.componentes)) assert.ok(v == null || (v >= 0 && v <= 100));
  }
  // y en los extremos inventados
  for (const c of [cota({ viento: 150, rachas: 200 }), cota({ visibilidad: 5 }), cota({ precipitacion: 30, fase: 'lluvia' }), cota({ temperatura: -45 })]) {
    const p = puntuaTiempo(c).puntos;
    assert.ok(p >= 0 && p <= 100);
  }
});

test('más viento, menos visibilidad, más lluvia o peor nieve nunca suben la nota', () => {
  const baja = (campo, valores, extra = {}) => {
    let antes = Infinity;
    for (const v of valores) {
      const p = puntuaTiempo(cota({ ...extra, [campo]: v })).puntos;
      assert.ok(p <= antes + 1e-9, `${campo}=${v}: ${p} > ${antes}`);
      antes = p;
    }
  };
  baja('rachas', [10, 30, 50, 70, 90, 120]);
  baja('viento', [0, 20, 40, 60, 80]);
  baja('visibilidad', [40000, 10000, 3000, 800, 150, 20]);
  baja('precipitacion', [0, 0.3, 1, 3], { fase: 'lluvia' });
  baja('precipitacion', [0, 0.3, 1, 3], { fase: 'nieve' });
  baja('temperatura', [-5, -12, -18, -25, -30]);
  // la lluvia pesa más que la misma agua en nieve
  assert.ok(puntuaTiempo(cota({ precipitacion: 1, fase: 'lluvia' })).puntos < puntuaTiempo(cota({ precipitacion: 1, fase: 'nieve' })).puntos);
  // la nieve de las pistas
  let antes = Infinity;
  for (const puntos of [100, 83, 60, 30]) {
    const p = celda(sector(cota()), 'alta', { ...NIEVE, puntos }).puntos;
    assert.ok(p <= antes); antes = p;
  }
  // un factor malo manda: con ventisca da igual que lo demás acompañe
  assert.ok(puntuaTiempo(cota({ viento: 70, rachas: 100 })).puntos < 30);
});

test('la falta de datos no mejora la nota', () => {
  const completa = celda(sector(cota()), 'alta', NIEVE);
  for (const campo of ['viento', 'visibilidad', 'precipitacion', 'temperatura']) {
    const c = cota({ [campo]: null, ...(campo === 'viento' ? { rachas: null } : {}) });
    const x = celda(sector(c), 'alta', NIEVE);
    assert.ok(x.puntos < completa.puntos, `sin ${campo}: ${x.puntos} no es menor que ${completa.puntos}`);
    assert.ok(valoraCota(c).puntos <= PUNTUACION.TOPE_SIN_DATO);
    assert.equal(x.datos, 'parciales');
    assert.ok(x.fiabilidad.valor < completa.fiabilidad.valor);
  }
  const sinNieve = celda(sector(cota()), 'alta', null);
  assert.ok(sinNieve.puntos < completa.puntos && sinNieve.puntos <= PUNTUACION.TOPE_SIN_DATO);
  assert.equal(sinNieve.componentes.nieve, null);
  // una cota mala no pasa a parecer buena por quitarle el dato malo
  const ventisca = celda(sector(cota({ viento: 80, rachas: 110 })), 'alta', NIEVE);
  const sinViento = celda(sector(cota({ viento: null, rachas: null })), 'alta', NIEVE);
  assert.ok(sinViento.puntos <= PUNTUACION.TOPE_SIN_DATO && sinViento.puntos < completa.puntos && ventisca.puntos < sinViento.puntos);
});

test('la fiabilidad responde a los modelos y a los datos, no a lo buenas que sean las condiciones', () => {
  const base = { generadoEn: doc.generado_en, ahora: AHORA, instante: AHORA + 3 * 3600000 };
  const f = (c, mas = {}) => fiabilidad(c, { ...base, ...mas }).valor;
  assert.ok(f(cota({ acuerdo: 'discrepan' })) < f(cota({ acuerdo: 'algo' })) && f(cota({ acuerdo: 'algo' })) < f(cota()));
  assert.ok(f(cota({ miembros: 1, acuerdo: 'un_modelo' })) < f(cota({ miembros: 2 })) && f(cota({ miembros: 2 })) < f(cota()));
  assert.ok(f(cota(), { ausentes: 2 }) < f(cota(), { ausentes: 1 }) && f(cota(), { ausentes: 1 }) < f(cota()));
  assert.ok(f(cota(), { ahora: AHORA + 40 * 3600000, instante: AHORA + 43 * 3600000 }) < f(cota()), 'una previsión vieja es menos fiable');
  assert.ok(f(cota(), { instante: AHORA + 70 * 3600000 }) < f(cota()), 'a tres días vista, menos');
  // mismas fuentes, tiempo opuesto: misma fiabilidad
  assert.equal(f(cota({ viento: 90, rachas: 130, visibilidad: 100 })), f(cota()));
  const x = fiabilidad(cota({ acuerdo: 'discrepan' }), base);
  assert.ok(x.factores.some(k => k.id === 'acuerdo' && /discrepan/.test(k.texto)), 'dice por qué');
});

test('el ranking de cada hora va de mayor a menor y es reproducible', () => {
  for (const f of FECHAS) {
    const c = dia(f);
    for (const h of c.horas) {
      const l = rankingHora(c, h.hora).lista;
      for (let k = 1; k < l.length; k++) assert.ok(l[k - 1].puntos >= l[k].puntos);
      assert.equal(rankingHora(c, h.hora).mejor, l[0]);
    }
    assert.equal(c.ranking.puntual.puntos, Math.max(...c.celdas.map(x => x.puntos)));
    for (let k = 1; k < c.ranking.sectores.length; k++) assert.ok(c.ranking.sectores[k - 1].media >= c.ranking.sectores[k].media);
  }
  // Mismos datos, mismo resultado (documento nuevo: sin la caché).
  const copia = JSON.parse(JSON.stringify(doc));
  const a = dia(FECHAS[1]), b = dia(FECHAS[1], copia);
  assert.deepEqual(b.celdas.map(x => [x.sector, x.cota, x.hora, x.puntos, x.fiabilidad.valor]),
                   a.celdas.map(x => [x.sector, x.cota, x.hora, x.puntos, x.fiabilidad.valor]));
  assert.deepEqual(b.ranking.ventana && [b.ranking.ventana.sector, b.ranking.ventana.cota, b.ranking.ventana.desde, b.ranking.ventana.hasta],
                   a.ranking.ventana && [a.ranking.ventana.sector, a.ranking.ventana.cota, a.ranking.ventana.desde, a.ranking.ventana.hasta]);
});

test('una ventana no se construye con un pico de una hora', () => {
  const serie = notas => notas.map((puntos, k) => ({ hora: 9 + k, puntos, fiabilidad: { valor: 90 } }));
  // un pico de 95 a las 11 entre horas de 55: gana la meseta larga de 80
  const v = mejorVentana(serie([55, 55, 95, 55, 80, 80, 80, 80]));
  assert.ok(v.n >= 3 && v.desde >= 13, `ventana ${v.desde}-${v.hasta}`);
  assert.ok(v.n >= CONDICIONES.VENTANA_MIN_H);
  // entre ventanas parecidas, la más larga
  const larga = mejorVentana(serie([78, 80, 79, 80, 78, 79, 80, 79]));
  assert.equal(larga.n, 8);
  // un bache parte la ventana
  const partida = mejorVentana(serie([85, 85, 85, 40, 85, 85]));
  assert.ok(partida.n <= 3);
  // con las horas reales: nunca de una hora si quedan más
  for (const f of FECHAS) assert.ok(dia(f).ranking.ventana.n >= 2);
});

test('cada celda explica su nota: componentes, variables y factores', () => {
  const c = dia(FECHAS[1]);
  for (const x of c.celdas) {
    assert.deepEqual(Object.keys(x.componentes).sort(), ['nieve', 'precipitacion', 'temperatura', 'viento', 'visibilidad']);
    assert.ok('temperatura' in x.variables && 'viento' in x.variables && 'acuerdo' in x.variables);
    assert.ok(Array.isArray(x.positivos) && Array.isArray(x.negativos));
    assert.ok(['completos', 'parciales', 'sin_datos'].includes(x.datos));
    assert.ok(x.fiabilidad.factores.length >= 2 && ['alta', 'media', 'baja'].includes(x.fiabilidad.nivel));
  }
  const mala = celda(sector(cota({ viento: 75, rachas: 105 })), 'alta', NIEVE);
  assert.ok(mala.negativos.some(f => f.id === 'viento'), 'el viento sale entre lo que resta');
  assert.equal(c.calibrado, false, 'la versión inicial no se da por calibrada');
});

test('el plan usa la nota del tiempo a la hora de paso', () => {
  // Un temporal por la tarde en Beret: el plan de un intermedio que sale de
  // Beret cambia respecto al del mismo día sin temporal.
  const f = FECHAS[1];
  const d2 = JSON.parse(JSON.stringify(doc));
  d2.horas.forEach((h, i) => {
    if (h.slice(0, 10) !== f || Number(h.slice(11, 13)) < 13) return;
    for (const n of ['alta', 'media', 'baja']) {
      d2.sectores.beret.cotas[n].series.viento[i] = 85;
      d2.sectores.beret.cotas[n].series.rachas[i] = 120;
    }
  });
  const plan = d => calculaRuta(d, pano, sol, normaliza, { fecha: f, iAhora: 0, nivel: 'intermedio', inicio: 'beret' });
  const sectoresTarde = r => r.items.filter(x => x.tipo === 'etapa' && !x.traslado)
    .flatMap(e => e.filas.filter(b => b.tipo === 'bloque').flatMap(b => b.vueltas))
    .filter(v => v.baja && v.baja.t >= 13 * 60 + 30).map(v => v.baja.r.sector);
  const normal = plan(doc), temporal = plan(d2);
  assert.ok(normal?.resumen && temporal?.resumen, 'sigue habiendo plan');
  const enBeret = l => l.filter(s => s === 'beret').length / Math.max(1, l.length);
  assert.ok(enBeret(sectoresTarde(temporal)) <= enBeret(sectoresTarde(normal)), 'con temporal en Beret por la tarde no se pasa allí más tiempo');
  assert.ok(enBeret(sectoresTarde(temporal)) < 0.5, 'la tarde no se pasa en el sector con ventisca');
});

test('cada plan trae su nota de condiciones y las alternativas se distinguen', () => {
  for (const f of FECHAS.slice(0, 2)) {
    const p = o => calculaRuta(doc, pano, sol, normaliza, { fecha: f, iAhora: 0, nivel: 'intermedio', inicio: 'baqueira', objetivo: o });
    const a = p('A'), b = p('B');
    for (const r of [a, b]) {
      assert.ok(r.resumen.puntos >= 0 && r.resumen.puntos <= 100, 'nota del recorrido entre 0 y 100');
      assert.ok(r.resumen.minRemonte > 0 && r.resumen.minCola >= 0);
      assert.ok(Array.isArray(r.resumen.dudosas));
    }
    // A busca condiciones y B kilómetros: A no puede tener peor nota que B
    // por más de un empate, y B no puede bajar menos kilómetros que A.
    assert.ok(a.resumen.puntos >= b.resumen.puntos - 3, `${f}: A ${a.resumen.puntos} frente a B ${b.resumen.puntos}`);
    assert.ok(b.resumen.km >= a.resumen.km - 1, `${f}: B ${b.resumen.km} km frente a A ${a.resumen.km}`);
  }
});

test('sin parte ni afluencia medida no se inventan cierres ni colas reales', () => {
  const f = FECHAS[1];
  const r = calculaRuta(doc, pano, sol, normaliza, { fecha: f, iAhora: 0, nivel: 'intermedio', inicio: 'baqueira' });
  const subes = r.items.filter(x => x.tipo === 'etapa').flatMap(e => e.filas.filter(b => b.tipo === 'bloque').flatMap(b => b.vueltas)).map(v => v.sube);
  assert.ok(subes.length > 0);
  // Sin `afluencia` en la previsión, toda cola es estimada y lo dice.
  assert.equal(doc.afluencia ?? null, null);
  for (const s of subes) assert.notEqual(s.cola.medida, true, 'una cola estimada no se da por medida');
  // Sin `cierres`, ningún remonte ni pista queda fuera: mismo plan que con cierres vacíos.
  const r2 = calculaRuta(doc, pano, sol, normaliza, { fecha: f, iAhora: 0, nivel: 'intermedio', inicio: 'baqueira', cierres: { remontes: [], tramos: [] } });
  assert.equal(r2.resumen.subidas, r.resumen.subidas);
  assert.equal(r2.resumen.km, r.resumen.km);
});
