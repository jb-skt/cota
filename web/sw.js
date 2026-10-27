/* COTA · funcionamiento sin conexión.
 *
 * En pistas la cobertura va y viene. La red manda siempre: cada petición va
 * primero a la red y, si contesta, se guarda una copia. Sólo si la red falla
 * (o tarda más de 4 s) se sirve la última copia guardada, y la página dice
 * de cuándo es (main.js → avisoConexion). Nunca se inventa nada: sin copia,
 * el fallo llega a la página como siempre.
 *
 * Sólo lo de este mismo sitio y por GET. La XEMA en directo (ahora.js) y las
 * fuentes tipográficas van a otros dominios y no pasan por aquí: sin red,
 * «Ahora» dice que no hay lecturas, que es la verdad.
 */
const CACHE = 'cota-v2';
const ESPERA_MS = 4000;
// Lo mínimo para abrir el mapa sin red; los datos se guardan al usarlos.
const BASE = ['./', 'index.html', 'mundo/mundo.css', 'mundo/main.js', 'mundo/datos.js',
  'mundo/meteo.js', 'mundo/panorama.js', 'mundo/cielo.js', 'mundo/ui.js', 'mundo/prevision.js',
  'mundo/semana.js', 'mundo/ahora.js', 'mundo/ruta.js', 'mundo/ruta_calculo.js',
  'mundo/afluencia.js', 'mundo/vida.js', 'mundo/hoy.js', 'mundo/dato.js', 'mundo/estaciones.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(primeroLaRed(r));
});

async function primeroLaRed(r) {
  const red = fetch(r).then(resp => {
    if (resp.ok && resp.type === 'basic') {
      const copia = resp.clone();
      caches.open(CACHE).then(c => c.put(r, copia)).catch(() => {});
    }
    return resp;
  });
  // Con cobertura mala la red no falla: tarda. A los 4 s se mira la copia,
  // pero si no la hay se sigue esperando a la red.
  const tarde = new Promise(ok => setTimeout(ok, ESPERA_MS, 'tarde'));
  try {
    const gana = await Promise.race([red, tarde]);
    if (gana !== 'tarde') return gana;
    return (await copiaDe(r)) || await red;
  } catch {
    const c = await copiaDe(r);
    if (c) return c;
    throw new TypeError('Sin conexión y sin copia guardada');
  }
}

// El ráster del panorama lleva ?v=…: si la versión cambió y no hay red,
// mejor la copia anterior que nada (el relieve no cambia entre versiones).
const copiaDe = r => caches.match(r).then(c => c || caches.match(r, { ignoreSearch: true }));
