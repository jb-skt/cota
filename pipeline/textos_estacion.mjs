// COTA: el texto propio de cada estación (la guía por sectores y la previsión
// escrita) que `paginas_estacion.mjs` deja dentro del HTML.
//
// Por qué: la web la pinta JavaScript, y el HTML que se publicaba traía unas
// 67 palabras, casi iguales en todas las estaciones. AdSense la rechazó el
// 2026-12-16 por «Contenido de poco valor» (docs/PUBLICIDAD.md).
//
// Reglas:
// - El texto está escrito a mano, estación por estación. Las cifras (cotas,
//   pistas, orientación) salen de web/datos/, así no se quedan viejas.
// - Lo que el texto afirma de una ladera sin cifra va también en `afirma` y lo
//   comprueba tests/textos_estacion.test.mjs contra los datos.
// - docs/GUIA_EDITORIAL.md: sin «·», sin lemas, cada cifra con su unidad.
// - Los accesos se comprobaron el 2026-12-21 (Turespaña, sierranevada.es,
//   grandvalira.com). COTA no sabe el estado de las carreteras, y se dice.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const RUMBO = { N: 'norte', NE: 'nordeste', E: 'este', SE: 'sudeste', S: 'sur', SO: 'sudoeste', O: 'oeste', NO: 'noroeste' };
const COLOR = { novice: 'facil', easy: 'facil', intermediate: 'roja', advanced: 'negra', expert: 'negra' };

export const escapa = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const m = n => `${miles(n)} m`;
const grados = t => `${Math.round(t) < 0 ? '−' : ''}${Math.abs(Math.round(t))}`;
/** «−11 a −4 °C», sin partirse entre dos líneas. */
const rango = v => `${grados(Math.min(...v))} a ${grados(Math.max(...v))} °C`.replace(/ /g, '\u00a0');
const decimal = n => String(Math.round(n * 10) / 10).replace('.', ',');

/** «Telesilla El Molino · base» → «base del telesilla El Molino»;
 *  «TC Baqueira I · base» → «base de la telecabina Baqueira I». */
function lugar(ref) {
  const [remonte, punto] = ref.split(' · ');
  const nombre = remonte.replace(/^(Telesilla|Telesquí|Telecabina)\b/, t => t.toLowerCase()).replace(/^TC\d* /, 'telecabina ')
    .replace(/^TS[DF]?\d* /, 'telesilla ').replace(/^T[QK]\d* /, 'telesquí ');
  return `${punto} ${/^telecabina/.test(nombre) ? 'de la' : 'del'} ${nombre}`;
}

/** Lo que se sabe de cada sector: sus tres cotas (panorama.json) y sus pistas
 *  con nombre, de qué color son y hacia dónde miran, por metros de pista
 *  (pistas_sol.json: OpenStreetMap sobre el MDT05 del IGN). */
export function datosDeSectores(carpeta, nombres) {
  const lee = f => JSON.parse(readFileSync(join(carpeta, f), 'utf8'));
  const cotas = Object.fromEntries(lee('panorama.json').sectores.map(s => [s.id, s.cotas]));
  const pistas = lee('pistas_sol.json').pistas;
  const s = {};
  for (const [id, nombre] of Object.entries(nombres)) {
    const c = cotas[id], suyas = pistas.filter(p => p.sector === id);
    if (!c || !suyas.length) throw new Error(`${carpeta}: el sector ${id} no tiene cotas o pistas`);
    const metros = {}, color = { facil: 0, roja: 0, negra: 0 };
    let total = 0;
    for (const p of suyas) {
      const r = RUMBOS[Math.round(p.orientacion / 45) % 8];
      metros[r] = (metros[r] || 0) + p.largo_m;
      total += p.largo_m;
      if (COLOR[p.dificultad]) color[COLOR[p.dificultad]] += 1;
    }
    s[id] = {
      nombre, alta: c.alta.m, media: c.media.m, baja: c.baja.m,
      refAlta: lugar(c.alta.ref), refBaja: lugar(c.baja.ref),
      pistas: suyas.length, ...color,
      rumbos: Object.entries(metros).map(([r, x]) => ({ r, pct: Math.round(100 * x / total) })).sort((a, b) => b.pct - a.pct),
    };
  }
  const v = Object.values(s);
  const techo = v.reduce((a, b) => (b.alta > a.alta ? b : a)), suelo = v.reduce((a, b) => (b.baja < a.baja ? b : a));
  return { s, techo, suelo, desnivel: techo.alta - suelo.baja };
}

const pct = (x, r) => x.rumbos.find(q => q.r === r)?.pct || 0;
/** Diferencia de temperatura entre base y cima con el descenso medio de la
 *  atmósfera estándar (6,5 °C por cada 1.000 m). */
const salto = d => Math.round(d.desnivel * 6.5 / 1000);

const TEXTOS = {
  'baqueira-beret': {
    titulo: 'Baqueira Beret, sector a sector',
    afirma: [['baqueira', 'NO', 45], ['baciver', 'SO', 40]],
    entrada: d => [
      `Baqueira Beret está en la Val d’Aran, en el Pirineo de Lleida, y se extiende hasta el puerto de la Bonaigua. COTA la divide en cuatro sectores y calcula la previsión a tres alturas en cada uno. El punto más bajo es la ${d.suelo.refBaja}, a ${m(d.suelo.baja)}; el más alto, la ${d.techo.refAlta}, a ${m(d.techo.alta)}.`,
      `Entre esos dos puntos hay ${m(d.desnivel)} de desnivel. Con el descenso medio de la atmósfera son unos ${salto(d)} °C de diferencia, suficiente para que llueva en Baqueira 1500 mientras nieva en Baciver. Por eso una sola temperatura para toda la estación dice poco.`,
    ],
    sectores: {
      baqueira: x => `Tiene el mayor desnivel de los cuatro, de ${m(x.baja)} a ${m(x.alta)}. El ${pct(x, 'NO')} % de los metros de pista mira al noroeste y el ${pct(x, 'O')} % al oeste, así que en invierno el sol llega tarde. Su base es el punto más bajo de la estación y el primero donde la nieve pasa a lluvia cuando sube la cota de nieve.`,
      beret: x => `El Pla de Beret ya está a ${m(x.baja)}. Hay pistas a los dos lados: las que miran al sudeste (${pct(x, 'SE')} %) tienen sol por la mañana, y las del oeste y el noroeste (${pct(x, 'O') + pct(x, 'NO')} %), por la tarde. De sus ${x.pistas} pistas con nombre, ${x.facil} son verdes o azules.`,
      baciver: x => `Es el sector más alto: llega a ${m(x.alta)}. También es el que más mira al sudoeste (${pct(x, 'SO')} % de los metros de pista). En un día despejado la nieve se ablanda allí desde el mediodía y se rehiela por la noche, aunque la temperatura del aire sea baja.`,
      bonaigua: x => `Queda junto al puerto, en el lado del Pallars Sobirà, entre ${m(x.baja)} y ${m(x.alta)}. Sus laderas miran a casi todas las direcciones y concentra más pistas negras que ningún otro sector: ${x.negra} de ${x.pistas}.`,
    },
    mirar: () => [
      'El viento decide muchos días en las partes altas. Los modelos suavizan las crestas: entre octubre y diciembre de 2026, la previsión de COTA dio en la estación meteorológica de la Bonaigua 5,7 km/h menos de viento que el medido, de media. En las llegadas de los remontes más expuestos conviene contar con más viento del previsto.',
      'La nieve acumulada que enseña COTA la mide el sensor del Servei Meteorològic de Catalunya en la Bonaigua. Es un punto, no la media de la estación.',
    ],
    llegar: 'Se llega por la C-28, la carretera que une Vielha con Esterri d’Àneu por el puerto de la Bonaigua. El plan del día de COTA puede empezar en Baqueira 1500, Orri, Beret o la Bonaigua.',
  },

  'formigal-panticosa': {
    titulo: 'Formigal, valle a valle',
    afirma: [['sextas', 'NE', 50], ['sextas', 'N', 30], ['izas', 'E', 30], ['portalet', 'E', 30]],
    entrada: d => [
      `Formigal está en la cabecera del Valle de Tena, en Sallent de Gállego (Huesca), y llega casi hasta el Portalet, el paso a Francia. Se reparte en cuatro valles seguidos, y COTA da la previsión en tres alturas de cada uno, de ${m(d.suelo.baja)} a ${m(d.techo.alta)}.`,
      `Son ${m(d.desnivel)} entre el punto más bajo y el más alto, unos ${salto(d)} °C con el descenso medio de la atmósfera. Entre valles la altura cambia poco; lo que cambia es hacia dónde miran las laderas y cuánto sol reciben.`,
    ],
    sectores: {
      sextas: x => `Es la entrada más baja, a ${m(x.baja)}. Casi todas sus pistas miran al nordeste (${pct(x, 'NE')} %) o al norte (${pct(x, 'N')} %): reciben poco sol en invierno y conservan más tiempo la nieve fría. Como la base está baja, también es donde antes puede llover.`,
      izas: x => `Sube hasta ${m(x.alta)}, la llegada de remonte más alta de las que usa COTA en Formigal. Predominan las laderas al este (${pct(x, 'E')} %) y al norte (${pct(x, 'N')} %), con sol a primera hora. Tiene ${x.facil} pistas azules, ${x.roja} rojas y ${x.negra} negras con nombre.`,
      anayet: x => `Es un circo con pistas al este, al norte, al noroeste y al nordeste a partes parecidas, así que a casi cualquier hora hay alguna en sombra. De sus ${x.pistas} pistas con nombre, ${x.negra} son negras, más que en ningún otro valle de la estación.`,
      portalet: x => `Es el valle más cercano a la frontera. Mira al este (${pct(x, 'E')} %) y al sudeste (${pct(x, 'SE')} %): el sol le da desde que sale, y en primavera es de los primeros sitios donde se ablanda la nieve.`,
    },
    mirar: () => [
      'La nieve acumulada sale del parte de la estación, que da un mínimo y un máximo. COTA enseña la fecha del parte: con la estación cerrada puede tener varios días.',
      'El acierto de la previsión se mide en el Pirineo catalán, donde hay termómetros de montaña con datos abiertos. En el Valle de Tena el error puede ser otro.',
    ],
    llegar: 'Se llega por la A-136, que sube desde Biescas por Sallent de Gállego hasta el Portalet.',
  },

  'sierra-nevada': {
    titulo: 'Sierra Nevada, zona a zona',
    afirma: [['dilar', 'N', 65], ['laguna', 'O', 55], ['veleta', 'O', 65], ['parador', 'O', 50]],
    entrada: d => [
      `La estación de Sierra Nevada está en Granada, en la cara oeste del Veleta. Es la más alta de las que cubre COTA: sus puntos de previsión van de ${m(d.suelo.baja)}, en Pradollano, a ${m(d.techo.alta)}, la ${d.techo.refAlta}.`,
      `También es la que está más al sur. A mediodía del solsticio de invierno el sol sube allí unos cinco grados y medio más que en Baqueira. Con más sol, la diferencia entre una ladera al norte y otra al oeste se nota antes que en el Pirineo.`,
    ],
    sectores: {
      borreguiles: x => `Es la zona central, entre ${m(x.baja)} y ${m(x.alta)}, y la de los debutantes: ${x.facil} de sus ${x.pistas} pistas con nombre son verdes o azules. Las laderas miran al noroeste, al oeste y al norte.`,
      veleta: x => `Va de ${m(x.baja)} a ${m(x.alta)} y sus ${x.pistas} pistas con nombre son rojas. El ${pct(x, 'O')} % mira al oeste. A esa altura conviene mirar las rachas antes que la temperatura.`,
      laguna: x => `Llega a ${m(x.alta)}. Todas sus pistas con nombre son rojas y el ${pct(x, 'O')} % de los metros mira al oeste: el sol entra después del mediodía.`,
      dilar: x => `Es la zona que más mira al norte: el ${pct(x, 'N')} % de los metros de pista. Recibe menos sol que el resto y tiene ${x.negra} pistas negras, todas las que hay con ese color en la estación según OpenStreetMap.`,
      parador: x => `Son las bajadas a Pradollano, de ${m(x.alta)} a ${m(x.baja)}, orientadas al oeste (${pct(x, 'O')} %) y al noroeste (${pct(x, 'NO')} %). Es la parte más baja y la primera donde la nieve se ablanda cuando sube la temperatura por la tarde.`,
    },
    mirar: () => [
      'Desde diciembre de 2026 COTA compara su previsión con dos estaciones de la AEMET en la sierra, a 2.856 m y 3.092 m. Todavía son pocos días para dar una cifra de acierto.',
      'Para Sierra Nevada no hay un boletín oficial de peligro de aludes. Que COTA no enseñe ninguno no quiere decir que no haya peligro.',
    ],
    llegar: 'Se sube desde Granada por la A-395, unos 31 km hasta Pradollano.',
  },

  grandvalira: {
    titulo: 'Grandvalira, sector a sector',
    afirma: [['pas', 'NE', 55], ['soldeu', 'N', 45], ['tarter', 'NO', 40], ['encamp', 'E', 40]],
    entrada: d => [
      `Grandvalira ocupa el nordeste de Andorra, entre las parroquias de Encamp y Canillo, y llega hasta la frontera francesa en el Pas de la Casa. COTA la divide en seis sectores.`,
      `El punto de previsión más bajo es la ${d.suelo.refBaja}, en Encamp, a ${m(d.suelo.baja)}, y el más alto la ${d.techo.refAlta}, a ${m(d.techo.alta)}. Los ${m(d.desnivel)} que los separan son el mayor desnivel de las estaciones que cubre COTA: unos ${salto(d)} °C de diferencia con el descenso medio de la atmósfera.`,
    ],
    sectores: {
      pas: x => `Empieza ya a ${m(x.baja)}, al pie de la frontera. El ${pct(x, 'NE')} % de los metros de pista mira al nordeste y el ${pct(x, 'E')} % al este: sol a primera hora y sombra por la tarde.`,
      'grau-roig': x => `Tiene la llegada más alta, a ${m(x.alta)}, y laderas a los dos lados del valle: al noroeste (${pct(x, 'NO')} %), al este (${pct(x, 'E')} %) y al oeste (${pct(x, 'O')} %). Cambiando de lado se puede buscar sol o sombra durante buena parte del día.`,
      soldeu: x => `Es el sector con más pistas con nombre, ${x.pistas}, contando Peretol. La mitad de los metros miran al norte (${pct(x, 'N')} %), con el pueblo abajo, a ${m(x.baja)}.`,
      tarter: x => `Baja hasta ${m(x.baja)} por laderas al noroeste (${pct(x, 'NO')} %) y al norte (${pct(x, 'N')} %). La nieve se conserva bien por la sombra, pero la base es baja y es donde antes aparece la lluvia.`,
      canillo: x => `Está al otro extremo, por encima del pueblo, de ${m(x.baja)} a ${m(x.alta)}. Tiene ${x.facil} pistas verdes o azules de ${x.pistas} y mira sobre todo al noroeste y al oeste.`,
      encamp: x => `El Funicamp sube desde el pueblo, a ${m(x.baja)}, hasta ${m(x.alta)}. Se usa sobre todo como acceso: sólo tiene ${x.pistas} pistas con nombre, y miran al este y al sudeste, con sol desde la mañana.`,
    },
    mirar: () => [
      'Con tanta diferencia de altura, mira la cota de nieve antes de elegir por dónde entrar. En un temporal templado puede llover en Encamp y nevar en el Pas de la Casa a la misma hora.',
      'COTA no tiene todavía un dato de nieve acumulada de Grandvalira y lo dice como «sin dato». El parte está en la web de la estación.',
    ],
    llegar: 'Desde España se entra por la Seu d’Urgell, a unos 30 km de Encamp. Desde Francia, por la N-22 hasta el Pas de la Casa.',
  },

  cerler: {
    titulo: 'Cerler, sector a sector',
    afirma: [['cerler', 'N', 40], ['cerler', 'NO', 40], ['gallinero', 'N', 50], ['ampriu', 'NE', 30]],
    entrada: d => [
      `Cerler está en el Valle de Benasque (Huesca), al lado del macizo de la Maladeta. COTA la divide en tres sectores: el que sube desde el pueblo, el de Cogulla y Gallinero, y el del Ampriu con Castanesa.`,
      `La previsión va de ${m(d.suelo.baja)}, en la ${d.suelo.refBaja}, a ${m(d.techo.alta)}, en la ${d.techo.refAlta}. Son ${m(d.desnivel)} de desnivel, unos ${salto(d)} °C con el descenso medio de la atmósfera.`,
    ],
    sectores: {
      cerler: x => `Es la parte baja, de ${m(x.baja)} a ${m(x.alta)}, con ${x.facil} pistas verdes o azules de ${x.pistas}. Mira al norte (${pct(x, 'N')} %) y al noroeste (${pct(x, 'NO')} %), lo que ayuda a conservar la nieve a una altura en la que la lluvia es más frecuente.`,
      gallinero: x => `Llega a ${m(x.alta)}, lo más alto de la estación. Más de la mitad de los metros de pista miran al norte (${pct(x, 'N')} %) y otra parte al nordeste (${pct(x, 'NE')} %). Reúne ${x.negra} pistas negras, más que los otros dos sectores juntos.`,
      ampriu: x => `Tiene acceso propio por carretera y la base ya está a ${m(x.baja)}. Las laderas se reparten entre el nordeste (${pct(x, 'NE')} %), el noroeste (${pct(x, 'NO')} %) y el este (${pct(x, 'E')} %). Aquí empieza también la ampliación de Castanesa.`,
    },
    mirar: () => [
      'Si la cota de nieve queda entre 1.500 y 1.900 m, la diferencia entre salir del pueblo y salir del Ampriu puede ser lluvia o nieve. La previsión por cota sirve justo para eso.',
      'La nieve acumulada es la del parte de la estación, con su fecha. El acierto de COTA se mide en el Pirineo catalán y en Benasque puede ser otro.',
    ],
    llegar: 'Se llega a Benasque por la A-139 y desde allí hay unos 6 km de carretera de montaña hasta Cerler. La carretera sigue hasta el aparcamiento del Ampriu.',
  },

  'astun-candanchu': {
    titulo: 'Astún y Candanchú, sector a sector',
    afirma: [['tobazo', 'N', 65], ['raca', 'N', 45], ['sarrios', 'SO', 25], ['sarrios', 'NO', 25]],
    entrada: d => [
      `Astún y Candanchú son dos estaciones vecinas en la cabecera del Valle del Aragón (Huesca), junto al puerto de Somport. Comparten forfait y las une un autobús, pero ningún remonte: hay que contar el traslado si se quiere esquiar en las dos el mismo día.`,
      `COTA las trata juntas, con dos sectores en cada una, de ${m(d.suelo.baja)} a ${m(d.techo.alta)}. Son ${m(d.desnivel)} de desnivel, unos ${salto(d)} °C con el descenso medio de la atmósfera.`,
    ],
    sectores: {
      tuca: x => `Es la parte alta de Candanchú, hasta ${m(x.alta)}, y también donde están sus zonas de debutantes: ${x.facil} de sus ${x.pistas} pistas con nombre son verdes o azules. Las laderas van del norte al este.`,
      tobazo: x => `Es el sector más bajo de los cuatro, de ${m(x.baja)} a ${m(x.alta)}, y el más sombrío: el ${pct(x, 'N')} % de los metros de pista mira al norte. La sombra conserva la nieve, pero no evita la lluvia cuando la cota de nieve sube.`,
      raca: x => `En Astún, llega a ${m(x.alta)}, el punto más alto de las dos estaciones. El ${pct(x, 'N')} % mira al norte y el ${pct(x, 'NO')} % al noroeste. La mitad de sus ${x.pistas} pistas con nombre son rojas.`,
      sarrios: x => `También en Astún, combina laderas al noroeste (${pct(x, 'NO')} %) y al sudoeste (${pct(x, 'SO')} %). En un día de sol, a primera hora puede haber nieve dura en unas y a mediodía nieve blanda en las otras. Tiene ${x.negra} pistas negras.`,
    },
    mirar: () => [
      'El Somport está abierto a los frentes que llegan del Atlántico. Cuando el temporal entra templado, la cota de nieve decide más que los centímetros previstos.',
      'El acierto de la previsión se mide en el Pirineo catalán. En el Valle del Aragón el error puede ser otro.',
    ],
    llegar: 'Se sube desde Jaca por la N-330, en dirección a Somport. Primero se encuentra Candanchú; Astún queda a 33 km de Jaca, por su propio desvío.',
  },
};

export const idsConTexto = Object.keys(TEXTOS);
export const afirmaciones = id => TEXTOS[id].afirma;

const nombreSector = x => x.nombre.replace(' · ', ' y ');
const may = t => t[0].toUpperCase() + t.slice(1);

function tablaSectores(d) {
  const filas = Object.values(d.s).map(x => `
        <tr><th scope="row">${escapa(nombreSector(x))}</th><td>${m(x.baja)}</td><td>${m(x.media)}</td><td>${m(x.alta)}</td><td>${x.pistas}</td><td>${may(x.rumbos.slice(0, 2).map(q => `${RUMBO[q.r]} (${q.pct} %)`).join(', '))}</td></tr>`).join('');
  return `<div class="mu-guia__tabla"><table class="mu-legal__tabla">
      <caption>Alturas con previsión, pistas con nombre y orientación de las laderas</caption>
      <thead><tr><th scope="col">Sector</th><th scope="col">Base</th><th scope="col">Media</th><th scope="col">Alta</th><th scope="col">Pistas</th><th scope="col">Miran sobre todo al</th></tr></thead>
      <tbody>${filas}
      </tbody>
    </table></div>
    <p class="mu-guia__nota">Cada altura es una estación de remonte real, medida sobre el relieve del Instituto Geográfico Nacional (MDT05). Las pistas son las que tienen nombre en OpenStreetMap; la estación puede contarlas de otra manera. La orientación está pesada por metros de pista.</p>`;
}

const diaEnMadrid = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);
const diaLargo = iso => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${iso}T12:00:00Z`)).replace(',', '');
const horaMadrid = d => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(d);
/** Pasadas estas horas, la previsión escrita no se publica. */
const CADUCA_H = 24;

/** La previsión de los tres primeros días, escrita. Cadena vacía si no hay
 *  datos o son viejos: mejor nada que un tiempo pasado. */
export function previsionEscrita(prev, nombres, ahora = new Date()) {
  const hecha = new Date(prev?.generado_en);
  if (!(ahora - hecha < CADUCA_H * 3600e3)) return '';
  const hoy = diaEnMadrid(ahora);
  const dias = [...new Set(prev.horas.map(h => h.slice(0, 10)))].filter(x => x >= hoy).slice(0, 3);
  const bloques = [];
  for (const dia of dias) {
    const idx = prev.horas.flatMap((h, i) => (h.startsWith(dia) ? [i] : []));
    if (idx.length < 20) continue;                       // un día a medias no se resume
    const filas = [];
    for (const [id, nombre] of Object.entries(nombres)) {
      const c = prev.sectores[id]?.cotas;
      if (!c) continue;
      const serie = (cota, v) => idx.map(i => c[cota].series[v][i]).filter(x => x != null);
      const ta = serie('alta', 'temperatura'), tb = serie('baja', 'temperatura'), r = serie('alta', 'rachas'), n = serie('alta', 'nieve');
      if ([ta, tb, r, n].some(x => x.length < 20)) continue;
      const nieve = n.reduce((a, b) => a + b, 0);
      filas.push(`
        <tr><th scope="row">${escapa(nombre)}</th><td>${rango(ta)}</td><td>${rango(tb)}</td><td>${Math.round(Math.max(...r))} km/h</td><td>${nieve < 0.5 ? 'Nada' : `${nieve < 10 ? decimal(nieve) : Math.round(nieve)} cm`}</td></tr>`);
    }
    if (filas.length) bloques.push(`<div class="mu-guia__tabla"><table class="mu-legal__tabla">
      <caption>${may(diaLargo(dia))}</caption>
      <thead><tr><th scope="col">Sector</th><th scope="col">Arriba</th><th scope="col">En la base</th><th scope="col">Racha máxima arriba</th><th scope="col">Nieve nueva arriba</th></tr></thead>
      <tbody>${filas.join('')}
      </tbody>
    </table></div>`);
  }
  if (!bloques.length) return '';
  return `<h3>Previsión de los próximos días, por sector</h3>
    <p>Calculada por COTA el ${diaLargo(diaEnMadrid(hecha))} a las ${horaMadrid(hecha)}, hora peninsular. Cada día va de 0 a 24 h. La nieve nueva es una estimación a partir de la precipitación prevista (1 mm de agua, 1 cm de nieve).</p>
    ${bloques.join('\n    ')}`;
}

/** Todo lo que va dentro de `<section id="guia">` de la página. */
export function guiaEstacion(id, d, prevision, nombres, ahora) {
  const t = TEXTOS[id];
  if (!t) throw new Error(`${id}: falta su texto en pipeline/textos_estacion.mjs`);
  const p = x => `<p>${x}</p>`;
  const sectores = Object.entries(t.sectores).map(([k, f]) => {
    if (!d.s[k]) throw new Error(`${id}: el texto nombra un sector que no existe, ${k}`);
    return `<h4>${escapa(nombreSector(d.s[k]))}</h4>\n    ${p(f(d.s[k]))}`;
  }).join('\n    ');
  return `<header class="mu-cap">
      <p class="mu-cap__kick">La estación</p>
      <h2 class="mu-cap__tit" id="guiaTitulo">${t.titulo}</h2>
    </header>
    ${t.entrada(d).map(p).join('\n    ')}
    ${tablaSectores(d)}
    ${sectores}
    <h3>Qué mirar en la previsión</h3>
    ${t.mirar(d).map(p).join('\n    ')}
    ${previsionEscrita(prevision, nombres, ahora)}
    <h3>Cómo se llega</h3>
    ${p(`${t.llegar} COTA no sabe si la carretera está abierta ni si hacen falta cadenas: consúltalo antes de salir.`)}
    ${p('De dónde salen estos datos y cuánto aciertan, en <a href="como-funciona.html">Cómo funciona COTA</a>.')}`;
}

/** El acierto medido, para como-funciona.html, o '' si aún hay pocos días. */
export function aciertoEscrito(a) {
  if (!a?.suficiente_para_decidir) return '';
  const { temperatura: t, viento: v, precipitacion: l } = a.cota, n = x => String(x).replace('.', ',');
  const fecha = iso => `${diaLargo(iso).replace(/^\S+ /, '')} de ${iso.slice(0, 4)}`;
  return `<p>Del ${fecha(a.desde)} al ${fecha(a.hasta)}, en ${a.estaciones} estaciones meteorológicas del Pirineo catalán:</p>
    <ul>
      <li><b>Temperatura:</b> error medio de ${n(t.mae_c)} °C en ${miles(t.n)} comparaciones. El ${n(t.acierto_2c_pct)} % queda a menos de 2 °C de lo medido; con el mejor modelo por separado, el ${n(a.mejor_modelo_solo.acierto_2c_pct)} %.</li>
      <li><b>Viento:</b> acierta la categoría (calma, flojo, moderado, fuerte) el ${n(v.acierto_categoria_pct)} % de las veces, y el ${n(v.a_una_categoria_pct)} % se queda a una como mucho. Es lo que peor sale.</li>
      <li><b>Precipitación:</b> detecta el ${n(l.deteccion_pct)} % de los periodos de 3 horas con lluvia o nieve. Cuando anuncia precipitación, el ${n(l.falsa_alarma_pct)} % de las veces no cae.</li>
    </ul>`;
}
