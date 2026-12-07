/* COTA · el plan del día, calculado fuera del hilo de la página.
 *
 * calculaRuta tarda medio segundo o más (búsqueda en haz sobre todo el
 * grafo). En el hilo principal congelaba la página entera al cambiar de día,
 * de aparcamiento o de nivel: los botones no respondían y el panorama dejaba
 * de moverse. Aquí se calcula aparte, con el mismo código y los mismos datos,
 * así que el resultado es idéntico.
 *
 * Mensajes:
 *   { tipo: 'datos', version, estacion, doc, pano, sol }   una vez por previsión
 *   { tipo: 'calcula', version, clave, op, urgente }
 * Respuesta: { clave, ruta } o { clave, error }.
 *
 * Lo urgente (lo que se acaba de pulsar) pasa delante de lo que se calcula
 * por adelantado; una misma clave no se calcula dos veces.
 */
import { calculaRuta, usaEstacion } from './ruta.js';
import { normaliza } from './meteo.js';

let datos = null;
const cola = [];
let ocupado = false;

self.onmessage = ({ data }) => {
  if (data.tipo === 'datos') {
    datos = data;
    usaEstacion(data.estacion);
    cola.length = 0;
    return;
  }
  if (data.tipo !== 'calcula' || !datos || data.version !== datos.version) return;
  const ya = cola.findIndex(x => x.clave === data.clave);
  if (ya >= 0) {
    if (!data.urgente) return;
    cola.splice(ya, 1);
  }
  if (data.urgente) cola.unshift(data); else cola.push(data);
  if (!ocupado) setTimeout(siguiente, 0);
};

function siguiente() {
  const t = cola.shift();
  if (!t) { ocupado = false; return; }
  ocupado = true;
  try {
    self.postMessage({ clave: t.clave, ruta: calculaRuta(datos.doc, datos.pano, datos.sol, normaliza, t.op) });
  } catch (e) {
    self.postMessage({ clave: t.clave, error: String(e?.message || e) });
  }
  // Un respiro entre cálculos: deja entrar un encargo urgente recién llegado.
  setTimeout(siguiente, 0);
}
