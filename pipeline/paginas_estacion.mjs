// COTA: una página por estación para el buscador, y el mapa del sitio.
//
// La portada (web/index.html) sirve para todas las estaciones: elige cuál
// pintar por la URL. Para Google eso era una sola página, la de Baqueira. Este
// script copia index.html en una página por zona con `pagina` en ESTACIONES
// (web/mundo/datos.js: formigal.html, panticosa.html), con su título, su
// descripción, su dirección canónica, sus datos estructurados y la estación
// fija en <meta name="cota:estacion">, que es lo que lee
// `datos.js → estacionDePagina`. Escribe además web/sitemap.xml.
//
// En todas, también en la portada, deja escrita la guía de la estación y la
// previsión de los tres primeros días (textos_estacion.mjs) entre las marcas
// `guia`, y en como-funciona.html el acierto medido entre las marcas
// `acierto`. Las marcas se quedan: se puede ejecutar las veces que haga falta.
//
// Corre en cada actualización (actualiza.sh), así las páginas nunca se
// separan de index.html; no se versionan (.gitignore). El dominio sale del
// <link rel="canonical"> de index.html.
//
//   node pipeline/paginas_estacion.mjs [carpeta_web]
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { aciertoEscrito, datosDeSectores, guiaEstacion } from './textos_estacion.mjs';

/** ESTACIONES y PILOTO de datos.js. web/ no es un paquete ES para Node, así
 *  que se importa una copia (lo mismo que hacen las pruebas). */
async function registro(web) {
  const tmp = mkdtempSync(join(tmpdir(), 'cota-paginas-'));
  try {
    cpSync(join(web, 'mundo'), tmp, { recursive: true });   // datos.js importa otros módulos
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    return await import(pathToFileURL(join(tmp, 'datos.js')).href);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const escapa = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Cambia exactamente una aparición: si index.html cambia y el patrón ya no
 *  está (o está dos veces), mejor fallar que publicar una página a medias. */
function cambia(html, patron, nuevo, que) {
  const n = (html.match(new RegExp(patron.source, 'g')) || []).length;
  if (n !== 1) throw new Error(`index.html: ${que} aparece ${n} veces (se esperaba 1)`);
  return html.replace(patron, nuevo);
}

/** Cambia lo que hay entre `<!-- marca:inicio -->` y `<!-- marca:fin -->`. */
export function entreMarcas(html, marca, nuevo) {
  const re = new RegExp(`(<!-- ${marca}:inicio -->)[\\s\\S]*?(<!-- ${marca}:fin -->)`);
  if (!re.test(html)) throw new Error(`faltan las marcas «${marca}»`);
  return html.replace(re, (_, a, b) => (nuevo ? `${a}\n    ${nuevo}\n    ${b}` : a + b));
}

const leeJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

/** La guía de una zona: sectores, previsión escrita y acceso. */
function guiaDeZona(web, id, est, z, ahora) {
  const carpeta = r => join(web, 'mundo', r);            // `datos` va relativo a web/mundo/
  return guiaEstacion(id, datosDeSectores(carpeta(z.datos), z.sectores),
    leeJson(join(carpeta(est.datos), 'prevision.json')), z.sectores, ahora);
}

const lista = nombres => nombres.length < 2 ? nombres.join('')
  : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;

export function datosEstructurados(origen, z, url, pais = 'es') {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${origen}/#web`, name: 'COTA', url: `${origen}/`, inLanguage: 'es-ES' },
      {
        '@type': 'WebPage', name: `El tiempo en ${z.nombre} a 14 días, por sector y cota`, url,
        inLanguage: 'es-ES', isPartOf: { '@id': `${origen}/#web` },
        about: {
          '@type': 'SkiResort', name: z.nombre,
          address: { '@type': 'PostalAddress', addressRegion: z.region, addressCountry: pais.toUpperCase() },
          geo: { '@type': 'GeoCoordinates', latitude: z.lat, longitude: z.lon },
        },
      },
    ],
  };
}

/** La página de una zona a partir del HTML de la portada. */
export function paginaZona(index, origen, idEstacion, idZona, z, pais = 'es') {
  const url = `${origen}/${z.pagina}`;
  const titulo = `COTA: el tiempo en ${z.nombre} a 14 días, por sector y cota`;
  const sectores = Object.values(z.sectores || {});
  const descripcion = `Previsión del tiempo a 14 días en ${z.nombre} (${z.region}) por sector y cota: hora a hora los tres primeros días, por tramos hasta el séptimo y los próximos fines de semana.`
    + (sectores.length > 1 ? ` Sectores: ${lista(sectores)}.` : '');
  let h = index;
  h = cambia(h, /<title>[^<]*<\/title>/,
    `<title>${escapa(titulo)}</title>\n`
    + `<meta name="cota:estacion" content="${escapa(idEstacion)}">\n`
    + `<meta name="cota:zona" content="${escapa(idZona)}">`, 'el <title>');
  h = cambia(h, /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${escapa(descripcion)}">`, 'la descripción');
  h = cambia(h, /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${escapa(titulo)}">`, 'og:title');
  h = cambia(h, /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${escapa(descripcion)}">`, 'og:description');
  h = cambia(h, /<meta property="og:url" content="[^"]*">/,
    `<meta property="og:url" content="${url}">`, 'og:url');
  h = cambia(h, /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${url}">`, 'el canonical');
  h = cambia(h, /(<script type="application\/ld\+json" id="datosEstructurados">\n)[^\n]*(\n<\/script>)/,
    `$1${JSON.stringify(datosEstructurados(origen, z, url, pais)).replace(/</g, '\\u003c')}$2`, 'los datos estructurados');
  h = cambia(h, /<span id="nombreEstacion">[^<]*<\/span>/,
    `<span id="nombreEstacion">${escapa(z.nombre)}</span>`, 'el nombre de la estación');
  h = cambia(h, /<b id="botonEstacionNombre">[^<]*<\/b>/,
    `<b id="botonEstacionNombre">${escapa(z.nombre)}</b>`, 'el botón de la cabecera');
  return h;
}

/** Las páginas que entran en el mapa del sitio: todas las .html sin
 *  `noindex`, la portada como «/». */
export function mapaDelSitio(origen, ficheros, fecha) {
  const urls = ficheros
    .sort((a, b) => (a.nombre === 'index.html' ? -1 : b.nombre === 'index.html' ? 1 : a.nombre.localeCompare(b.nombre)))
    .filter(f => !/<meta name="robots" content="[^"]*noindex/.test(f.html))
    .map(f => `${origen}/${f.nombre === 'index.html' ? '' : f.nombre}`);
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + urls.map(u => `  <url><loc>${u}</loc><lastmod>${fecha}</lastmod></url>\n`).join('')
    + '</urlset>\n';
}

export async function genera(web, ahora = new Date()) {
  const { ESTACIONES, PILOTO } = await registro(web);
  const piloto = ESTACIONES[PILOTO];
  const index = entreMarcas(readFileSync(join(web, 'index.html'), 'utf8'), 'guia',
    guiaDeZona(web, PILOTO, piloto, Object.values(piloto.zonas)[0], ahora));
  writeFileSync(join(web, 'index.html'), index);
  const como = join(web, 'como-funciona.html');
  writeFileSync(como, entreMarcas(readFileSync(como, 'utf8'), 'acierto', aciertoEscrito(leeJson(join(web, 'datos', 'acierto.json')))));
  const canon = index.match(/<link rel="canonical" href="(https:\/\/[^"/]+)\/">/);
  if (!canon) throw new Error('index.html no tiene <link rel="canonical" href="https://…/">');
  const origen = canon[1];
  const escritas = [];
  for (const [id, est] of Object.entries(ESTACIONES)) {
    if (id === PILOTO) continue;
    for (const [idZona, z] of Object.entries(est.zonas)) {
      if (!z.pagina) continue;
      writeFileSync(join(web, z.pagina), entreMarcas(
        paginaZona(index, origen, id, idZona, z, est.pais), 'guia', guiaDeZona(web, id, est, z, ahora)));
      escritas.push(z.pagina);
    }
  }
  const ficheros = readdirSync(web).filter(n => n.endsWith('.html'))
    .map(nombre => ({ nombre, html: readFileSync(join(web, nombre), 'utf8') }));
  const fecha = new Date().toISOString().slice(0, 10);
  writeFileSync(join(web, 'sitemap.xml'), mapaDelSitio(origen, ficheros, fecha));
  return { origen, escritas };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const web = process.argv[2] || new URL('../web/', import.meta.url).pathname;
  const { origen, escritas } = await genera(web);
  console.log(`Páginas de estación (${origen}): ${escritas.join(', ')}; sitemap.xml`);
}
