/* COTA · ahora mismo, observado.
 *
 * Lo que MIDEN ahora las estaciones de la XEMA (Meteocat) en el entorno de
 * Baqueira, pedido por el navegador al portal de datos abiertos de la
 * Generalitat cada 10 minutos. No pasa por el motor ni por las actualizaciones
 * del día: es la medida tal cual, con la hora de la lectura.
 *
 * Por qué esta vía y no la API de Meteocat: medido el 2026-10-22, las dos dan
 * la misma lectura a la vez (unos 20–50 min de retraso, una cada media hora),
 * y ésta es abierta, sin clave ni cupo y admite peticiones desde el navegador
 * (Access-Control-Allow-Origin: *). La clave de la API no puede ir en la web.
 *
 * Lo que la XEMA no mide (visibilidad, niebla, cota de nieve) no se enseña
 * aquí. El cielo se DEDUCE de la radiación solar medida frente a la de un
 * cielo despejado, y se rotula así. «Sin datos» nunca se pinta como cero.
 */

import { posicionSolar, vientoEnCristiano } from './meteo.js';

const PORTAL = 'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json';
const CADA_MS = 10 * 60 * 1000;
const VENTANA_H = 12;            // la nieve acumulada es la mediana de 12 h, como en el pipeline
const VIEJA_H = 2;               // una lectura más antigua no es «ahora»

// Bonaigua es la única estación de la XEMA dentro de la estación de esquí;
// las otras tres, de referencia (mismas que medicion/obs_xema.py).
export const ESTACIONES = [
  { codigo: 'Z1', nombre: 'Bonaigua', m: 2262, lat: 42.6469, lon: 0.9849, principal: true },
  { codigo: 'VS', nombre: 'Lac Redon', m: 2245, lat: 42.6384, lon: 0.7789 },
  { codigo: 'Z6', nombre: 'Sasseuva', m: 2226, lat: 42.7701, lon: 0.7320 },
  { codigo: 'YT', nombre: 'Bonabé', m: 1691, lat: 42.7509, lon: 1.0753 },
];

// Códigos de variable de la XEMA. El viento se mide a 10, 6 o 2 m según el
// mástil de cada estación; se lleva a 10 m con el mismo perfil logarítmico
// que el pipeline (medicion/modelos.py, z0 = 0,03 m).
const VAR = { 32: 'temp', 33: 'humedad', 35: 'precip', 36: 'radiacion', 38: 'nieve',
              30: 'v10', 48: 'v6', 46: 'v2', 50: 'r10', 53: 'r6', 56: 'r2',
              31: 'd10', 49: 'd6', 47: 'd2' };
const Z0 = 0.03;
const a10 = (v, h) => (h === 10 ? v : v * Math.log(10 / Z0) / Math.log(h / Z0));

// Fase de la precipitación por la temperatura: los mismos umbrales que el
// motor (cota/consenso.py). La XEMA no tiene sensor de tipo de precipitación.
const NIEVE_HASTA_C = 0.5, LLUVIA_DESDE_C = 1.5;

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dec = (v, n = 1) => v.toFixed(n).replace('.', ',');
// es-ES no agrupa los números de cuatro cifras: el punto se pone a mano.
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fHora = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

/* ------------------------------------------------------------- lectura */

/** Las lecturas de las últimas horas, por estación y por instante. */
export async function lee(ahora = new Date()) {
  const desde = new Date(ahora.getTime() - VENTANA_H * 3600e3).toISOString().slice(0, 19);
  const codigos = ESTACIONES.map(e => `'${e.codigo}'`).join(',');
  const q = new URLSearchParams({
    $select: 'codi_estacio,codi_variable,data_lectura,valor_lectura',
    $where: `codi_estacio in(${codigos}) AND data_lectura >= '${desde}' AND codi_variable in(${Object.keys(VAR).map(k => `'${k}'`).join(',')})`,
    $limit: '20000',
  });
  const r = await fetch(`${PORTAL}?${q}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`XEMA ${r.status}`);
  return agrupa(await r.json());
}

/** {codigo: [{t: Date, temp, ...}, …] ordenado de más antiguo a más nuevo}.
 *  Las horas de la XEMA vienen en UTC sin sufijo. */
export function agrupa(filas) {
  const por = {};
  for (const f of filas) {
    const k = VAR[f.codi_variable];
    const v = Number(f.valor_lectura);
    if (!k || !Number.isFinite(v)) continue;
    const t = f.data_lectura.slice(0, 19);
    ((por[f.codi_estacio] ??= {})[t] ??= { t: new Date(`${t}Z`) })[k] = v;
  }
  const fuera = {};
  for (const [c, lecturas] of Object.entries(por)) {
    fuera[c] = Object.values(lecturas).sort((a, b) => a.t - b.t);
  }
  return fuera;
}

const mediana = v => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Cielo deducido de la radiación: la medida frente a la de un cielo
 *  despejado a esa altura de sol (Haurwitz). Con el sol muy bajo no se
 *  deduce nada: la sombra del relieve y el ángulo lo confunden todo. */
export function cieloPorRadiacion(wm2, alturaSol) {
  if (wm2 == null) return null;
  if (alturaSol < 0) return { id: 'noche', texto: 'De noche' };
  if (alturaSol < 8) return { id: 'bajo', texto: 'Sol muy bajo: no se puede deducir el cielo' };
  const s = Math.sin(alturaSol * Math.PI / 180);
  const despejado = 1098 * s * Math.exp(-0.057 / s);
  const f = wm2 / despejado;
  if (f >= 0.7) return { id: 'sol', texto: 'Sol' };
  if (f >= 0.35) return { id: 'claros', texto: 'Sol y nubes' };
  return { id: 'cubierto', texto: 'Cubierto o en sombra' };
}

/** Lo que se enseña de una estación: la última lectura con temperatura, y
 *  lo que haga falta de las anteriores. */
export function resumen(est, lecturas, ahora = new Date()) {
  const conT = (lecturas || []).filter(l => l.temp != null);
  if (!conT.length) return { est, estado: 'sin_datos' };
  const u = conT.at(-1);
  const edadMin = Math.round((ahora - u.t) / 60000);
  const mastil = u.v10 != null ? 10 : u.v6 != null ? 6 : u.v2 != null ? 2 : null;
  const kmh = x => (x == null || mastil == null ? null : a10(x, mastil) * 3.6);
  const viento = kmh(u[`v${mastil}`]), racha = kmh(u[`r${mastil}`]);
  const dir = mastil == null ? null : u[`d${mastil}`] ?? null;
  const hace = h => lecturas.filter(l => l.t > new Date(u.t.getTime() - h * 3600e3) && l.precip != null);
  const nieves = lecturas.filter(l => l.nieve != null).map(l => l.nieve);
  const precip30 = u.precip ?? null;
  const precip3h = hace(3).reduce((a, l) => a + l.precip, 0);
  const fase = u.temp <= NIEVE_HASTA_C ? 'nieve' : u.temp < LLUVIA_DESDE_C ? 'aguanieve' : 'lluvia';
  const sol = posicionSolar(u.t, est.lat, est.lon).altitud;
  return {
    est, estado: edadMin > VIEJA_H * 60 ? 'vieja' : 'ok', t: u.t, edadMin,
    temp: u.temp, humedad: u.humedad ?? null,
    viento, racha, dir, vientoCat: viento == null ? null : vientoEnCristiano(viento, racha),
    precip30, precip3h, fase: precip30 != null && precip30 >= 0.1 ? fase : null,
    nieve: nieves.length >= 3 ? Math.round(mediana(nieves.slice(-24))) : null,
    cielo: cieloPorRadiacion(u.radiacion ?? null, sol),
  };
}

/* --------------------------------------------------------------- pintado */

const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const rumbo = d => (d == null ? '' : RUMBOS[Math.round(d / 45) % 8]);
const hace = min => (min < 60 ? `hace ${min} min` : `hace ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`);
const SD = '<span class="ah-sd">Sin dato</span>';

function dato(etq, valor, pie) {
  return `<div class="pv-dato"><div class="pv-dato__etq">${etq}</div>
    <div class="pv-dato__val">${valor}</div><div class="pv-dato__pie">${pie}</div></div>`;
}

function principal(r) {
  const e = r.est;
  const precip = r.precip30 == null ? SD
    : r.precip30 >= 0.1 ? `${dec(r.precip30)} mm` : 'No';
  const precipPie = r.precip30 == null ? 'El pluviómetro no ha dado lectura'
    : r.fase ? `En la última media hora · ${r.fase === 'nieve' ? 'probablemente nieve' : r.fase === 'aguanieve' ? 'nieve o lluvia' : 'probablemente lluvia'} (por la temperatura)`
    : r.precip3h >= 0.1 ? `Nada en la última media hora · ${dec(r.precip3h)} mm en 3 h`
    : 'Nada en la última media hora ni en las 3 h anteriores';
  return `
    <div class="pv-resumen ah-datos">
      ${dato('Temperatura', `${dec(r.temp)} °C`, r.humedad != null ? `Humedad ${Math.round(r.humedad)} %` : 'Humedad sin dato')}
      ${dato('Viento', r.viento == null ? SD : `${Math.round(r.viento)} km/h${r.dir == null ? '' : ` del ${rumbo(r.dir)}`}`,
        r.viento == null ? 'El anemómetro no ha dado lectura'
          : `${esc(r.vientoCat.texto)} · rachas de ${Math.round(r.racha ?? r.viento)} km/h`)}
      ${dato('Precipita', precip, precipPie)}
      ${dato('Cielo', r.cielo ? esc(r.cielo.texto) : SD,
        r.cielo && !['noche', 'bajo'].includes(r.cielo.id) ? 'Deducido de la radiación solar medida' : 'Sin radiación que medir')}
    </div>
    <p class="pv-nota">Estación ${esc(e.nombre)} de la XEMA, a ${miles(e.m)} m, dentro de la estación de esquí.
      Lectura de las ${fHora.format(r.t)} (${hace(r.edadMin)}): la XEMA publica cada media hora con algo de retraso.</p>`;
}

/** Lo que hay que saber para leer la medida: va plegado con las otras estaciones. */
function comoSeMide() {
  return `<p class="pv-nota">Es la medida en ese punto, no en cada cota: para el resto de la montaña, la previsión
      de abajo. Viento llevado a 10 m. La XEMA no mide la visibilidad, la niebla ni si cae nieve o lluvia.</p>`;
}

function otras(rs) {
  return `<div class="ah-otras" role="list" aria-label="Otras estaciones de la XEMA">${rs.map(r => {
    const e = r.est, m = miles(e.m);
    if (r.estado === 'sin_datos') return `<div class="ah-otra" role="listitem"><b>${esc(e.nombre)}</b> <small>${m} m</small><span>${SD}</span></div>`;
    const vieja = r.estado === 'vieja' ? ` · <span class="ah-vieja">sin lecturas desde entonces</span>` : '';
    return `<div class="ah-otra" role="listitem"><b>${esc(e.nombre)}</b> <small>${m} m · lectura de las ${fHora.format(r.t)}${vieja}</small>
      <span>${dec(r.temp)} °C · ${r.viento == null ? 'viento sin dato' : `${Math.round(r.viento)} km/h`} · ${r.nieve == null ? 'nieve sin dato' : `${r.nieve} cm de nieve`}</span></div>`;
  }).join('')}</div>`;
}

export function pinta(cont, estado) {
  const cab = `<header class="mu-cap">
      <p class="mu-cap__kick"><span class="mu-natur mu-natur--obs">Observado</span> Ahora mismo</p>
      <h2 class="mu-cap__tit">${estado.titulo}</h2>
    </header>`;
  if (estado.error) {
    cont.innerHTML = `${cab}<p class="pv-nota">No se ha podido leer la XEMA ahora mismo. Se vuelve a intentar en 10 minutos; mientras, sólo hay previsión.</p>`;
    return;
  }
  const [p, ...resto] = estado.resumenes;
  // Se repinta cada 10 minutos: lo desplegado se queda desplegado.
  const abierto = cont.querySelector('details.pv-mas')?.open ? ' open' : '';
  cont.innerHTML = `${cab}
    ${p.estado === 'sin_datos' ? `<p class="pv-nota">Bonaigua no ha publicado lecturas en las últimas ${VENTANA_H} h: sin datos, que no es lo mismo que sin viento o sin nieve.</p>`
      : `${p.estado === 'vieja' ? `<p class="pv-nota ah-vieja">La última lectura de Bonaigua es de las ${fHora.format(p.t)} (${hace(p.edadMin)}): no es «ahora».</p>` : ''}${principal(p)}`}
    <details class="pv-mas"${abierto}>
      <summary>Otras estaciones cerca y cómo se mide</summary>
      ${p.estado === 'sin_datos' ? '' : comoSeMide()}
      <h3 class="ah-h3">Otras estaciones de la XEMA cerca</h3>
      ${otras(resto)}
    </details>
    <p class="pv-nota">Fuente: Meteocat · XEMA (dades obertes de la Generalitat de Catalunya). Medida tal cual,
      sin pasar por el modelo COTA; se actualiza sola cada 10 minutos mientras la página está abierta.</p>`;
}

function titulo(r) {
  if (!r || r.estado === 'sin_datos') return 'Bonaigua, sin lecturas recientes';
  const partes = [`${dec(r.temp)}\u00a0°C`];
  if (r.fase) partes.push(r.fase === 'nieve' ? 'nevando' : r.fase === 'aguanieve' ? 'precipitando' : 'lloviendo');
  else if (r.cielo && ['sol', 'claros', 'cubierto'].includes(r.cielo.id)) partes.push(r.cielo.texto.toLowerCase().replace(' o en sombra', ''));
  if (r.vientoCat) partes.push(r.vientoCat.texto.toLowerCase());
  return `En Bonaigua, ${partes.join(', ')}`;
}

/** Pide, pinta y vuelve a pedir cada 10 minutos (y al volver a la pestaña). */
export function iniciaAhora(cont) {
  let ultima = 0;
  const pide = async () => {
    if (document.hidden) return;
    ultima = Date.now();
    try {
      const lect = await lee();
      const resumenes = ESTACIONES.map(e => resumen(e, lect[e.codigo]));
      pinta(cont, { titulo: titulo(resumenes[0]), resumenes });
    } catch (e) {
      pinta(cont, { titulo: 'Bonaigua, sin conexión con la XEMA', error: e.message || 'error de red' });
    }
  };
  pide();
  setInterval(pide, CADA_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - ultima > CADA_MS) pide();
  });
}
