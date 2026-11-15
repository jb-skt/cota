/* Dónde y cuándo se esquía mejor: la puntuación de cada sector, cota y hora,
 * su fiabilidad y el ranking del día.
 *
 * Módulo nuevo porque esto no es ni valorar una cota (prevision.js →
 * valoraCota, de donde sale la nota del tiempo) ni buscar un recorrido
 * (ruta.js → condicionesPistas, de donde sale la nieve de cada pista): es
 * juntar las dos cosas y ordenarlas. No calcula meteorología ni nieve por su
 * cuenta; cada cálculo sigue teniendo una sola fuente.
 *
 *   puntos = tiempo · (NIEVE_SUELO + (1 − NIEVE_SUELO) · nieve / 100)     (prevision.js → puntosEsqui)
 *
 * `tiempo` (0–100) es la nota de valoraCota en esa cota y hora. `nieve`
 * (0–100) es el estado de la nieve de las pistas del sector más cercanas a
 * esa cota, a esa hora, ponderado por su longitud (polvo 100 … pesada 27,
 * las notas de ruta.js → ESTADOS). El sol entra por ahí: es lo que transforma
 * o rehiela la nieve en el balance de energía. La nieve multiplica y no suma:
 * con mal tiempo no se esquía bien por buena que esté.
 *
 * Todo es convención de COTA, versión inicial SIN CALIBRAR (ver PUNTUACION en
 * prevision.js). La fiabilidad NO es una probabilidad de acierto: es un
 * índice de cuántos datos hay detrás y de si los modelos coinciden.
 */
import { partes, valoraCota, puntosEsqui, DIA_ESQUI } from './prevision.js';
import { condicionesPistas, ESTADOS_NIEVE } from './ruta.js';

/** Pesos y umbrales del ranking, todos aquí. */
export const CONDICIONES = {
  NOTA_NIEVE_MAX: 3,         // la nota del polvo en ruta.js → ESTADOS
  EMPATE: 5,                 // menos de esto no es diferencia: «parecido»
  VENTANA_MIN_H: 2,          // una hora suelta no es una ventana
  VENTANA_IDEAL_H: 3,        // por debajo, la ventana pierde CORTA por hora
  CORTA: 4,
  BACHE: 12,                 // una hora tan por debajo de la media parte la ventana
  EVITAR: 40,                // por debajo, dos horas seguidas: zona a evitar
  CAMBIO: 15,                // salto de una hora a otra que cuenta como cambio
  BUENO: 80, FLOJO: 60,      // componente que se cita a favor o en contra
  // Fiabilidad: cada factor multiplica (1 = sin merma).
  FIAB: {
    MIEMBROS: [0, 0.55, 0.8, 1],                       // 0, 1, 2 o 3 modelos
    ACUERDO: { coinciden: 1, algo: 0.8, discrepan: 0.5, un_modelo: 0.6, sin_datos: 0.4 },
    SIN_ACUERDO: 0.6,                                  // la previsión no lo trae
    ANTIGUEDAD_H: [[0, 1], [8, 1], [13, 0.85], [24, 0.65], [48, 0.4]],
    HORIZONTE_H: [[0, 1], [24, 1], [48, 0.9], [72, 0.8]],
    POR_DATO_AUSENTE: 0.85,                            // por cada componente sin dato
    ALTA: 75, MEDIA: 50,
  },
};

const NIVELES_COTA = ['alta', 'media', 'baja'];
const NOMBRE_COTA = { alta: 'cota alta', media: 'cota media', baja: 'base' };

function lineal(tabla, x) {
  if (x <= tabla[0][0]) return tabla[0][1];
  for (let k = 1; k < tabla.length; k++) {
    const [x0, y0] = tabla[k - 1], [x1, y1] = tabla[k];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return tabla.at(-1)[1];
}

/** Índice de fiabilidad de datos y consenso (0–100) de una cota a una hora.
 *  No depende de si las condiciones son buenas o malas. */
export function fiabilidad(c, { generadoEn = null, ahora = null, instante = null, ausentes = 0 } = {}) {
  const F = CONDICIONES.FIAB;
  const factores = [];
  const pon = (id, valor, texto) => factores.push({ id, valor, texto });
  const n = c.miembros;
  if (n == null) pon('modelos', F.MIEMBROS[1], 'No se sabe cuántos modelos hay detrás');
  else pon('modelos', F.MIEMBROS[Math.max(0, Math.min(3, n))],
    n >= 3 ? 'Tres modelos' : n === 2 ? 'Dos modelos de tres' : n === 1 ? 'Un solo modelo' : 'Ningún modelo con dato');
  const ac = c.acuerdo;
  pon('acuerdo', ac ? (F.ACUERDO[ac] ?? F.SIN_ACUERDO) : F.SIN_ACUERDO,
    ac === 'coinciden' ? 'Los modelos coinciden' : ac === 'algo' ? 'Los modelos difieren algo'
      : ac === 'discrepan' ? 'Los modelos discrepan' : ac === 'un_modelo' ? 'Sin otro modelo con el que comparar'
      : 'Sin dato de acuerdo entre modelos');
  if (generadoEn && ahora) {
    const h = Math.max(0, (ahora - new Date(generadoEn).getTime()) / 3600000);
    pon('antiguedad', lineal(F.ANTIGUEDAD_H, h),
      h <= 8 ? 'Previsión reciente' : `Previsión de hace ${Math.round(h)} h`);
    if (instante != null) {
      const lejos = Math.max(0, (instante - ahora) / 3600000);
      pon('horizonte', lineal(F.HORIZONTE_H, lejos),
        lejos <= 24 ? 'Para las próximas 24 h' : `A ${Math.round(lejos / 24)} días vista`);
    }
  }
  if (ausentes > 0) pon('datos', F.POR_DATO_AUSENTE ** ausentes,
    ausentes === 1 ? 'Falta un dato' : `Faltan ${ausentes} datos`);
  const valor = Math.round(100 * factores.reduce((a, f) => a * f.valor, 1));
  return { valor, nivel: valor >= F.ALTA ? 'alta' : valor >= F.MEDIA ? 'media' : 'baja', factores };
}

/* ---------------------------------------------------------------- nieve */

/** Estado de la nieve de cada sector y cota a cada hora: las pistas del
 *  sector se reparten por la cota de previsión más cercana a su altitud media
 *  y se promedian por longitud. Los itinerarios no cuentan (no se pisan). */
function nievePorCota(doc, normaliza, sol, fecha) {
  const pistas = sol.pistas.filter(p => p.dificultad !== 'freeride');
  const c = condicionesPistas(doc, normaliza, fecha, pistas);
  const sectores = doc.sectores;
  const banda = new Map();
  for (const p of pistas) {
    const sec = sectores[p.sector];
    if (!sec) continue;
    const z = (p.z_alta + p.z_baja) / 2;
    const nivel = NIVELES_COTA.reduce((m, n) => (Math.abs(sec.cotas[n].m - z) < Math.abs(sec.cotas[m].m - z) ? n : m));
    banda.set(p, `${p.sector}|${nivel}`);
  }
  const porHora = new Map();
  for (const [hora, h] of c.porHora) {
    const acum = new Map();
    for (const [p, x] of h.pista) {
      const k = banda.get(p);
      if (!k) continue;
      const a = acum.get(k) || { peso: 0, nota: 0, sol: 0, estados: new Map(), pistas: 0 };
      const w = p.largo_m || 1;
      a.peso += w; a.pistas++;
      a.nota += w * ESTADOS_NIEVE[x.estado].nota;
      a.sol += w * (x.sol || 0);
      a.estados.set(x.estado, (a.estados.get(x.estado) || 0) + w);
      acum.set(k, a);
    }
    const res = new Map();
    for (const [k, a] of acum) {
      const estado = [...a.estados].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0];
      res.set(k, { puntos: 100 * a.nota / a.peso / CONDICIONES.NOTA_NIEVE_MAX, estado,
                   etq: ESTADOS_NIEVE[estado].etq, sol: a.sol / a.peso, pistas: a.pistas });
    }
    porHora.set(hora, res);
  }
  return { reg: c.reg, porHora };
}

/* ------------------------------------------------------------- factores */

const km = v => `${Math.round(v)} km/h`;
function textos(c, comp, nieve) {
  const C = CONDICIONES, pos = [], neg = [];
  const pon = (id, nota, bueno, malo) => {
    if (nota == null) return;
    if (nota >= C.BUENO && bueno) pos.push({ id, nota, texto: bueno });
    else if (nota < C.FLOJO && malo) neg.push({ id, nota, texto: malo });
  };
  const racha = c.rachas != null ? ` con rachas de ${Math.round(c.rachas)}` : '';
  pon('viento', comp.viento, `${c.viento_cat.texto}, ${km(c.viento ?? 0)}${racha}`,
    `${c.viento_cat.texto}, ${km(c.viento ?? 0)}${racha}`);
  pon('visibilidad', comp.visibilidad, `Visibilidad ${c.visibilidadCat.texto.toLowerCase()}`,
    c.enNube ? 'Dentro de la nube' : `Visibilidad ${c.visibilidadCat.texto.toLowerCase()}`);
  const mm = c.precipitacion != null ? `${String(Math.round(c.precipitacion * 10) / 10).replace('.', ',')} mm/h` : '';
  pon('precipitacion', comp.precipitacion, 'Sin precipitación',
    c.tipoPrecip === 'nieve' ? `Nevando, ${mm}` : c.tipoPrecip === 'aguanieve' ? `Aguanieve, ${mm}` : `Lluvia, ${mm}`);
  pon('temperatura', comp.temperatura, null, `Frío intenso, ${Math.round(c.temperatura)} °C`);
  if (nieve) pon('nieve', nieve.puntos, `Nieve: ${nieve.etq.toLowerCase()}`, `Nieve: ${nieve.etq.toLowerCase()}`);
  pos.sort((a, b) => b.nota - a.nota);
  neg.sort((a, b) => a.nota - b.nota);
  return { positivos: pos, negativos: neg };
}

/* --------------------------------------------------------------- celdas */

/** La celda de un sector, cota y hora: puntos, componentes, fiabilidad,
 *  variables usadas y factores a favor y en contra. */
export function celda(sec, nivel, nieve, ctx = {}) {
  const C = CONDICIONES;
  const c = sec.cotas[nivel];
  const v = valoraCota(c);
  const n = nieve ?? null;
  const puntos = puntosEsqui(v.puntos, n ? n.puntos : null);
  const ausentes = v.faltan + (n ? 0 : 1);
  const componentes = { ...v.componentes, nieve: n ? n.puntos : null };
  return {
    sector: sec.id, nombre: sec.nombre, cota: nivel, m: c.m,
    hora: ctx.hora ?? null, i: ctx.i ?? null, instante: ctx.iso ?? null,
    puntos: Math.round(puntos),
    tiempo: Math.round(v.puntos), componentes,
    nieve: n ? { estado: n.estado, etq: n.etq, sol: Math.round(n.sol), pistas: n.pistas } : null,
    nivel: v.nivel, motivo: v.motivo,
    variables: { temperatura: c.temperatura, viento: c.viento, rachas: c.rachas, visibilidad: c.visibilidad,
                 precipitacion: c.precipitacion, tipoPrecip: c.tipoPrecip, nubosidad: c.nubosidad,
                 enNube: c.enNube, miembros: c.miembros, acuerdo: c.acuerdo ?? null },
    ...textos(c, v.componentes, n),
    fiabilidad: fiabilidad(c, { ...ctx.fiab, ausentes }),
    datos: ausentes === 0 ? 'completos' : ausentes >= 5 ? 'sin_datos' : 'parciales',
  };
}

/* -------------------------------------------------------------- ventanas */

/** La mejor ventana de una serie de celdas seguidas (misma zona, una por
 *  hora). Vale la media, menos CORTA por cada hora que le falte para la
 *  ideal; una hora BACHE puntos por debajo de la media la parte. Entre
 *  ventanas a menos de EMPATE, la más larga: una hora suelta no gana a tres
 *  parecidas. */
export function mejorVentana(serie) {
  const C = CONDICIONES;
  const min = Math.min(C.VENTANA_MIN_H, serie.length);
  let mejor = null;
  const cand = [];
  for (let a = 0; a < serie.length; a++) {
    for (let b = a + min - 1; b < serie.length; b++) {
      const tr = serie.slice(a, b + 1);
      if (tr.some((x, k) => k > 0 && x.hora !== tr[k - 1].hora + 1)) break;
      const media = tr.reduce((s, x) => s + x.puntos, 0) / tr.length;
      if (tr.some(x => x.puntos < media - C.BACHE)) continue;
      const n = tr.length;
      const valor = media - C.CORTA * Math.max(0, C.VENTANA_IDEAL_H - n);
      cand.push({ desde: tr[0].hora, hasta: tr.at(-1).hora + 1, n, media, valor, celdas: tr,
                  fiabilidad: Math.min(...tr.map(x => x.fiabilidad.valor)) });
    }
  }
  for (const v of cand) if (!mejor || v.valor > mejor.valor) mejor = v;
  if (!mejor) return null;
  const top = cand.filter(v => v.valor >= mejor.valor - C.EMPATE).sort((x, y) => y.n - x.n || y.valor - x.valor)[0];
  return { ...top, media: Math.round(top.media), valor: Math.round(top.valor) };
}

const zona = c => `${c.sector}|${c.cota}`;
const fiabNivel = v => (v >= CONDICIONES.FIAB.ALTA ? 'alta' : v >= CONDICIONES.FIAB.MEDIA ? 'media' : 'baja');

/** El motivo principal de una celda o de una ventana, en una frase corta. */
export function motivoDe(celdas, mejorQue = null) {
  const lista = Array.isArray(celdas) ? celdas : [celdas];
  const cuenta = (campo) => {
    const n = new Map();
    for (const c of lista) for (const f of c[campo]) n.set(f.id, { n: (n.get(f.id)?.n || 0) + 1, f });
    return [...n.values()].sort((a, b) => b.n - a.n).map(x => x.f);
  };
  const pos = cuenta('positivos'), neg = cuenta('negativos');
  // Lo que la distingue de la alternativa, si se da: el componente que más gana.
  if (mejorQue) {
    const dif = Object.keys(lista[0].componentes).map(k => [k, (lista[0].componentes[k] ?? 50) - (mejorQue.componentes[k] ?? 50)])
      .sort((a, b) => b[1] - a[1])[0];
    const f = pos.find(p => p.id === dif[0]);
    if (f && dif[1] >= CONDICIONES.EMPATE) return f.texto;
  }
  return { positivos: pos.slice(0, 3), negativos: neg.slice(0, 2) };
}

/* ---------------------------------------------------------------- el día */

const CACHE = new WeakMap();

/**
 * Las condiciones de un día: todas las celdas sector × cota × hora y su
 * ranking. `suelo` (prevision.js → sueloDelDia) decide si el día es real o
 * «simulado»: sin nieve acumulada no hay día de esquí, y lo que se ordena es
 * cómo estaría con nieve, igual que hace el plan.
 *
 * @returns null si ese día no tiene horas de esquí por delante.
 */
export function condicionesDia(doc, sol, normaliza, { fecha, iAhora = 0, suelo = null, ahora = Date.now(), instanteDe = null } = {}) {
  let porDoc = CACHE.get(doc);
  if (!porDoc) CACHE.set(doc, porDoc = new Map());
  const clave = `${fecha}|${iAhora}|${suelo?.estado ?? ''}`;
  if (porDoc.has(clave)) return porDoc.get(clave);
  const res = calcula(doc, sol, normaliza, { fecha, iAhora, suelo, ahora, instanteDe });
  porDoc.set(clave, res);
  return res;
}

function calcula(doc, sol, normaliza, { fecha, iAhora, suelo, ahora, instanteDe }) {
  const C = CONDICIONES;
  const nieve = sol ? nievePorCota(doc, normaliza, sol, fecha) : { reg: null, porHora: new Map() };
  const celdas = [], horas = [];
  for (let i = Math.max(0, iAhora); i < doc.horas.length; i++) {
    const p = partes(doc.horas[i]);
    if (p.fecha !== fecha || p.hora < DIA_ESQUI.desde || p.hora >= DIA_ESQUI.hasta) continue;
    const est = normaliza(doc, i);
    const nh = nieve.porHora.get(p.hora);
    const instante = instanteDe ? instanteDe(doc.horas[i], doc.zona_horaria).getTime() : null;
    horas.push({ hora: p.hora, i });
    for (const sec of Object.values(est.sectores)) {
      for (const nivel of NIVELES_COTA) {
        celdas.push(celda(sec, nivel, nh?.get(`${sec.id}|${nivel}`),
          { hora: p.hora, i, iso: doc.horas[i], fiab: { generadoEn: doc.generado_en, ahora, instante } }));
      }
    }
  }
  if (!celdas.length) return null;

  const orden = (a, b) => b.puntos - a.puntos || b.fiabilidad.valor - a.fiabilidad.valor
    || a.hora - b.hora || (zona(a) < zona(b) ? -1 : 1);
  const porHora = new Map(horas.map(h => [h.hora, celdas.filter(c => c.hora === h.hora).sort(orden)]));
  const series = new Map();
  for (const c of celdas) { if (!series.has(zona(c))) series.set(zona(c), []); series.get(zona(c)).push(c); }

  // Mejor ventana de cada zona, y la mejor de todas con sus parecidas.
  const ventanas = [...series.values()].map(s => {
    const v = mejorVentana(s);
    return v && { sector: s[0].sector, nombre: s[0].nombre, cota: s[0].cota, m: s[0].m, ...v };
  }).filter(Boolean).sort((a, b) => b.valor - a.valor || b.n - a.n || (zona(a) < zona(b) ? -1 : 1));
  const ventana = ventanas[0] || null;
  const similares = ventana ? ventanas.slice(1).filter(v => v.valor >= ventana.valor - C.EMPATE).slice(0, 3) : [];

  // Mejor sector para quedarse varias horas: media de sus cotas alta y media
  // (donde se esquía; la base es llegada), de aquí al final del día.
  const sectores = [...new Set(celdas.map(c => c.sector))].map(id => {
    const cs = celdas.filter(c => c.sector === id && c.cota !== 'baja');
    const media = cs.reduce((a, c) => a + c.puntos, 0) / cs.length;
    return { sector: id, nombre: cs[0].nombre, media: Math.round(media), horas: horas.length,
             fiabilidad: Math.min(...cs.map(c => c.fiabilidad.valor)), celdas: cs };
  }).sort((a, b) => b.media - a.media || (a.sector < b.sector ? -1 : 1));

  // Mejor cota de la estación en el día.
  const cotas = NIVELES_COTA.map(n => {
    const cs = celdas.filter(c => c.cota === n);
    return { cota: n, media: Math.round(cs.reduce((a, c) => a + c.puntos, 0) / cs.length) };
  }).sort((a, b) => b.media - a.media);

  // Zonas a evitar: dos horas seguidas o más por debajo de EVITAR.
  const evitar = [];
  for (const s of series.values()) {
    let tr = [];
    const cierra = () => {
      if (tr.length >= Math.min(2, s.length)) {
        const neg = motivoDe(tr).negativos[0];
        evitar.push({ sector: tr[0].sector, nombre: tr[0].nombre, cota: tr[0].cota, m: tr[0].m,
                      desde: tr[0].hora, hasta: tr.at(-1).hora + 1,
                      media: Math.round(tr.reduce((a, c) => a + c.puntos, 0) / tr.length),
                      motivo: neg ? neg.texto : null });
      }
      tr = [];
    };
    for (const c of s) { if (c.puntos < C.EVITAR) tr.push(c); else cierra(); }
    cierra();
  }
  evitar.sort((a, b) => a.media - b.media);

  // Cambios del día por sector: un salto de CAMBIO puntos que se mantiene la
  // hora siguiente (un pico de una hora no es un cambio).
  const cambios = [];
  for (const sec of sectores) {
    const m = horas.map(h => {
      const cs = sec.celdas.filter(c => c.hora === h.hora);
      return { hora: h.hora, v: cs.reduce((a, c) => a + c.puntos, 0) / cs.length, cs };
    });
    for (let k = 1; k < m.length; k++) {
      const d = m[k].v - m[k - 1].v;
      if (Math.abs(d) < C.CAMBIO) continue;
      const sigue = k + 1 >= m.length || Math.sign(m[k + 1].v - m[k - 1].v) === Math.sign(d) && Math.abs(m[k + 1].v - m[k - 1].v) >= C.CAMBIO * 0.6;
      if (!sigue) continue;
      const comp = Object.keys(m[k].cs[0].componentes).map(id => [id,
        (m[k].cs[0].componentes[id] ?? 50) - (m[k - 1].cs[0].componentes[id] ?? 50)])
        .sort((a, b) => (d < 0 ? a[1] - b[1] : b[1] - a[1]))[0];
      cambios.push({ sector: sec.sector, nombre: sec.nombre, hora: m[k].hora, de: Math.round(m[k - 1].v),
                     a: Math.round(m[k].v), mejora: d > 0, por: comp[0] });
      k++;
    }
  }
  cambios.sort((a, b) => a.hora - b.hora);

  const puntual = [...celdas].sort(orden)[0];
  return {
    fecha, generado_en: doc.generado_en, version: 1, calibrado: false,
    simulado: suelo?.estado === 'sin_nieve', suelo: suelo?.estado ?? null,
    regimen: nieve.reg ? { id: nieve.reg.id, cm: nieve.reg.cm } : null,
    horas, celdas, porHora,
    ranking: { puntual, ventana, similares, sectores, cotas, evitar, cambios },
  };
}

/** Las celdas de una hora, la mejor primero; y la mejor de cada sector. */
export function rankingHora(cond, hora) {
  const lista = cond.porHora.get(hora) || [];
  const porSector = new Map();
  for (const c of lista) if (!porSector.has(c.sector)) porSector.set(c.sector, c);
  const mejor = lista[0] || null;
  const parecidas = mejor ? lista.slice(1).filter(c => c.puntos >= mejor.puntos - CONDICIONES.EMPATE && c.sector !== mejor.sector) : [];
  return { lista, mejor, parecidas, porSector };
}

export { NOMBRE_COTA, fiabNivel };

/* ---------------------------------------------------------------- pintado */

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const FIAB_TXT = { alta: 'Fiabilidad alta', media: 'Fiabilidad media', baja: 'Fiabilidad baja' };
const COMP_TXT = { viento: 'el viento', visibilidad: 'la visibilidad', precipitacion: 'la precipitación', temperatura: 'el frío', nieve: 'la nieve' };
const COMP_ETQ = { viento: 'Viento', visibilidad: 'Visibilidad', precipitacion: 'Precipitación', temperatura: 'Temperatura', nieve: 'Nieve' };
const lugar = x => `${x.nombre}, ${NOMBRE_COTA[x.cota]}`;
const franja = v => `de ${v.desde} a ${v.hasta} h`;

/** Las tres notas de un sector a una hora (alta, media y base), para las
 *  tarjetas de la montaña. null fuera del día de esquí. */
export function notasSector(cond, hora, sector) {
  const l = cond?.porHora.get(hora);
  if (!l) return null;
  const de = n => l.find(c => c.sector === sector && c.cota === n)?.puntos ?? null;
  return { alta: de('alta'), media: de('media'), baja: de('baja') };
}

/** Por qué: lo que suma y lo que resta, con la cifra de cada componente. */
function porQueHtml(c) {
  const fila = (k) => {
    const v = c.componentes[k];
    return `<li><span>${COMP_ETQ[k]}</span><b>${v == null ? 'Sin dato' : Math.round(v)}</b></li>`;
  };
  const frases = [...c.positivos.map(f => f.texto), ...c.negativos.map(f => f.texto)];
  return `<div class="mu-mejor__porque">
      <p>${esc(frases.join('. '))}${frases.length ? '.' : ''}${c.nieve ? '' : ' Sin estado de la nieve para esta cota.'}</p>
      <ul class="mu-mejor__comp" aria-label="Nota de cada componente, de 0 a 100">${Object.keys(c.componentes).map(fila).join('')}</ul>
      <p class="mu-mejor__fiab">${FIAB_TXT[c.fiabilidad.nivel]} (${c.fiabilidad.valor} de 100): ${esc(c.fiabilidad.factores.map(f => f.texto.toLowerCase()).join(', '))}. Mide los datos que hay detrás, no si se acertará.</p>
    </div>`;
}

/**
 * «Dónde se esquía mejor», bajo la montaña: la mejor ventana del día, el
 * orden de los sectores a la hora elegida (cada uno se abre para ver por
 * qué), lo que cambia durante el día y el paso al plan con ese contexto.
 *
 * op: { hora (la mirada, o null), dia: {corto, largo}, alElegirHora(i),
 *       alElegirSector(id), abiertos: Set de sectores desplegados }
 */
export function pintaMejor(cont, cond, op) {
  if (!cond) { cont.hidden = true; cont.innerHTML = ''; return; }
  const r = cond.ranking, v = r.ventana;
  const enDia = cond.horas.some(h => h.hora === op.hora);
  const hora = enDia ? op.hora : (v ? v.desde : cond.horas[0].hora);
  const rk = rankingHora(cond, hora);
  const filas = [...rk.porSector.values()];
  const cuando = op.dia.largo === 'hoy' ? '' : ` ${op.dia.largo}`;
  const simulado = cond.simulado
    ? `<p class="mu-mejor__aviso"><span class="mu-natur mu-natur--sim">Simulado</span> No hay nieve acumulada para esquiar: así estaría con la estación innivada.</p>` : '';
  const tit = !v ? `Sin una ventana clara${cuando}`
    : `${lugar(v)}, ${franja(v)}${cuando}`;
  const mot = v ? motivoDe(v.celdas) : null;
  const motTxt = mot ? [...mot.positivos, ...mot.negativos].slice(0, 3).map(f => f.texto).join('. ') : '';
  const parecidas = r.similares.length
    ? ` Parecido: ${r.similares.map(s => `${s.nombre}, ${NOMBRE_COTA[s.cota]} (${s.media})`).join('; ')}.` : '';
  const sec = r.sectores[0], sec2 = r.sectores[1];
  const paraHoras = sec2 && sec.media - sec2.media < CONDICIONES.EMPATE
    ? `Para quedarse varias horas, ${sec.nombre} y ${sec2.nombre} están parecidos (${sec.media} y ${sec2.media} de media).`
    : `Para quedarse varias horas, ${sec.nombre} (${sec.media} de media).`;
  const cambios = r.cambios.slice(0, 3).map(c =>
    `${c.nombre} ${c.mejora ? 'mejora' : 'empeora'} a las ${c.hora} h por ${COMP_TXT[c.por]} (de ${c.de} a ${c.a})`);
  const evitar = r.evitar.slice(0, 2).map(e =>
    `${e.nombre}, ${NOMBRE_COTA[e.cota]}, ${franja(e)}${e.motivo ? `: ${e.motivo.toLowerCase()}` : ''}`);
  const q = new URLSearchParams({ dia: cond.fecha });
  if (v) { q.set('plan_desde', `${String(v.desde).padStart(2, '0')}:00`); q.set('plan_zonas', v.sector); }

  cont.hidden = false;
  cont.innerHTML = `
    <header class="mu-mejor__cab">
      <p class="mu-cap__kick" id="mejorKick">Dónde se esquía mejor</p>
      <h2 class="mu-mejor__tit" id="mejorTit">${esc(tit)}</h2>
      ${v ? `<p class="mu-mejor__nota"><b class="mu-mejor__pts">${v.media}<small> de 100</small></b>
        <span>${FIAB_TXT[fiabNivel(v.fiabilidad)]}. ${esc(motTxt)}${motTxt ? '.' : ''}${esc(parecidas)}</span></p>` : ''}
      ${simulado}
    </header>
    <div class="mu-mejor__hora">
      <span class="pv-pegas__etq" id="mejorHora">Orden a las</span>
      <div class="pv-horas" role="group" aria-labelledby="mejorHora" style="--n:${cond.horas.length}">${cond.horas.map(h =>
        `<button type="button" data-i="${h.i}" aria-pressed="${h.hora === hora}" aria-label="${h.hora} h">${h.hora}</button>`).join('')}</div>
    </div>
    <ol class="mu-mejor__lista">${filas.map((c, k) => {
      const n = notasSector(cond, hora, c.sector);
      const abierto = op.abiertos?.has(c.sector);
      return `<li class="mu-mejor__fila">
        <details data-sector="${c.sector}"${abierto ? ' open' : ''}>
          <summary>
            <span class="mu-mejor__n" aria-hidden="true">${k + 1}</span>
            <span class="mu-mejor__lugar"><b translate="no">${esc(c.nombre)}</b> <small>${NOMBRE_COTA[c.cota]}, ${miles(c.m)} m</small></span>
            <span class="mu-mejor__cotas" aria-label="Alta ${n.alta}, media ${n.media}, base ${n.baja}">
              <i${c.cota === 'alta' ? ' data-mejor' : ''}>Alta <b>${n.alta ?? '–'}</b></i><i${c.cota === 'media' ? ' data-mejor' : ''}>Media <b>${n.media ?? '–'}</b></i><i${c.cota === 'baja' ? ' data-mejor' : ''}>Base <b>${n.baja ?? '–'}</b></i></span>
            <span class="mu-mejor__barra" aria-hidden="true"><i style="width:${c.puntos}%"></i></span>
            <b class="mu-mejor__val">${c.puntos}</b>
          </summary>
          ${porQueHtml(c)}
          <p class="mu-mejor__ver"><button type="button" class="mu-enlace" data-ver="${c.sector}">Ver ${esc(c.nombre)} en detalle</button></p>
        </details></li>`;
    }).join('')}</ol>
    <p class="mu-mejor__dia">${esc(paraHoras)}${cambios.length ? ` ${esc(cambios.join('. '))}.` : ''}${evitar.length ? ` Mejor evitar: ${esc(evitar.join('; '))}.` : ''}</p>
    <p class="mu-mejor__pie">
      <a class="mu-mejor__plan" href="plan.html?${q}">Planificar el recorrido${v ? ` desde las ${v.desde} h` : ''}</a>
      <span>Puntuación de COTA de 0 a 100 con el tiempo y el estado de la nieve previstos. Versión inicial, sin calibrar.</span>
    </p>`;

  cont.querySelector('.pv-horas').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (b) op.alElegirHora(Number(b.dataset.i));
  };
  for (const d of cont.querySelectorAll('details[data-sector]')) {
    d.addEventListener('toggle', () => { if (d.open) op.abiertos?.add(d.dataset.sector); else op.abiertos?.delete(d.dataset.sector); });
  }
  cont.querySelector('.mu-mejor__lista').onclick = e => {
    const b = e.target.closest('button[data-ver]');
    if (b) op.alElegirSector(b.dataset.ver);
  };
}
