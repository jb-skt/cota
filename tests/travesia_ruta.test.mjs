// web/mundo/travesia_ruta.js: horario, tiempo por tramo, pegas y qué día.
//
// Sin red ni navegador: un grafo de dos nudos (una salida a 1.500 m y una
// cima a 2.100 m, cara norte) y una previsión de mentira de un sector con
// sus tres cotas. Se ejecuta con `node --test tests/travesia_ruta.test.mjs`.
//
// Los módulos de web/mundo son ES modules, pero el package.json del repo es
// CommonJS: se copian a una carpeta temporal con {"type": "module"}, como
// dice CLAUDE.md para probar la lógica del navegador en Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'cota-ruta-'));
cpSync(new URL('../web/mundo/', import.meta.url), join(tmp, 'mundo'), { recursive: true });
writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
const { calculaRuta, minutos, queDia, siguientes, recorrido, puntoEn, banda, caminosDeVuelta, gpx, PAUSA_REFUGIO_MIN } = await import(join(tmp, 'mundo', 'travesia_ruta.js'));

const DIAS = ['2026-12-10', '2026-12-11', '2026-12-12'];
const HORAS = DIAS.flatMap(d => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));

/** Previsión de un sector: tranquila salvo lo que cambie `toca(serie, i, cota)`. */
function prevision(toca = () => {}) {
  const cota = (m, nivel) => {
    const s = {
      temperatura: HORAS.map(() => 5 - (m - 1500) * 0.006), rocio: HORAS.map(() => -10),
      viento: HORAS.map(() => 5), rachas: HORAS.map(() => 10), direccion: HORAS.map(() => 180),
      precipitacion: HORAS.map(() => 0), fase: HORAS.map(() => null), nieve: HORAS.map(() => 0),
      nubosidad: HORAS.map(() => 0), nubosidadBaja: HORAS.map(() => 0), nubosidadMedia: HORAS.map(() => 0),
      nubosidadAlta: HORAS.map(() => 0), visibilidad: HORAS.map(() => 30000), congelacion: HORAS.map(() => 2800),
    };
    HORAS.forEach((_, i) => toca(s, i, nivel));
    return { m, ref: `punto ${nivel}`, lat: 42.70, lon: 0.90, series: s };
  };
  return { horas: HORAS, sectores: { s1: { nombre: 'S1', cotas: { baja: cota(1500, 'baja'), media: cota(1800, 'media'), alta: cota(2100, 'alta') } } } };
}

// 2 km hacia el sur subiendo 600 m: la ladera mira al norte.
const perfil = Array.from({ length: 21 }, (_, k) => [k * 100, 1500 + k * 30, 17]);
const sol = [0, 1000, 2000].map(m => ({ lat: 42.70 - m / 111320, lon: 0.90, z: 1500 + m * 0.3, pend: 17, ori: 0, m,
                                       horizonte: Array(36).fill(5) }));
const GRAFO = {
  nudos: [
    { id: 'a', tipo: 'salida', nombre: 'Aparcamiento', z: 1500, lat: 42.70, lon: 0.90 },
    { id: 'b', tipo: 'refugio', nombre: 'Refugio', z: 2100, lat: 42.70 - 2000 / 111320, lon: 0.90 },
  ],
  tramos: [{ id: 't1', ruta: 1, url: 'https://www.camptocamp.org/routes/1', titulo: 'Ruta de prueba', desde: 'a', hasta: 'b', perfil, sol, largo_m: 2000, sube_m: 600, baja_m: 0,
             orientacion: 0, linea: [[42.70, 0.90], [42.70 - 1000 / 111320, 0.90], [42.70 - 2000 / 111320, 0.90]] }],
};
const IDA = { salida: 'a', pasos: [{ tramo: 't1', sentido: 1 }], dia: DIAS[0], hora: '09:00', ritmo: 'normal' };
const IDA_Y_VUELTA = { ...IDA, pasos: [{ tramo: 't1', sentido: 1 }, { tramo: 't1', sentido: -1 }] };

test('horario: 350 m/h de subida, 4 km/h en llano, el mayor más la mitad del menor', () => {
  assert.equal(Math.round(minutos(350, 0, 0)), 60);
  assert.equal(Math.round(minutos(0, 0, 4000)), 60);
  assert.equal(Math.round(minutos(350, 0, 4000)), 90);
  assert.equal(Math.round(minutos(0, 1050, 0)), 60);           // se baja a tres veces el ritmo
  assert.equal(Math.round(minutos(300, 0, 0, 300)), 60);
});

test('los tramos se recorren en los dos sentidos', () => {
  assert.deepEqual(siguientes(GRAFO, 'a').map(s => [s.hasta, s.sentido]), [['b', 1]]);
  assert.deepEqual(siguientes(GRAFO, 'b').map(s => [s.hasta, s.sentido]), [['a', -1]]);
});

test('sin pegas con tiempo tranquilo, y la hora de cada parada', () => {
  const r = calculaRuta(GRAFO, prevision(), IDA);
  assert.deepEqual(r.pegas, []);
  assert.equal(r.frase, 'Sin viento fuerte, niebla, lluvia ni nieve en la ruta a esas horas.');
  assert.equal(r.paradas[0].llegada, 9 * 60);
  // 600 m (1 h 43) y 2 km (30 min): 1 h 43 + 15 min = ~1 h 58
  assert.ok(Math.abs(r.paradas[1].llegada - (9 * 60 + 118)) <= 1, `llega a las ${r.paradas[1].llegada}`);
  assert.ok(Math.abs(r.paradas[1].tiempo.c.temperatura - 1.4) < 0.2);   // 5 − 600 × 0,006
});

test('la vuelta sube lo que el tramo baja y la pausa sólo va en un refugio intermedio', () => {
  const r = calculaRuta(GRAFO, prevision(), IDA_Y_VUELTA);
  assert.equal(r.tramos[1].sube, 0);
  assert.equal(r.tramos[1].baja, 600);
  assert.equal(r.paradas[1].sale - r.paradas[1].llegada, PAUSA_REFUGIO_MIN);
  assert.equal(r.paradas[2].sale, r.paradas[2].llegada);
});

test('el viento arriba a la hora de paso es una pega con su horario', () => {
  // ventisca en la cota alta de 10 a 11 h: se llega arriba hacia las 10:50
  const prev = prevision((s, i, nivel) => {
    const h = Number(HORAS[i].slice(11, 13));
    if (nivel === 'alta' && HORAS[i].startsWith(DIAS[0]) && h >= 10 && h <= 11) { s.viento[i] = 70; s.rachas[i] = 100; }
  });
  const r = calculaRuta(GRAFO, prev, IDA);
  assert.equal(r.peor.motivo, 'viento muy fuerte');
  assert.equal(r.peor.nivel, 2);
  assert.match(r.frase, /^Viento muy fuerte entre Aparcamiento y Refugio/);
});

test('nieve con viento del sur antes de pasar: indicio de placas en la cara norte', () => {
  const prev = prevision((s, i) => {
    if (HORAS[i].startsWith(DIAS[0]) && Number(HORAS[i].slice(11, 13)) <= 6) {
      s.precipitacion[i] = 1; s.fase[i] = 'nieve'; s.viento[i] = 45; s.direccion[i] = 180;
    }
  });
  const r = calculaRuta(GRAFO, prev, IDA);
  assert.ok(r.pegas.some(p => p.motivo === 'indicio de placas'));
  // el mismo viento del norte deja a sotavento la cara sur: aquí no hay indicio
  const norte = prevision((s, i) => {
    if (HORAS[i].startsWith(DIAS[0]) && Number(HORAS[i].slice(11, 13)) <= 6) {
      s.precipitacion[i] = 1; s.fase[i] = 'nieve'; s.viento[i] = 45; s.direccion[i] = 0;
    }
  });
  assert.ok(!calculaRuta(GRAFO, norte, IDA).pegas.some(p => p.motivo === 'indicio de placas'));
});

test('fuera de la previsión hora a hora es «sin datos», nunca «sin pegas»', () => {
  const r = calculaRuta(GRAFO, prevision(), { ...IDA, dia: '2026-12-20' });
  assert.equal(r.peor.motivo, 'sin datos');
  assert.equal(r.paradas[0].tiempo.c, null);
});

test('de noche cuenta como pega', () => {
  const r = calculaRuta(GRAFO, prevision(), { ...IDA, hora: '17:30' });
  assert.ok(r.pegas.some(p => p.motivo === 'de noche'));
});

test('dos pegas a la vez salen una vez cada una, con su primera y su última hora', () => {
  // Nieva todo el día y se sale a las 17:30: en cada punto del tramo
  // coinciden «nevando» y «de noche». Antes se alternaban y salían repetidas
  // («Nevando, 17:30», «De noche, 17:30», «Nevando, 17:36»…).
  const prev = prevision((s, i) => {
    if (HORAS[i].startsWith(DIAS[0])) { s.temperatura[i] = -5; s.congelacion[i] = 800; s.precipitacion[i] = 2; s.fase[i] = 'nieve'; s.nieve[i] = 2; s.nubosidad[i] = 100; }
  });
  const r = calculaRuta(GRAFO, prev, { ...IDA, hora: '17:30' });
  const t = r.tramos[0], motivos = t.pegas.map(p => p.motivo);
  assert.ok(motivos.includes('de noche'), motivos.join(', '));
  assert.ok(motivos.length >= 2, `sólo una pega: ${motivos.join(', ')}`);
  assert.equal(new Set(motivos).size, motivos.length, `pegas repetidas: ${motivos.join(', ')}`);
  for (const p of t.pegas) {
    assert.equal(p.desde, t.muestras[0].minuto, p.motivo);
    assert.equal(p.hasta, t.muestras.at(-1).minuto, p.motivo);
  }
});

test('qué día: la peor pega de la misma ruta en cada día', () => {
  const prev = prevision((s, i, nivel) => {
    if (nivel === 'alta' && HORAS[i].startsWith(DIAS[1])) { s.visibilidad[i] = 100; }
  });
  const dias = queDia(GRAFO, prev, IDA);
  assert.deepEqual(dias.map(d => d.dia), DIAS);
  assert.equal(dias[0].peor, null);
  assert.equal(dias[1].peor.motivo, 'niebla densa');
  assert.equal(dias[2].peor, null);
});

test('recorrido: la ruta entera de principio a fin, con sus cifras', () => {
  const rec = recorrido(calculaRuta(GRAFO, prevision(), IDA_Y_VUELTA));
  assert.equal(rec.km, 4);
  assert.equal(rec.sube, 600);
  assert.equal(rec.baja, 600);
  assert.equal(rec.zMax, 2100);
  assert.equal(rec.alto.m, 2000);
  assert.deepEqual(rec.paradas.map(p => [p.m, p.nudo.id]), [[0, 'a'], [2000, 'b'], [4000, 'a']]);
  assert.equal(rec.puntos.at(-1).m, 4000);
  assert.equal(rec.empinado.pend, 17);
  assert.equal(rec.pct35, 0);
  assert.ok(rec.duracion > 118 + PAUSA_REFUGIO_MIN);       // subida, pausa y bajada
  // la geometría de vuelta acaba donde empezó
  assert.ok(Math.abs(rec.linea.at(-1).lat - rec.linea[0].lat) < 1e-9);
});

test('puntoEn: posición, altitud y hora a mitad de subida', () => {
  const rec = recorrido(calculaRuta(GRAFO, prevision(), IDA));
  const p = puntoEn(rec, 1000);
  assert.ok(Math.abs(p.z - 1800) < 1);
  assert.ok(p.lat < 42.70 && p.lat > 42.70 - 2000 / 111320);
  assert.ok(p.minuto > 9 * 60 && p.minuto < 9 * 60 + 118);
});

test('lo más empinado y las bandas de pendiente', () => {
  const empinado = { ...GRAFO, tramos: [{ ...GRAFO.tramos[0],
    perfil: perfil.map(([m, z], k) => [m, z, k >= 10 && k <= 13 ? 42 : 20]) }] };
  const rec = recorrido(calculaRuta(empinado, prevision(), IDA));
  assert.ok(rec.empinado.desde >= 900 && rec.empinado.hasta <= 1400, JSON.stringify(rec.empinado));
  assert.ok(rec.empinado.pend >= 36);
  assert.deepEqual([29, 30, 35, 39, 40].map(banda), [0, 1, 2, 2, 3]);
});

// Dos aparcamientos (a y c) y un refugio (b) entre ellos: de b a c se baja
// más (900 m) que de b a a (600 m), pero por un tramo más corto.
const DOS = {
  nudos: [...GRAFO.nudos, { id: 'c', tipo: 'salida', nombre: 'Otro aparcamiento', z: 1200, lat: 42.70 - 3000 / 111320, lon: 0.90 }],
  tramos: [...GRAFO.tramos, { id: 't2', ruta: 2, desde: 'c', hasta: 'b', perfil: Array.from({ length: 11 }, (_, k) => [k * 100, 1200 + k * 90, 25]),
    sol, largo_m: 1000, sube_m: 900, baja_m: 0, orientacion: 0, linea: [[42.70 - 3000 / 111320, 0.90], [42.70 - 2000 / 111320, 0.90]] }],
};

test('volver: los caminos más rápidos por tramos reseñados, al coche y a otras salidas', () => {
  const vueltas = caminosDeVuelta(DOS, 'b', ['a', 'c']);
  assert.deepEqual(vueltas.map(v => v.hasta).sort(), ['a', 'c']);
  const alCoche = vueltas.find(v => v.hasta === 'a');
  assert.deepEqual(alCoche.pasos, [{ tramo: 't1', sentido: -1 }]);
  assert.equal(alCoche.baja, 600);
  assert.equal(alCoche.sube, 0);
  assert.ok(vueltas[0].minutos <= vueltas[1].minutos);
  // desde el propio destino no hay vuelta, y un nudo inalcanzable no sale
  assert.deepEqual(caminosDeVuelta(DOS, 'a', ['a', 'zz']), []);
  // la vuelta se encadena a la ruta: termina en el coche
  const r = calculaRuta(DOS, prevision(), { ...IDA, pasos: [...IDA.pasos, ...alCoche.pasos] });
  assert.equal(r.paradas.at(-1).nudo.id, 'a');
});

test('GPX: track con altitudes, paradas y la atribución de camptocamp', () => {
  const r = calculaRuta(GRAFO, prevision(), IDA_Y_VUELTA);
  const rec = recorrido(r);
  const g = gpx(rec, r, { nombre: 'Prueba & <vuelta>', fecha: '10-dic' });
  assert.match(g, /^<\?xml version="1.0"/);
  assert.equal((g.match(/<trkpt /g) || []).length, rec.linea.length);
  assert.equal((g.match(/<wpt /g) || []).length, 3);
  assert.match(g, /<name>Prueba &amp; &lt;vuelta&gt;<\/name>/);
  assert.match(g, /<link href="https:\/\/www.camptocamp.org\/routes\/1">/);
  assert.match(g, /<ele>2100<\/ele>/);
  assert.doesNotMatch(g, /<time>/);
});

test('volver: a igual camino, la reseña más fácil; y sin caminos que suban demasiado', () => {
  // Dos reseñas del mismo trozo a → b: una S1 y otra S5 un poco más corta.
  const facil = { ...GRAFO.tramos[0], id: 'f', labande: 'S1' };
  const dificil = { ...GRAFO.tramos[0], id: 'd', labande: 'S5', largo_m: 1950 };
  const g = { nudos: GRAFO.nudos, tramos: [dificil, facil] };
  assert.deepEqual(caminosDeVuelta(g, 'b', ['a'])[0].pasos, [{ tramo: 'f', sentido: -1 }]);
  // de a a b se sube 600 m: con subeMax 200 no se ofrece
  assert.deepEqual(caminosDeVuelta(g, 'a', ['b'], { subeMax: 200 }), []);
});
