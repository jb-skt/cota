/* COTA · procedencia de cada dato.
 *
 * Una estructura común para lo que se enseña de una cota a una hora, sin
 * tocar el motor (meteo.js → normaliza sigue igual): se construye leyendo
 * lo que ya trae el estado normalizado y prevision.json.
 *
 *   { variable, valor, unidad, sector, cota, valido, tipo, fuente,
 *     actualizado, estado, metodo }
 *
 * tipo: 'observed' (medido), 'forecast' (previsto), 'estimated' (estimado:
 * cálculo propio o convención), 'simulated' (inventado, sólo en /lab).
 * estado: 'ok' | 'sin_datos'. Nunca se rellena un hueco con otro valor.
 */

import { partes } from './prevision.js';
import { rumbo } from './prevision.js';

export const TIPOS = {
  observed: { etq: 'Medido', clase: 'obs' },
  forecast: { etq: 'Previsto', clase: 'prev' },
  estimated: { etq: 'Estimado', clase: 'est' },
  simulated: { etq: 'Simulado', clase: 'sim' },
  sin_datos: { etq: 'Sin datos', clase: 'sd' },
};

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dec = (v, n = 1) => (v == null ? null : Number(v).toFixed(n).replace('.', ','));
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** La píldora de la naturaleza del dato (libro §12, «03 / Etiquetas»). */
export const pildora = tipo => {
  const t = TIPOS[tipo] || TIPOS.sin_datos;
  return `<span class="mu-natur mu-natur--${t.clase}">${t.etq}</span>`;
};

export function dato(d) {
  const sin = d.valor == null;
  return { unidad: '', metodo: null, ...d, estado: sin ? 'sin_datos' : 'ok', tipo: sin ? 'sin_datos' : d.tipo };
}

/** Suma de una serie de una cota entre los índices i0 (incluido) e i1. */
function suma(serie, i0, i1) {
  let t = 0, n = 0;
  for (let i = i0; i < Math.min(i1, serie?.length ?? 0); i++) if (serie[i] != null) { t += serie[i]; n++; }
  return n ? t : null;
}

/**
 * Los datos de una cota a la hora i, con su procedencia.
 * ctx: { doc, estado, sector, nivel, i, simulado }
 */
export function datosDeCota({ doc, estado, sector, nivel, i, simulado }) {
  const sec = estado.sectores[sector], c = sec.cotas[nivel];
  const tipoPrev = simulado ? 'simulated' : 'forecast';
  const tipoEst = simulado ? 'simulated' : 'estimated';
  const fuenteMotor = simulado ? 'Escenario de demostración (inventado)'
    : 'Motor COTA: GFS, IFS e ICON-EU bajados a la cota, mediana';
  const valido = doc && i >= 0 ? `${doc.horas[i].replace('T', ' ')} (hora de Madrid)` : 'escenario';
  const actualizado = doc?.generado_en || null;
  const base = { sector: sec.nombre, cota: `${nivel} · ${miles(c.m)} m`, actualizado };
  const serie = k => doc?.sectores?.[sector]?.cotas?.[nivel]?.series?.[k];
  const fin24 = i >= 0 ? i + 24 : 0;
  const nieve24 = !simulado && doc ? suma(serie('nieve'), i, fin24) : null;
  const agua24 = !simulado && doc ? suma(serie('precipitacion'), i, fin24) : null;
  const horas24 = doc && i >= 0 ? `de ${doc.horas[i].slice(11, 13)} h a 24 h después` : '';

  const suelo = simulado ? null : doc?.nieve_suelo;
  // Nieve caída en las últimas 24 h medidas: subida del espesor del sensor
  // de Bonaigua (XEMA). Si el sensor no tiene lecturas, no hay dato.
  const obs = simulado ? null : doc?.observado;
  let caida = null;
  const ns = obs?.series?.nieveSuelo;
  if (ns?.length) {
    const ult = ns.length - 1, ant = Math.max(0, ult - 24);
    if (ns[ult] != null && ns[ant] != null) caida = Math.max(0, ns[ult] - ns[ant]);
  }

  return [
    dato({ ...base, variable: 'Viento sostenido', valor: c.viento == null ? null : Math.round(c.viento), unidad: 'km/h',
           valido, tipo: tipoPrev, fuente: fuenteMotor, metodo: 'Viento medio a 10 m en la celda del modelo; sin ajuste por exposición.' }),
    dato({ ...base, variable: 'Rachas', valor: c.rachas == null ? null : Math.round(c.rachas), unidad: 'km/h',
           valido, tipo: tipoPrev, fuente: fuenteMotor, metodo: 'Mediana de las rachas de los modelos.' }),
    dato({ ...base, variable: 'Dirección del viento', valor: c.direccion == null ? null : `del ${rumbo(c.direccion)} (${Math.round(c.direccion)}°)`,
           valido, tipo: tipoPrev, fuente: fuenteMotor, metodo: 'Media vectorial; de dónde viene el viento.' }),
    dato({ ...base, variable: 'Visibilidad', valor: c.visibilidad == null ? null : (c.visibilidad >= 1000 ? `${dec(c.visibilidad / 1000, c.visibilidad >= 10000 ? 0 : 1)} km` : `${miles(c.visibilidad)} m`),
           valido, tipo: tipoPrev, fuente: simulado ? fuenteMotor : 'GFS e ICON-EU (el IFS abierto no la publica), mediana logarítmica', metodo: 'Visibilidad del modelo en su celda.' }),
    dato({ ...base, variable: 'Nubosidad', valor: c.nubosidad == null ? null : Math.round(c.nubosidad), unidad: '%',
           valido, tipo: tipoPrev, fuente: fuenteMotor }),
    dato({ ...base, variable: 'Temperatura', valor: c.temperatura == null ? null : Math.round(c.temperatura), unidad: '°C',
           valido, tipo: tipoPrev, fuente: fuenteMotor, metodo: 'Cada modelo bajado a la cota real por su perfil vertical (error medio medido: ~1,2 °C en invierno).' }),
    dato({ ...base, variable: 'Sensación térmica', valor: c.sensacion == null ? null : Math.round(c.sensacion), unidad: '°C',
           valido, tipo: tipoEst, fuente: 'Fórmula de Environment Canada y NWS (2001) con el viento previsto', metodo: 'Fórmula, no medida.' }),
    dato({ ...base, variable: 'Nieve nueva prevista', valor: nieve24 == null ? null : dec(nieve24, nieve24 < 10 ? 1 : 0), unidad: 'cm',
           valido: horas24, tipo: tipoEst, fuente: fuenteMotor, metodo: 'Precipitación × 10 con fase nieve (la mitad si es mixta): estimación.' }),
    dato({ ...base, variable: 'Precipitación (equivalente en agua)', valor: agua24 == null ? null : dec(agua24, 1), unidad: 'mm',
           valido: horas24, tipo: tipoPrev, fuente: fuenteMotor, metodo: 'Suma de la intensidad horaria prevista.' }),
    dato({ ...base, variable: 'Cota de nieve', valor: sec.cotaNieve == null ? null : miles(sec.cotaNieve), unidad: 'm',
           valido, tipo: tipoEst, fuente: 'Isocero del modelo − 200 m', metodo: 'Convención COTA: la XEMA no permite medirla (resultado negativo documentado).' }),
    dato({ ...base, variable: 'Nieve acumulada (espesor sobre el terreno)', sector: 'Bonaigua (punto de la XEMA)', cota: '2.262 m',
           valor: suelo?.cm == null ? null : Math.round(suelo.cm), unidad: 'cm',
           valido: suelo?.hasta ? `mediana de las 12 h hasta ${String(suelo.hasta).replace('T', ' ')}` : 'mediana de las últimas 12 h',
           tipo: 'observed', fuente: suelo?.fuente || 'Meteocat · XEMA', actualizado: suelo?.hasta || actualizado,
           metodo: 'Nieve natural en un punto: no es el espesor de las pistas ni el parte.' }),
    dato({ ...base, variable: 'Nieve caída (medida)', sector: 'Bonaigua (punto de la XEMA)', cota: '2.262 m',
           valor: caida == null ? null : Math.round(caida), unidad: 'cm',
           valido: obs?.horas?.length ? `24 h hasta ${obs.horas.at(-1).replace('T', ' ')}` : 'últimas 24 h',
           tipo: 'observed', fuente: obs?.fuente || 'Meteocat · XEMA', metodo: 'Subida del espesor medido en 24 h; el asentamiento puede esconder parte.' }),
  ];
}

/** Tabla de procedencia: una fila por dato. */
export function tablaProcedencia(datos) {
  return `<div class="mu-proc__env"><table class="mu-proc">
    <caption class="mu-oculto">Procedencia de cada dato</caption>
    <thead><tr><th scope="col">Dato</th><th scope="col">Valor</th><th scope="col">Tipo</th><th scope="col">Validez y fuente</th></tr></thead>
    <tbody>${datos.map(d => `<tr>
      <th scope="row">${esc(d.variable)}<small>${esc(d.sector)} · ${esc(d.cota)}</small></th>
      <td>${d.estado === 'ok' ? `<b>${esc(d.valor)}</b>${d.unidad ? ` ${esc(d.unidad)}` : ''}` : '—'}</td>
      <td>${pildora(d.tipo)}</td>
      <td><small>${esc(d.valido)}</small><small>${esc(d.fuente)}</small>${d.metodo ? `<small>${esc(d.metodo)}</small>` : ''}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

/** Evolución del viento en las próximas horas, misma cota. */
export function evolucionViento(doc, sector, nivel, i, n = 6) {
  const v = doc?.sectores?.[sector]?.cotas?.[nivel]?.series;
  if (!v || i < 0) return [];
  const out = [];
  for (let k = i; k < Math.min(doc.horas.length, i + n); k++) {
    out.push({ hora: partes(doc.horas[k]).hora, viento: v.viento?.[k], rachas: v.rachas?.[k] });
  }
  return out;
}
