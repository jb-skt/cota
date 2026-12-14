/* COTA · webcams de Baqueira Beret y Sierra Nevada (web/webcams.html).
 *
 * Lo pidió Javier el 2026-11-29. Son las 18 cámaras que la estación enseña en
 * https://www.baqueira.es/es/webcams (mirado ese día), agrupadas por los
 * sectores de COTA. Las imágenes no se copian: las pide el navegador a sus
 * servidores.
 *
 * Dos tipos:
 *  - Foto fija: un JPG en el S3 de la estación («…-large.jpg», 4779×2688,
 *    ~700 KB; sólo hay otra versión, «-mini», de 160×90). Se suben todas a la
 *    vez y llevan la hora impresa. El S3 no da CORS, así que la página no
 *    puede leer su fecha: por eso la hora no se repite debajo.
 *  - Panorámica de 360° (Roundshot): `backend.roundshot.com/cams/<id>`
 *    redirige a la última toma (cada 10 minutos), cuya dirección lleva la
 *    fecha y la hora de Madrid («…/2026-11-29-13-50-00_full.jpg»). Roundshot
 *    sí da CORS: se sigue la redirección, se lee la hora y se pinta la
 *    versión «_quarter» (~512 px de alto, ~160 KB). El visor de 360° es su
 *    página (`baqueira.roundshot.com/<nombre>`) y se abre en otra pestaña:
 *    dentro de COTA ponía su aviso de cookies, que son de terceros y la
 *    política de privacidad no recoge.
 *
 * Mientras la página está a la vista se renuevan cada 10 minutos; al volver
 * a la pestaña, si ha pasado ese rato. La web no dice cada cuánto (lo pidió
 * Javier el 2026-11-30).
 *
 * Sierra Nevada (2026-12-07): las 21 cámaras de su página. Su aviso legal pide
 * autorización escrita para usar sus contenidos, así que con `imagenes: false`
 * COTA no carga ninguna: dice qué cámaras hay en cada sector y enlaza a la
 * página de la estación. Con la autorización, `imagenes: true` y añadir los
 * servidores de Feratel a la política de privacidad.
 */

import { estacionCon } from './datos.js';

const S3 = 'https://baqueira-static.s3.eu-south-2.amazonaws.com/webcams/miniaturas/';
const RS = 'https://backend.roundshot.com/cams/';
const VISOR = 'https://baqueira.roundshot.com/';
const CADA_MS = 10 * 60 * 1000;

/** Orden de los sectores, el de prevision.json (de oeste a este). */
const SECTORES_BAQUEIRA = [
  { id: 'beret', nombre: 'Beret' },
  { id: 'baciver', nombre: 'Baciver' },
  { id: 'baqueira', nombre: 'Baqueira' },
  { id: 'bonaigua', nombre: 'Bonaigua' },
];

/** Las cámaras, con el nombre que les da la estación (sin el «Sector - »
 *  de las panorámicas, que aquí ya dice la cabecera). «El Bosque» está en
 *  Baqueira 1500, que la estación agrupa aparte y COTA cuenta en Baqueira. */
const CAMARAS_BAQUEIRA = [
  { sector: 'beret', nombre: 'Blanhiblar', rs: '0f71ec4e12c4b7f799dbdb4a84156818', visor: 'blanhiblar' },
  { sector: 'beret', nombre: 'Orri', s3: '2-Beret-orri_pos18' },
  { sector: 'beret', nombre: 'Superior TSD Blanhiblar', s3: '3-Beret-beret_blanhiblar_2245_pos2' },
  { sector: 'beret', nombre: 'Dossau y Clòt der Os', s3: '4-Beret-beret_blanhiblar_2245_pos18' },
  { sector: 'beret', nombre: 'Snowpark Era Marmòta', s3: '5-Beret-beret_snowpark_pos4' },

  { sector: 'baciver', nombre: 'Superior Saumet', s3: '1-Baciver-saumet_2380_pos1' },
  { sector: 'baciver', nombre: 'Saumet 2', s3: '2-Baciver-saumet_2380_pos2' },

  { sector: 'baqueira', nombre: 'El Bosque', rs: '0f395c647a170e7e11461120641b0719', visor: 'bosque' },
  { sector: 'baqueira', nombre: 'Superior TSD Mirador', s3: '1-Baqueira-baqueira_2300_pos1' },
  { sector: 'baqueira', nombre: 'Baqueira 1500', s3: '2-Baqueira-baqueira_1500_pos3' },
  { sector: 'baqueira', nombre: 'Superior TSD Jorge Jordana', s3: '3-Baqueira-baqueira2500_pos7' },
  { sector: 'baqueira', nombre: 'Baqueira 1800', s3: '5-Baqueira-orri_casteras_pos15' },

  { sector: 'bonaigua', nombre: 'Teso dera Mina', rs: '75c0371d5b6f20c1b2e7fe208f6f1f67', visor: 'teso' },
  { sector: 'bonaigua', nombre: 'Bonaigua', rs: 'c269fcba03aaa7510a3cef70902a2a84', visor: 'bonaigua' },
  { sector: 'bonaigua', nombre: 'Bonaigua 2070', s3: '1-Bonaigua-bonaigua_2000_pos1' },
  { sector: 'bonaigua', nombre: 'Superior TSD Teso dera Mina', s3: '2-Bonaigua-teso_2500_pos3' },
  { sector: 'bonaigua', nombre: 'TS Cap del Port', s3: '3-Bonaigua-bonaigua_2000_pos5' },
  { sector: 'bonaigua', nombre: 'Bonaigua 2000', s3: '4-Bonaigua-bonaigua_2000_pos9' },
];

/** Sierra Nevada: nombres de la estación; el sector, de COTA. `url`: la foto
 *  fija que enseña su página (720×405; Pradollano, 1925×1080). */
const FERATEL = 'https://wtvhspt.feratel.com/hotspot/37/';
const CAMARAS_NEVADA = [
  { sector: 'parador', nombre: 'Pradollano (2.100 m)', url: 'https://recursos.sierranevada.es/_extras/fotos_camaras/pradollano/snap_c1.jpg' },
  { sector: 'parador', nombre: 'Universiada', url: `${FERATEL}15113/2.jpeg` },
  { sector: 'parador', nombre: 'Zona Parador', url: `${FERATEL}15113/5.jpeg` },
  { sector: 'parador', nombre: 'El Río', url: `${FERATEL}15114/5.jpeg` },
  { sector: 'parador', nombre: 'Mirlo Blanco', url: `${FERATEL}15114/0.jpeg` },
  { sector: 'parador', nombre: 'Trineo Mirlo', url: `${FERATEL}15114/1.jpeg` },
  { sector: 'parador', nombre: 'Roscos y trineos', url: `${FERATEL}15114/2.jpeg` },
  { sector: 'veleta', nombre: 'Telesilla Veleta superior (3.030 m)', url: `${FERATEL}15112/0.jpeg` },
  { sector: 'borreguiles', nombre: 'Desde Borreguiles (2.625 m)', url: `${FERATEL}15111/1.jpeg` },
  { sector: 'borreguiles', nombre: 'Jardín alpino y alfombras', url: `${FERATEL}15111/4.jpeg` },
  { sector: 'borreguiles', nombre: 'Pistas Granados y Morillas (2.800 m)', url: `${FERATEL}15111/2.jpeg` },
  { sector: 'borreguiles', nombre: 'Pistas Rebeco y Zorro (2.900 m)', url: `${FERATEL}15111/3.jpeg` },
  { sector: 'borreguiles', nombre: 'Vistas a Borreguiles', url: `${FERATEL}15112/1.jpeg` },
  { sector: 'dilar', nombre: 'Pista La Visera (2.750 m)', url: `${FERATEL}15111/0.jpeg` },
  { sector: 'dilar', nombre: 'Zona Montebajo', url: `${FERATEL}15113/0.jpeg` },
  { sector: 'dilar', nombre: 'Prado de las Monjas', url: `${FERATEL}15113/1.jpeg` },
  { sector: 'dilar', nombre: 'Pista Villén', url: `${FERATEL}15113/3.jpeg` },
  { sector: 'laguna', nombre: 'Telesilla Laguna inferior', url: `${FERATEL}15110/2.jpeg` },
  { sector: 'laguna', nombre: 'La Trucha y Laguna', url: `${FERATEL}15110/4.jpeg` },
  { sector: 'laguna', nombre: 'Pista Artesillas', url: `${FERATEL}15110/1.jpeg` },
  // Su página repite aquí la imagen del telesilla Laguna; sin dirección propia.
  { sector: 'laguna', nombre: 'Tajos de la Virgen', url: null },
];

/** Grandvalira: las cámaras que lista su página (2026-12-14), sin las de Pal
 *  y Arinsal, que son de otra estación. Su aviso legal pide autorización para
 *  reproducir: se enlazan, sin imagen (cota/registro.py → grandvalira_parte). */
const CAMARAS_GRANDVALIRA = [
  { sector: 'encamp', nombre: 'Encamp', url: null },
  { sector: 'canillo', nombre: 'Canillo', url: null },
  { sector: 'tarter', nombre: 'El Tarter', url: null },
  { sector: 'soldeu', nombre: 'Soldeu, Estadi Creand', url: null },
  { sector: 'soldeu', nombre: 'Soldeu, Espiolets', url: null },
  { sector: 'grau-roig', nombre: 'Grau Roig', url: null },
  { sector: 'pas', nombre: 'El Pas de la Casa, 2.540 m', url: null },
  { sector: 'pas', nombre: 'El Pas de la Casa, 2.100 m', url: null },
  { sector: 'pas', nombre: 'Grandvalira FlyingCam', url: null },
];

/** Astún-Candanchú: las cámaras de las dos páginas (2026-12-14), con el
 *  nombre que les da cada estación, en los sectores de COTA. Las dos piden
 *  autorización previa para reproducir (cota/registro.py →
 *  astuncandanchu_parte): se enlazan, sin imagen. El Tobazo no tiene cámara. */
const CAMARAS_ASTUN_CANDANCHU = [
  { sector: 'tuca', nombre: 'Candanchú: Zapatilla, 1.560 m (taquillas de Pista Grande)', url: null },
  { sector: 'tuca', nombre: 'Candanchú: Pista Grande (Aralar), 1.560 m', url: null },
  { sector: 'tuca', nombre: 'Candanchú: Rinconada (Sarrios), 2.000 m', url: null },
  { sector: 'tuca', nombre: 'Candanchú: Cima Tortiellas, 2.000 m', url: null },
  { sector: 'tuca', nombre: 'Candanchú: Tuca Blanca, 1.950 m', url: null },
  { sector: 'raca', nombre: 'Astún: Base estación', url: null },
  { sector: 'raca', nombre: 'Astún: Parking', url: null },
  { sector: 'raca', nombre: 'Astún: Cima Raca', url: null },
  { sector: 'raca', nombre: 'Astún: Sector Raca', url: null },
  { sector: 'raca', nombre: 'Astún: Prado Blanco', url: null },
  { sector: 'raca', nombre: 'Astún: Slalom', url: null },
  { sector: 'sarrios', nombre: 'Astún: Truchas', url: null },
  { sector: 'sarrios', nombre: 'Astún: Ibones', url: null },
  { sector: 'sarrios', nombre: 'Astún: Sarrios-Águila', url: null },
  { sector: 'sarrios', nombre: 'Astún: Cafetería Sarrios', url: null },
  { sector: 'sarrios', nombre: 'Astún: Águila', url: null },
  { sector: 'sarrios', nombre: 'Astún: Canal Roya', url: null },
];

/** Formigal-Panticosa y Cerler (Aramón): las cámaras de sus páginas
 *  (2026-12-14), con el nombre de Aramón, en los sectores de COTA por el
 *  remonte o el lugar que nombran (OSM). Petrosos y Sabocos son remontes de
 *  Panticosa. La web de Aramón no publica condiciones para sus cámaras y
 *  nadie se las ha pedido: se enlazan, sin imagen, hasta tener permiso. */
const CAMARAS_FORMIGAL = [
  { sector: 'izas', nombre: 'Cantal', url: null },
  { sector: 'anayet', nombre: 'Anayet', url: null },
  { sector: 'anayet', nombre: 'Garmet', url: null },
  { sector: 'panticosa', nombre: 'Petrosos', url: null },
  { sector: 'panticosa', nombre: 'Sabocos', url: null },
];
const CAMARAS_CERLER = [
  { sector: 'gallinero', nombre: 'Cota 2.000', url: null },
  { sector: 'ampriu', nombre: 'Ampriu', url: null },
  { sector: 'ampriu', nombre: 'Castanesa', url: null },
];
// Lo que dice la lista cuando no hay imágenes porque aún no se han pedido.
const SIN_PEDIR = 'COTA no enseña aquí las imágenes: aún no tiene permiso de Aramón para usarlas.';

const ESTACIONES_WC = {
  'baqueira-beret': { imagenes: true, sectores: SECTORES_BAQUEIRA, camaras: CAMARAS_BAQUEIRA },
  'sierra-nevada': {
    imagenes: false, nombre: 'Sierra Nevada', pagina: 'https://sierranevada.es/es/invierno/la-estacion/en-directo/webcams/',
    sectores: [{ id: 'parador', nombre: 'Parador y Río' }, { id: 'veleta', nombre: 'Veleta' }, { id: 'borreguiles', nombre: 'Borreguiles' },
               { id: 'dilar', nombre: 'Loma Dílar' }, { id: 'laguna', nombre: 'Laguna' }],
    camaras: CAMARAS_NEVADA,
  },
  grandvalira: {
    // Su aviso legal pide autorización «expresa» (no dice escrita).
    imagenes: false, permiso: 'expresa', nombre: 'Grandvalira', pagina: 'https://www.grandvalira.com/ca/webcams',
    sectores: [{ id: 'pas', nombre: 'Pas de la Casa' }, { id: 'grau-roig', nombre: 'Grau Roig' }, { id: 'soldeu', nombre: 'Soldeu y Peretol' },
               { id: 'encamp', nombre: 'Encamp' }, { id: 'tarter', nombre: 'El Tarter' }, { id: 'canillo', nombre: 'Canillo' }],
    camaras: CAMARAS_GRANDVALIRA,
  },
  // Dos estaciones, dos páginas: `paginas` en vez de `pagina`.
  'astun-candanchu': {
    imagenes: false, permiso: 'previa', nombre: 'Astún-Candanchú', quien: 'Astún y Candanchú piden',
    paginas: [{ nombre: 'Candanchú', url: 'https://www.candanchu.com/es/webcams' },
              { nombre: 'Astún', url: 'https://astun.com/webcams' }],
    sectores: [{ id: 'tuca', nombre: 'Candanchú La Tuca' }, { id: 'tobazo', nombre: 'Candanchú El Tobazo' },
               { id: 'raca', nombre: 'Astún La Raca' }, { id: 'sarrios', nombre: 'Astún Sarrios y Truchas' }],
    camaras: CAMARAS_ASTUN_CANDANCHU,
  },
  'formigal-panticosa': {
    imagenes: false, motivo: SIN_PEDIR, nombre: 'Formigal-Panticosa',
    pagina: 'https://www.aramon.com/formigal-panticosa/webcam-formigal-panticosa.html',
    sectores: [{ id: 'sextas', nombre: 'Sextas y Tres Hombres' }, { id: 'izas', nombre: 'Izas-Sarrios' },
               { id: 'anayet', nombre: 'Anayet' }, { id: 'portalet', nombre: 'Portalet' }, { id: 'panticosa', nombre: 'Panticosa' }],
    camaras: CAMARAS_FORMIGAL,
  },
  cerler: {
    imagenes: false, motivo: SIN_PEDIR, nombre: 'Cerler', pagina: 'https://www.aramon.com/cerler/webcam-cerler.html',
    sectores: [{ id: 'cerler', nombre: 'Cerler' }, { id: 'gallinero', nombre: 'Cogulla y Gallinero' }, { id: 'ampriu', nombre: 'Ampriu y Castanesa' }],
    camaras: CAMARAS_CERLER,
  },
};
// Las páginas de la estación: una, o una por estación cuando son dos.
const PAGINAS = () => EST.paginas || [{ nombre: EST.nombre, url: EST.pagina }];
const EST = ESTACIONES_WC[typeof location === 'undefined' ? 'baqueira-beret' : estacionCon('webcams').id];
export const SECTORES = EST.sectores;
export const CAMARAS = EST.imagenes ? EST.camaras.filter(c => c.rs || c.s3 || c.url) : EST.camaras;

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Fecha y hora de Madrid de una toma de Roundshot, leídas de su dirección.
 *  null si la dirección no las trae. */
export function horaRoundshot(url) {
  const m = /(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-\d{2}_[a-z]+\.jpg/.exec(url || '');
  if (!m) return null;
  return { fecha: `${m[1]}-${m[2]}-${m[3]}`, dia: +m[3], mes: +m[2], hora: `${m[4]}:${m[5]}` };
}

/** «Imagen de las 13:50», o con el día si no es de hoy (en Madrid). */
export function textoHora(t, hoy) {
  if (!t) return 'Sin hora';
  return t.fecha === hoy ? `Imagen de las ${t.hora}` : `Imagen del ${t.dia} ${MESES[t.mes - 1]}, ${t.hora}`;
}

/** La fecha de hoy en Madrid, AAAA-MM-DD. */
function hoyMadrid() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** La foto fija con un parámetro que cambia cada 10 minutos: el S3 no manda
 *  Cache-Control y el navegador podría enseñar la de antes. */
const urlFija = c => `${c.url || `${S3}${c.s3}-large.jpg`}?t=${Math.floor(Date.now() / CADA_MS)}`;

/** Última toma de una panorámica: sigue la redirección de Roundshot. */
async function ultimaToma(c) {
  const r = await fetch(`${RS}${c.rs}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
  if (!r.ok || !/_full\.jpg$/.test(r.url)) throw new Error(`Roundshot ${r.status}`);
  return r.url;
}

const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const idCam = c => `cam-${c.rs || c.s3 || c.url.replace(/\W+/g, '-')}`;
const $ = id => document.getElementById(id);

function htmlCamara(c, sector) {
  const nom = esc(c.nombre);
  const alt = esc(`Webcam ${c.nombre}, sector ${sector}`);
  if (c.rs) {
    return `<figure class="wc-cam wc-cam--pano" id="${idCam(c)}">
      <div class="wc-cam__tira" tabindex="0" aria-label="${esc(`Panorámica de 360° de ${c.nombre}; se desplaza de lado`)}">
        <img alt="${alt}" width="2938" height="512" decoding="async" hidden>
      </div>
      <figcaption class="wc-cam__pie">
        <span class="wc-cam__nom">${nom}</span>
        <span class="wc-cam__tipo">Panorámica de 360°</span>
        <span class="wc-cam__hora" data-hora>Buscando la última imagen…</span>
        <a class="wc-boton" href="${VISOR}${c.visor}/" target="_blank" rel="noopener">Ver en 360°</a>
      </figcaption>
    </figure>`;
  }
  return `<figure class="wc-cam" id="${idCam(c)}">
    <button type="button" class="wc-cam__foto" data-abre="${idCam(c)}" aria-label="${esc(`Ampliar ${c.nombre}`)}">
      <img alt="${alt}" width="4779" height="2688" loading="lazy" decoding="async" src="${urlFija(c)}">
    </button>
    <figcaption class="wc-cam__pie"><span class="wc-cam__nom">${nom}</span></figcaption>
  </figure>`;
}

function pinta() {
  const lista = $('wcLista');
  lista.innerHTML = SECTORES.map(s => {
    const camaras = CAMARAS.filter(c => c.sector === s.id);
    const panos = camaras.filter(c => c.rs), fijas = camaras.filter(c => !c.rs);
    return `<section class="wc-sector" id="${s.id}" aria-labelledby="wc-t-${s.id}">
      <h2 class="wc-sector__tit" id="wc-t-${s.id}">${s.nombre}</h2>
      ${panos.map(c => htmlCamara(c, s.nombre)).join('')}
      <div class="wc-rejilla">${fijas.map(c => htmlCamara(c, s.nombre)).join('')}</div>
    </section>`;
  }).join('');
  $('wcSectores').innerHTML = SECTORES.map(s => `<a href="#${s.id}">${s.nombre}</a>`).join('');
  for (const img of lista.querySelectorAll('.wc-cam img')) img.addEventListener('error', () => fallo(img));
}

/** Si una imagen no llega, se dice en su sitio (con la hora que ya hubiera). */
function fallo(img) {
  const fig = img.closest('.wc-cam');
  fig.classList.add('wc-cam--sin');
  const hora = fig.querySelector('[data-hora]');
  if (hora) hora.textContent = 'No se ha podido cargar. Se volverá a intentar.';
  if (!fig.querySelector('.wc-cam__error')) {
    const p = document.createElement('p');
    p.className = 'wc-cam__error';
    p.textContent = 'No se ha podido cargar la imagen. Se volverá a intentar.';
    (fig.querySelector('.wc-cam__foto, .wc-cam__tira')).after(p);
  }
}

function recupera(fig) {
  fig.classList.remove('wc-cam--sin');
  fig.querySelector('.wc-cam__error')?.remove();
}

/** Cambia la imagen sólo cuando la nueva ya está descargada: sin parpadeo. */
function cambia(img, src) {
  if (img.getAttribute('src') === src) return;
  const nueva = new Image();
  nueva.onload = () => { img.src = src; img.hidden = false; recupera(img.closest('.wc-cam')); };
  nueva.onerror = () => fallo(img);
  nueva.src = src;
}

const ultima = new Map();   // id de la cámara → dirección _full de la última toma

async function renuevaPanoramica(c) {
  const fig = $(idCam(c));
  const hora = fig.querySelector('[data-hora]');
  try {
    const full = await ultimaToma(c);
    ultima.set(idCam(c), full);
    hora.textContent = textoHora(horaRoundshot(full), hoyMadrid());
    cambia(fig.querySelector('img'), full.replace(/_full\.jpg$/, '_quarter.jpg'));
  } catch {
    fallo(fig.querySelector('img'));
  }
}

let renovada = 0;
function renueva() {
  renovada = Date.now();
  for (const c of CAMARAS) {
    if (c.rs) renuevaPanoramica(c);
    else {
      const img = $(idCam(c)).querySelector('img');
      const u = urlFija(c);
      // Las que aún no se han cargado (fuera de pantalla) cambian de dirección
      // sin descargar nada: «loading=lazy» ya las pedirá al llegar.
      if (img.complete && img.naturalWidth) cambia(img, u);
      else if (img.getAttribute('src') !== u) img.src = u;
    }
  }
}

/* --------------------------------------------------------------- ampliar */

function abre(id) {
  const c = CAMARAS.find(x => idCam(x) === id && !x.rs);
  if (!c) return;
  const dlg = $('wcDlg'), cuerpo = $('wcDlgCuerpo');
  const sector = SECTORES.find(s => s.id === c.sector).nombre;
  $('wcDlgTit').textContent = `${c.nombre} (${sector})`;
  cuerpo.innerHTML = `<img class="wc-dlg__img" alt="${esc(`Webcam ${c.nombre}, sector ${sector}`)}" src="${urlFija(c)}">`;
  dlg.showModal();
}

function cierra() {
  const dlg = $('wcDlg');
  if (dlg.open) dlg.close();
}

/** Sin permiso para las imágenes: qué cámaras hay y dónde verlas. */
function pintaLista() {
  const pags = PAGINAS();
  const porque = EST.motivo || `COTA no enseña aquí las imágenes: ${EST.quien || `${EST.nombre} pide`} autorización ${EST.permiso || 'escrita'} para usarlas.`;
  $('wcLista').innerHTML = `<p class="wc-permiso">${porque} Se ven en directo en ${pags.length > 1 ? 'sus páginas' : 'su página'}.
      ${pags.map(p => `<a class="wc-boton" href="${p.url}" target="_blank" rel="noopener">Ver las webcams de ${p.nombre}</a>`).join(' ')}</p>
    <div class="wc-nombres">${SECTORES.filter(s => CAMARAS.some(c => c.sector === s.id)).map(s => `<section id="${s.id}" aria-labelledby="wc-t-${s.id}">
      <h2 class="wc-sector__tit" id="wc-t-${s.id}">${s.nombre}</h2>
      <ul>${CAMARAS.filter(c => c.sector === s.id).map(c => `<li>${esc(c.nombre)}</li>`).join('')}</ul></section>`).join('')}</div>`;
  $('wcSectores').hidden = true;
}

/** Los textos de la página, que nacen con los de Baqueira. */
function textos() {
  document.title = `COTA: Webcams de ${EST.nombre}`;
  document.querySelector('.wc .mu-cap__kick').textContent = EST.nombre;
  $('wcEntrada').textContent = `Las ${CAMARAS.length} cámaras de la estación, por sector.`;
  const pags = PAGINAS().map(p => `<a href="${p.url}" rel="noopener" target="_blank">${p.nombre}</a>`);
  document.querySelector('.wc-fuente').innerHTML = `${EST.imagenes ? 'Imágenes' : 'Lista de cámaras'} de ${pags.join(' y ')}${EST.imagenes ? ', que es su autora' : ''}.`;
  document.querySelector('.mu-pie p').textContent = `Webcams: ${EST.nombre}.`;
}

function inicia() {
  if (EST.nombre) textos();
  if (!EST.imagenes) { pintaLista(); return; }
  pinta();
  renueva();
  // Con «webcams.html#beret» el navegador busca el ancla antes de que exista.
  const ancla = SECTORES.find(s => `#${s.id}` === location.hash);
  if (ancla) {
    history.scrollRestoration = 'manual';
    $(ancla.id).scrollIntoView({ behavior: 'instant' });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-abre]');
    if (b) abre(b.dataset.abre);
  });
  const dlg = $('wcDlg');
  $('wcDlgCerrar').addEventListener('click', cierra);
  // Pulsar fuera de la ventana (en el fondo) la cierra.
  dlg.addEventListener('click', e => { if (e.target === dlg) cierra(); });
  // Al cerrar se vacía: la foto grande no se queda en memoria.
  dlg.addEventListener('close', () => { $('wcDlgCuerpo').innerHTML = ''; });
  setInterval(() => { if (document.visibilityState === 'visible') renueva(); }, CADA_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - renovada > CADA_MS) renueva();
  });
}

if (typeof document !== 'undefined' && document.getElementById('wcLista')) inicia();
