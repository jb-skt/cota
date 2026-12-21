/* COTA · la web tal y como la abre ver_mundo.js, igual en cualquier copia
 * limpia, a cualquier hora y con las estaciones abiertas o cerradas.
 *
 * La previsión del repositorio es de otro día (la rehace el workflow al
 * publicar) y las páginas de cada estación no se versionan. Aquí se monta en
 * una carpeta temporal una copia de web/ con:
 *   · la previsión, el parte y el acierto que COTA PUBLICÓ un día concreto
 *     (tests/fixtures/sitio): datos reales y guardados, no inventados;
 *   · las páginas de estación que genera pipeline/paginas_estacion.mjs.
 * Y se sirve en un puerto libre. El reloj del navegador se pone a la hora de
 * esos datos (`INSTANTE`): el plan, «Ahora» y los días son siempre los mismos.
 * Nada de esto escribe en web/.
 *
 * Volver a grabar los datos (si cambia el formato de lo que exporta el
 * pipeline), con las estaciones abiertas y nieve:
 *   node tests/sitio_prueba.cjs --graba
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const GUARDADO = path.join(__dirname, 'fixtures', 'sitio');
const PUBLICADA = 'https://cotameteo.es/datos/';
// Lo que cambia en cada actualización y abre ver_mundo.js. De Meteocat y
// MeteoAran no se guarda copia: valen las del repositorio.
const FICHEROS = [
  'prevision.json', 'modelos.json', 'nieve_zonas.json', 'parte.json', 'parte_atudem.json', 'acierto.json',
  'formigal-panticosa/prevision.json', 'formigal-panticosa/modelos.json',
  'formigal-panticosa/nieve_zonas.json', 'formigal-panticosa/parte.json',
  'sierra-nevada/prevision.json', 'sierra-nevada/modelos.json',
  'sierra-nevada/nieve_zonas.json', 'sierra-nevada/parte_atudem.json',
];

/** El momento en que se abre la web: diez minutos después de la última
 *  actualización guardada. */
function instante() {
  const doc = JSON.parse(fs.readFileSync(path.join(GUARDADO, 'prevision.json'), 'utf8'));
  return Date.parse(doc.generado_en) + 10 * 60000;
}

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

function sirve(carpeta) {
  const servidor = http.createServer((req, res) => {
    let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (ruta.endsWith('/')) ruta += 'index.html';
    const fichero = path.join(carpeta, path.normalize(ruta));
    fs.readFile(fichero, (error, cuerpo) => {
      if (error || !fichero.startsWith(carpeta + path.sep)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(fichero)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(cuerpo);
    });
  });
  return new Promise(ok => servidor.listen(0, '127.0.0.1', () => ok(servidor)));
}

/** El boletín de aludes del ICGC de ese día (sólo zona, grado y validez). */
const boletin = () => fs.readFileSync(path.join(GUARDADO, 'icgc.json'), 'utf8');

/** Monta y sirve el sitio. Devuelve { url, instante, cierra }. */
async function montaSitio() {
  const carpeta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cota-sitio-')));
  const web = path.join(carpeta, 'web');
  // Clonado donde el disco sabe hacerlo (APFS): 100 MB que no se copian.
  fs.cpSync(path.join(RAIZ, 'web'), web, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
  for (const f of FICHEROS) fs.copyFileSync(path.join(GUARDADO, f), path.join(web, 'datos', f));
  const { genera } = await import('../pipeline/paginas_estacion.mjs');
  const t = instante();
  await genera(web, new Date(t));
  const servidor = await sirve(web);
  return {
    url: `http://localhost:${servidor.address().port}/`,
    instante: t,
    cierra: () => {
      servidor.closeAllConnections?.();
      servidor.close();
      fs.rmSync(carpeta, { recursive: true, force: true });
    },
  };
}

async function graba() {
  for (const f of FICHEROS) {
    const r = await fetch(PUBLICADA + f);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    const destino = path.join(GUARDADO, f);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, `${JSON.stringify(await r.json())}\n`);
  }
  const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date(instante()));
  const zonas = await (await fetch(`https://bpa.icgc.cat/api/apiext/butlletiglobal?values=${dia};1`)).json();
  fs.writeFileSync(path.join(GUARDADO, 'icgc.json'), `${JSON.stringify(zonas.map(z => ({ id_zona: z.id_zona, nom_zona: z.nom_zona,
    grau_perill_primari: z.grau_perill_primari, datavalidesabutlleti: z.datavalidesabutlleti })), null, 1)}\n`);
  console.log(`Guardada la web publicada; el reloj de las pruebas queda en ${new Date(instante()).toISOString()}`);
}

module.exports = { montaSitio, boletin };
if (require.main === module && process.argv.includes('--graba')) graba();
