/* COTA sin cobertura: la última previsión descargada sigue a mano.
 *
 * En la montaña la cobertura va y viene. Este service worker guarda lo que la
 * web va pidiendo a su propio dominio (páginas, módulos, datos y láminas del
 * relieve) y lo devuelve cuando la red no contesta.
 *
 * Regla: la red primero (salvo lo que lleva versión en la dirección, que no
 * cambia: ver copiaPrimero). La copia sólo se usa si la red falla o tarda
 * más de ESPERA_MS; así nunca se enseña código ni previsión viejos habiendo
 * conexión, y un despliegue nuevo se ve a la primera. La página dice de
 * cuándo son los datos (la píldora del hero y mundo/conexion.js).
 *
 * Lo de otros dominios (tipografías, mapa del IGN, MapLibre) no se toca.
 */
const CACHE = 'cota-v1';
const ESPERA_MS = 6000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function redPrimero(req) {
  const cache = await caches.open(CACHE);
  // La copia se busca sin la consulta en las páginas (plan.html?dia=… es la
  // misma página) y con ella en lo demás.
  const copia = () => cache.match(req, { ignoreSearch: req.mode === 'navigate' });
  let reloj;
  const tarde = new Promise(r => { reloj = setTimeout(r, ESPERA_MS, null); });
  const red = fetch(req).then(resp => {
    if (resp && resp.ok && resp.type === 'basic') cache.put(req, resp.clone()).catch(() => {});
    return resp;
  });
  try {
    const primera = await Promise.race([red, tarde]);
    if (primera) return primera;
    // La red tarda: si hay copia, la copia; si no, se sigue esperando.
    return (await copia()) || await red;
  } catch {
    const c = await copia();
    if (c) return c;
    throw new TypeError('Sin conexión y sin copia guardada');
  } finally {
    clearTimeout(reloj);
    red.catch(() => {});
  }
}

/** Lo que lleva su versión en la dirección (`?v=`: el ráster y las láminas
 *  del relieve, lo más pesado de la portada) no cambia nunca con esa
 *  dirección: la copia primero y sin preguntar a la red. */
async function copiaPrimero(req) {
  const cache = await caches.open(CACHE);
  const c = await cache.match(req);
  if (c) return c;
  const resp = await fetch(req);
  if (resp && resp.ok && resp.type === 'basic') cache.put(req, resp.clone()).catch(() => {});
  return resp;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Peticiones parciales (vídeo, descargas a trozos): no se guardan.
  if (req.headers.has('range')) return;
  e.respondWith(url.pathname.includes('/datos/') && url.searchParams.has('v') ? copiaPrimero(req) : redPrimero(req));
});
