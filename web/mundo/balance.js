/* Balance de energía en la superficie de la nieve, para el plan del día.
 *
 * Es el mismo cálculo que cota/balance_nieve.py (lo que publica la nieve por
 * zona), traído al navegador para que el plan lo haga pista a pista y a la
 * hora a la que se pasa por ella. Las dos versiones se comparan caso a caso en
 * tests/balance.test.mjs: si se toca una, hay que tocar la otra.
 *
 *   Q = SW·(1 − albedo) + LW_cielo − LW_nieve + H + LE + manto      [W/m²]
 *
 * Si con la superficie a 0 °C sobra energía, funde (1 mm de agua por cada
 * 334 kJ/m²). Si falta, la superficie se enfría hasta donde se equilibra: con
 * el cielo despejado, varios grados por debajo del aire, y por eso rehiela
 * aunque el aire esté sobre cero. Coeficientes de bibliografía (Brutsaert,
 * Konzelmann, Hock), sin ajustar: la XEMA no mide la superficie.
 * docs/COTA_MOUNTAIN_MODEL.md §5.11. */

const SIGMA = 5.670374e-8;
const EMISIVIDAD_NIEVE = 0.98;
const EMISIVIDAD_NUBE = 0.952;
const COEF = 0.002;
const CP_AIRE = 1005;
const L_FUSION = 334000;
const L_SUBLIMACION = 2.834e6;
const L_VAPORIZACION = 2.501e6;
const VIENTO_MINIMO = 0.5;
const CONDUCCION_MANTO = 1.5;
const KELVIN = 273.15;
const VIENTO_10_A_2 = Math.log(2 / 0.03) / Math.log(10 / 0.03);

export const ALBEDO_NUEVA = 0.85;
export const ALBEDO_DESCONOCIDA = 0.65;
export const REHIELO_C = -0.5;

/* Transmitancia de las nubes previstas (construccion/solar.py →
 * transmitancia_nubes): medida contra siete piranómetros de la XEMA. */
const NUBES = { baja: 0.615, media: 0.072, alta: 0.171 };
const NUBES_TOTAL = { a: 0.52, b: 0.5 };

const lim = (x, a, b) => Math.min(b, Math.max(a, x));

export function transmitanciaNubes(c) {
  if (!c) return 1;
  const { nubosidadBaja: b, nubosidadMedia: m, nubosidadAlta: a, nubosidad: n } = c;
  if (b != null || m != null || a != null) {
    return lim(1 - (NUBES.baja * (b ?? 0) + NUBES.media * (m ?? 0) + NUBES.alta * (a ?? 0)) / 100, 0, 1);
  }
  if (n == null) return 1;
  return lim(1 - NUBES_TOTAL.a * Math.pow(Math.max(0, n) / 100, NUBES_TOTAL.b), 0, 1);
}

export function nubosidadEfectiva(c) {
  if (!c) return 0;
  const { nubosidadBaja: b, nubosidadMedia: m, nubosidadAlta: a, nubosidad: n } = c;
  if (b == null && m == null && a == null) return lim((n ?? 0) / 100, 0, 1);
  const f = x => lim((x ?? 0) / 100, 0, 1);
  return 1 - (1 - f(b)) * (1 - 0.7 * f(m)) * (1 - 0.3 * f(a));
}

function presionVapor(t, hielo) {
  return hielo ? 6.112 * Math.exp(22.46 * t / (272.62 + t)) : 6.112 * Math.exp(17.62 * t / (243.12 + t));
}
const presionAire = z => 1013.25 * Math.exp(-z / 8435);

function flujos(temp, rocio, viento10, rad, albedo, nubEf, z, ts, tManto) {
  const ta = temp + KELVIN, tsk = ts + KELVIN;
  const ea = presionVapor(rocio, false);
  const funde = ts >= 0;
  const es = presionVapor(ts, !funde);
  const u2 = Math.max(VIENTO_MINIMO, (viento10 || 0) * VIENTO_10_A_2);
  const p = presionAire(z);
  const rho = p * 100 / (287.05 * ta);
  const desp = 1.24 * Math.pow(Math.max(0.1, ea) / ta, 1 / 7);
  const n2 = Math.pow(lim(nubEf, 0, 1), 2);
  const eps = Math.min(1, desp * (1 - n2) + EMISIVIDAD_NUBE * n2);
  const sw = Math.max(0, rad || 0) * (1 - albedo);
  const lwIn = eps * SIGMA * ta ** 4;
  const lwOut = EMISIVIDAD_NIEVE * SIGMA * tsk ** 4;
  const sens = rho * CP_AIRE * COEF * u2 * (ta - tsk);
  const lat = rho * (funde ? L_VAPORIZACION : L_SUBLIMACION) * COEF * u2 * 0.622 * (ea - es) / p;
  const manto = tManto == null ? 0 : CONDUCCION_MANTO * (Math.min(0, tManto) - ts);
  return sw + lwIn - lwOut + sens + lat + manto;
}

/** Temperatura de la superficie (°C) y fusión (mm de agua por hora). */
export function superficie(temp, rocio, viento10, rad, albedo, nubEf, z, tManto = null) {
  const rc = rocio ?? temp - 2;
  const q0 = flujos(temp, rc, viento10, rad, albedo, nubEf, z, 0, tManto);
  if (q0 > 0) return { tSup: 0, fusion: q0 * 3600 / L_FUSION };
  let lo = Math.min(temp, 0) - 30, hi = 0;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (flujos(temp, rc, viento10, rad, albedo, nubEf, z, mid, tManto) > 0) lo = mid; else hi = mid;
  }
  return { tSup: (lo + hi) / 2, fusion: 0 };
}
