/* COTA · motor meteorológico.
 *
 * Aquí no se dibuja nada. Este módulo toma los valores crudos de una fuente
 * (previsión real o escenario de demostración), los normaliza y deriva el
 * estado que luego consumen TANTO el panorama como las fichas. Esa es la
 * regla: una sola fuente de verdad, para que no pueda ocurrir que la ficha
 * diga "niebla en la base" y el valle salga despejado.
 */

const RAD = Math.PI / 180;

/* ------------------------------------------------------------ astronomía */

function diasJ2000(fecha) {
  return fecha.getTime() / 86400000 + 2440587.5 - 2451545.0;
}

function aHorizontales(ar, dec, lat, lon, d) {
  // ar y dec en grados; devuelve altitud y azimut (0 = norte, 90 = este)
  let gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  if (gmst < 0) gmst += 24;
  const lst = (gmst + lon / 15) * 15;
  const h = (lst - ar) * RAD;
  const la = lat * RAD, de = dec * RAD;
  const alt = Math.asin(Math.sin(la) * Math.sin(de) +
                        Math.cos(la) * Math.cos(de) * Math.cos(h));
  let az = Math.atan2(-Math.sin(h),
                      Math.tan(de) * Math.cos(la) - Math.sin(la) * Math.cos(h));
  az = (az / RAD + 360) % 360;
  return { altitud: alt / RAD, azimut: az };
}

/** Posición del sol. Algoritmo de baja precisión del NOAA: ±0,01° sobrado
 *  para decidir sombras y si es de día. */
export function posicionSolar(fecha, lat, lon) {
  const d = diasJ2000(fecha);
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ar = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  return aHorizontales(ar, dec, lat, lon, d);
}

/** Posición y fase de la luna (Meeus abreviado). Suficiente para saber si
 *  está sobre el horizonte y cuánta luz da; no para efemérides. */
export function posicionLunar(fecha, lat, lon) {
  const d = diasJ2000(fecha);
  const Lp = (218.316 + 13.176396 * d) * RAD;
  const M = (134.963 + 13.064993 * d) * RAD;
  const F = (93.272 + 13.229350 * d) * RAD;
  const lam = Lp + 6.289 * RAD * Math.sin(M);
  const bet = 5.128 * RAD * Math.sin(F);
  const e = 23.439 * RAD;
  const ar = Math.atan2(Math.sin(lam) * Math.cos(e) - Math.tan(bet) * Math.sin(e),
                        Math.cos(lam)) / RAD;
  const dec = Math.asin(Math.sin(bet) * Math.cos(e) +
                        Math.cos(bet) * Math.sin(e) * Math.sin(lam)) / RAD;
  const pos = aHorizontales(ar, dec, lat, lon, d);
  // fase por elongación respecto al sol
  const g = (357.529 + 0.98560028 * d) * RAD;
  const solLam = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g)) * RAD;
  const elong = ((lam - solLam) / RAD % 360 + 360) % 360;
  pos.fase = elong / 360;                       // 0 nueva, 0,5 llena
  pos.iluminacion = (1 - Math.cos(elong * RAD)) / 2;
  return pos;
}

/* --------------------------------------------------- derivaciones físicas */

/** Base de la nube por la aproximación de Espy: ~125 m por cada grado de
 *  diferencia entre temperatura y punto de rocío. Es una ESTIMACIÓN, y así se
 *  etiqueta: el modelo no publica altura de nube. */
export function baseNube(tempC, rocioC, altitudM) {
  if (tempC == null || rocioC == null) return null;
  return Math.round(altitudM + 125 * Math.max(0, tempC - rocioC));
}

/** Cota de nieve a partir del nivel de congelación. En el Pirineo la nieve
 *  llega unos 200 m por debajo del isocero. Estimación declarada.
 *
 *  SE INTENTÓ MEDIR y no se pudo (validacion_cota_nieve.py, temporada
 *  2024-25, 523 eventos de precipitación). La red XEMA no sirve para esto:
 *  su detector de nevada por espesor pierde entre el 30 % y el 70 % de las
 *  nevadas reales —a -9 °C, donde todo tiene que ser nieve, sólo marca un
 *  40 %— porque los pluviómetros captan mal la nieve, el manto se compacta
 *  y el viento barre las crestas. Haría falta un sensor de TIPO de
 *  precipitación, y la XEMA no mide ninguno de sus 68 parámetros.
 *
 *  Lo que sí quedó medido y sostiene estos -200 m: no se acumula nieve con
 *  la estación a +1,5 °C o más, ni por debajo del isocero observado. El
 *  cambio de fase ocurre a unos cientos de metros del isocero, no a mil.
 *  Así que la constante no está confirmada, pero tampoco desmentida, y su
 *  orden de magnitud es el correcto. Ver docs/COTA_MOUNTAIN_MODEL.md §5.6. */
export function cotaNieve(nivelCongelacionM) {
  if (nivelCongelacionM == null) return null;
  return Math.round(nivelCongelacionM - 200);
}

export function categoriaVisibilidad(m) {
  if (m == null) return { id: 'desconocida', texto: 'Sin dato', nivel: null };
  if (m < 200) return { id: 'nula', texto: 'Muy baja', nivel: 0 };
  if (m < 1000) return { id: 'baja', texto: 'Baja', nivel: 1 };
  if (m < 5000) return { id: 'media', texto: 'Media', nivel: 2 };
  if (m < 20000) return { id: 'buena', texto: 'Buena', nivel: 3 };
  return { id: 'excelente', texto: 'Excelente', nivel: 4 };
}

/** Viento en lenguaje de esquiador, no en km/h a secas. */
export function vientoEnCristiano(kmh, rachaKmh) {
  const v = Math.max(kmh ?? 0, (rachaKmh ?? 0) * 0.72);
  if (v < 10) return { id: 'calma', texto: 'Calma', esquiable: true };
  if (v < 25) return { id: 'flojo', texto: 'Viento flojo', esquiable: true };
  if (v < 40) return { id: 'moderado', texto: 'Viento notable', esquiable: true };
  if (v < 60) return { id: 'fuerte', texto: 'Viento fuerte', esquiable: true };
  if (v < 80) return { id: 'muyfuerte', texto: 'Ventisca', esquiable: false };
  return { id: 'temporal', texto: 'Temporal de viento', esquiable: false };
}

export function estadoCielo(nubTotal) {
  if (nubTotal == null) return { id: 'desconocido', texto: 'Sin dato' };
  if (nubTotal < 12) return { id: 'despejado', texto: 'Despejado' };
  if (nubTotal < 38) return { id: 'poco', texto: 'Poco nuboso' };
  if (nubTotal < 70) return { id: 'intervalos', texto: 'Intervalos nubosos' };
  if (nubTotal < 90) return { id: 'nuboso', texto: 'Nuboso' };
  return { id: 'cubierto', texto: 'Cubierto' };
}

/* ------------------------------------------------- normalización por cota */

/** Sensación térmica (°C): índice de enfriamiento por viento de Environment
 *  Canada y el NWS (JAG/TI, 2001), con el viento a 10 m en km/h, que es lo
 *  que dan los modelos y la XEMA normalizada. Sólo vale con T ≤ 10 °C y
 *  viento ≥ 4,8 km/h; fuera de eso la sensación es la temperatura. Es una
 *  fórmula, no una medida, y no cuenta el viento de bajar esquiando. */
export function sensacionTermica(t, vientoKmh) {
  if (t == null) return null;
  if (t > 10 || vientoKmh == null || vientoKmh < 4.8) return t;
  const v = vientoKmh ** 0.16;
  return Math.min(t, 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v);
}

/** Humedad (%) a la altura de la cota desde la que se da por dentro de la nube:
 *  el umbral con más acierto en diciembre y enero de 2025-26 (CSI). */
export const HUMEDAD_NUBE = 89;

export function derivaCota(bruto, altitudM, cotaNieveM) {
  const t = bruto.temperatura;
  const base = baseNube(t, bruto.rocio, altitudM);
  const viento = vientoEnCristiano(bruto.viento, bruto.rachas);
  const cielo = estadoCielo(bruto.nubosidad);

  // ¿está esta cota DENTRO de la nube? Dos indicios independientes: la base
  // estimada queda por debajo, y la visibilidad medida se desploma.
  // Con la humedad a la altura de la cota (humedadCota) manda ella: es propia
  // de cada sector y cota, y la visibilidad del GFS es una sola para toda la
  // estación. Medido con la XEMA en medicion/niebla_cota.py.
  const porBase = base != null && base <= altitudM && (bruto.nubosidadBaja ?? 0) > 30;
  const porVisibilidad = bruto.visibilidad != null && bruto.visibilidad < 1200;
  const hr = bruto.humedadCota;
  const enNube = hr != null ? hr >= HUMEDAD_NUBE : porBase || porVisibilidad;
  // El GFS ve niebla en su celda y el aire de esta cota no está saturado: su
  // cifra no vale aquí, y otra no la hay. «Sin dato», no una inventada.
  const visibilidad = hr != null && !enNube && porVisibilidad ? null : bruto.visibilidad;
  const vis = categoriaVisibilidad(visibilidad);

  let tipoPrecip = 'ninguna';
  if ((bruto.precipitacion ?? 0) > 0.05) {
    // El motor COTA ya decide la fase con la temperatura EN LA COTA; manda
    // eso. Las demás reglas sólo quedan para los escenarios de demostración.
    if (bruto.fase === 'nieve') tipoPrecip = 'nieve';
    else if (bruto.fase === 'mixta') tipoPrecip = 'aguanieve';
    else if (bruto.fase === 'lluvia') tipoPrecip = 'lluvia';
    else if ((bruto.nieve ?? 0) > 0.02) tipoPrecip = 'nieve';
    else if (cotaNieveM != null) tipoPrecip = altitudM >= cotaNieveM ? 'nieve' : 'lluvia';
    else tipoPrecip = t != null && t <= 1 ? 'nieve' : 'lluvia';
  }
  const intensidad = Math.min(1, (bruto.precipitacion ?? 0) / 2.5);

  return {
    ...bruto, visibilidad, m: altitudM, cielo, visibilidadCat: vis, viento_cat: viento,
    sensacion: sensacionTermica(t, bruto.viento),
    baseNube: base, enNube, tipoPrecip, intensidadPrecip: intensidad,
  };
}

/** Reglas de coherencia. Impiden las situaciones imposibles del brief: sol
 *  radiante dentro de una nevada, niebla uniforme sobre toda la estación,
 *  nieve donde la cota dice lluvia. Se aplican ANTES de dibujar y las fichas
 *  leen el mismo resultado. */
function coherencia(sector) {
  const cotas = [sector.cotas.baja, sector.cotas.media, sector.cotas.alta];
  const precipitando = cotas.some(c => c.intensidadPrecip > 0.08);

  if (precipitando) {
    // Si precipita, el cielo no puede estar despejado sobre esa zona.
    for (const c of cotas) {
      if ((c.nubosidad ?? 0) < 75) c.nubosidad = 75;
      c.cielo = estadoCielo(c.nubosidad);
    }
  }
  // La capa de nube baja del sector: la base más baja de las cotas que
  // declaren nube baja. Si ninguna la declara, no hay capa y no se dibuja.
  const conNube = cotas.filter(c => (c.nubosidadBaja ?? 0) > 25 && c.baseNube != null);
  let capa = null;
  if (conNube.length) {
    const base = Math.min(...conNube.map(c => c.baseNube));
    const cobertura = Math.max(...conNube.map(c => c.nubosidadBaja));
    // El espesor crece con la cobertura. Una capa de estratos de valle en el
    // Pirineo tiene entre 150 y 500 m de potencia; con 900 m, que es lo que
    // puse al principio, la niebla llegaba a las cumbres y se comía la
    // estación entera incluso en el escenario de inversión.
    let techo = base + 130 + (cobertura / 100) * 370;

    // REGLA DURA: el techo no puede superar la cota más baja que el propio
    // dato declara FUERA de la nube. Si a 2.037 m hay 20 km de visibilidad,
    // la niebla no llega a 2.037 m. Sin esto, el mapa tapaba cumbres que la
    // ficha de al lado daba despejadas: la contradicción que hay que evitar.
    const libres = cotas.filter(c => !c.enNube).map(c => c.m);
    if (libres.length) techo = Math.min(techo, Math.min(...libres) - 40);
    if (techo > base + 40) capa = { base, techo: Math.round(techo), cobertura };
  }
  sector.capaBaja = capa;

  // Niebla pegada al suelo: sólo si la cota baja está dentro de la nube, y
  // nunca por encima del techo de la capa.
  const suelo = sector.cotas.baja;
  sector.niebla = suelo.enNube
    ? { techo: Math.round(capa ? Math.max(capa.techo, suelo.m + 90) : suelo.m + 200),
        densidad: Math.min(1, 1 - (suelo.visibilidad ?? 800) / 1500) }
    : null;

  // Inversión térmica: abajo más frío que arriba. Vale la pena nombrarla.
  const dT = (sector.cotas.baja.temperatura ?? 0) - (sector.cotas.alta.temperatura ?? 0);
  sector.inversion = dT < 0 && sector.cotas.alta.temperatura != null;

  // Titular del sector, derivado del mismo estado que se dibuja.
  const alta = sector.cotas.alta, baja = sector.cotas.baja;
  if (alta.tipoPrecip === 'nieve' && alta.intensidadPrecip > 0.25) sector.titular = 'Nevando';
  else if (alta.tipoPrecip === 'nieve') sector.titular = 'Nevada débil';
  else if (baja.tipoPrecip === 'lluvia') sector.titular = 'Lluvia en la base';
  else if (alta.tipoPrecip === 'aguanieve' || baja.tipoPrecip === 'aguanieve') sector.titular = 'Aguanieve';
  else if (sector.niebla && !alta.enNube) sector.titular = 'Niebla abajo, sol arriba';
  else if (sector.niebla) sector.titular = 'Niebla';
  else if (sector.inversion && alta.cielo.id === 'despejado') sector.titular = 'Inversión térmica';
  else sector.titular = alta.cielo.texto;

  return sector;
}

/* ------------------------------------------------------------- normaliza */

/* Variables que lee la app. prevision.json (motor COTA) ya las trae con
 * estos nombres; lo que el motor no publica llega como null y se trata como
 * «sin dato», nunca como cero. */
const CAMPOS = ['temperatura', 'rocio', 'viento', 'rachas', 'direccion',
  'precipitacion', 'fase', 'nieve', 'nubosidad', 'nubosidadBaja',
  'nubosidadMedia', 'nubosidadAlta', 'visibilidad', 'humedadCota', 'congelacion', 'miembros', 'acuerdo'];

// Un mismo pintado pide el estado de la misma hora muchas veces (El día, la
// nieve acumulada, los tramos, la tabla, la tira, el plan): se calcula una
// vez por documento y hora. Los documentos no cambian después de crearse
// (una previsión nueva o un escenario del editor son documentos nuevos), y
// el WeakMap suelta los viejos. Nadie modifica el estado devuelto: lo
// comprueba ver_mundo.js congelándolo.
const ESTADOS = new WeakMap();

/** Convierte prevision.json en el estado de la estación a una hora. */
export function normaliza(doc, indiceHora) {
  const i = Math.max(0, Math.min(indiceHora, doc.horas.length - 1));
  let porHora = ESTADOS.get(doc);
  if (!porHora) ESTADOS.set(doc, porHora = new Map());
  let e = porHora.get(i);
  if (!e) porHora.set(i, e = calculaEstado(doc, i));
  return e;
}

function calculaEstado(doc, i) {
  const sectores = {};
  for (const [id, sec] of Object.entries(doc.sectores)) {
    const cotas = {};
    let congelacion = null;
    for (const nivel of ['alta', 'media', 'baja']) {
      const c = sec.cotas[nivel];
      const bruto = { ref: c.ref, lat: c.lat, lon: c.lon };
      for (const clave of CAMPOS) {
        const serie = c.series[clave];
        bruto[clave] = serie ? (serie[i] ?? null) : null;
      }
      if (bruto.congelacion != null) congelacion = bruto.congelacion;
      cotas[nivel] = { bruto, m: c.m };
    }
    const cn = cotaNieve(congelacion);
    const sector = {
      id, nombre: sec.nombre, cotaNieve: cn, congelacion,
      cotas: Object.fromEntries(['alta', 'media', 'baja'].map(n =>
        [n, derivaCota(cotas[n].bruto, cotas[n].m, cn)])),
    };
    sectores[id] = coherencia(sector);
  }
  return {
    instante: doc.horas[i],
    origen: doc.origen || 'prevision',
    generado_en: doc.generado_en,
    atribucion: doc.atribucion,
    metodo: doc.metodo,
    sectores,
  };
}

/** Luz de la escena: de dónde viene y cuánta hay. La nubosidad apaga la
 *  directa; de noche no hay sol por mucho que la luna esté alta. */
export function luzDe(estado, fecha, lat = 42.70, lon = 0.96) {
  const sol = posicionSolar(fecha, lat, lon);
  const luna = posicionLunar(fecha, lat, lon);
  const sectores = Object.values(estado.sectores);
  const nubMedia = sectores.reduce((a, s) => a + (s.cotas.alta.nubosidad ?? 0), 0) /
                   Math.max(1, sectores.length);
  const esNoche = sol.altitud < -0.8;
  const crepusculo = sol.altitud >= -0.8 && sol.altitud < 6;
  // 1 = sol directo pleno; 0 = sin componente directa
  const directa = esNoche ? 0
    : Math.max(0, Math.min(1, Math.sin(Math.max(0, sol.altitud) * RAD) * 1.6)) *
      (1 - Math.min(0.92, (nubMedia / 100) ** 1.3));
  return {
    sol, luna, esNoche, crepusculo, directa,
    nubosidadMedia: nubMedia,
    lunaVisible: esNoche && luna.altitud > 2 && nubMedia < 72,
  };
}
