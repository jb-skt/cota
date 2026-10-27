/* COTA · la pantalla «Hoy».
 *
 * Todo lo que se pinta alrededor del mapa: la tarjeta de estado (una frase y
 * cuatro datos), las etiquetas de sector sobre la montaña, la lista que lo
 * sustituye, la hoja del sector elegido (tres estados), la comparación de dos
 * sectores y la leyenda. Funciones puras de pintado: el estado manda en
 * main.js y aquí sólo se lee.
 *
 * Nada nuevo se calcula aquí: la valoración es la de siempre
 * (prevision.js → valoraCota, valoraSector, valoraEstacion, seEsquia) y el
 * tiempo, el de normaliza(). Se enseña el condicionante, nunca un veredicto: sin parte
 * no hay apertura ni espesor por sector con que desempatar, y no se inventa.
 */

import { valoraCota, valoraSector, valoraEstacion, motivosPrincipales, seEsquia, sueloDelDia,
         resumenDia, titular, diasDisponibles, partes, nombreDia, NIVELES, simbolo, DIA_ESQUI,
         factor, marcaFactor, IC } from './prevision.js';
import { iconoLineal, iconoSector, iconoCota, fraseCota, pintaPanel } from './ui.js';
import { datosDeCota, tablaProcedencia, evolucionViento, pildora } from './dato.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const miles = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// signo menos tipográfico, como en la métrica del libro (−6°)
const grados = t => (t == null ? '—' : `${Math.round(t)}°`.replace('-', '−'));
const may = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const enLista = ns => ns.reduce((t, n, k, a) => t + (k === 0 ? '' : k === a.length - 1 ? ' y ' : ', ') + n, '');
export const NOMBRE_COTA = { alta: 'Alta', media: 'Media', baja: 'Baja' };

/* ------------------------------------------------------------ el momento */

/** Cómo está la estación a la hora i: la valoración de cada sector, la de la
 *  estación, lo que más condiciona y el próximo cambio dentro del día. */
export function momento(doc, pano, normaliza, { i, iAhora }) {
  const p = partes(doc.horas[i]);
  const hoy = partes(doc.horas[iAhora]).fecha;
  const estado = normaliza(doc, i);
  const suelo = sueloDelDia(doc, p.fecha, iAhora, normaliza);
  const fuera = p.hora < DIA_ESQUI.desde || p.hora > DIA_ESQUI.hasta;
  const secs = pano.sectores.filter(s => estado.sectores[s.id])
    .map(s => ({ s, v: seEsquia(valoraSector(estado.sectores[s.id]), suelo) }));
  const est = seEsquia(valoraEstacion(estado), suelo);
  const mejor = Math.min(...secs.map(x => x.v.nivel));
  const iguales = secs.every(x => x.v.nivel === mejor);
  const motivo = motivosPrincipales(secs.map(x => x.v.motivo));
  const cuando = i === iAhora ? 'ahora'
    : p.fecha === hoy ? `hoy a las ${p.hora} h` : `${nombreDia(p.fecha, hoy).largo} a las ${p.hora} h`;

  // Próximo cambio de la valoración de la estación, de aquí al cierre.
  let cambio = null;
  if (!fuera && suelo.estado !== 'sin_nieve') {
    for (let j = i + 1; j < doc.horas.length; j++) {
      const q = partes(doc.horas[j]);
      if (q.fecha !== p.fecha || q.hora > DIA_ESQUI.hasta) break;
      const v = seEsquia(valoraEstacion(normaliza(doc, j)), suelo);
      if (v.nivel !== est.nivel) {
        cambio = { i: j, hora: q.hora, empeora: v.nivel > est.nivel, motivo: v.nivel > est.nivel ? v.motivo : est.motivo };
        break;
      }
    }
  }
  return { p, hoy, i, iAhora, estado, suelo, fuera, secs, est, mejor, iguales, motivo, cuando, cambio };
}

/** Dónde pesa el condicionante de un sector: en la cota alta, en la media
 *  o en las dos (las que se esquían). */
function dondeSector(sec, motivo) {
  const a = valoraCota(sec.cotas.alta).motivo === motivo, m = valoraCota(sec.cotas.media).motivo === motivo;
  return a && !m ? 'en cotas altas' : m && !a ? 'en cota media' : '';
}

/** La frase meteorológica: el condicionante principal, dónde y desde
 *  cuándo. Sin veredictos: lo que hay, no si «se esquía». */
function frase(m, doc, normaliza) {
  const C = may(m.cuando);
  if (m.suelo.estado === 'sin_nieve') return `${C}, sin nieve acumulada: el sensor de Bonaigua marca menos de 10 cm.`;
  if (m.fuera) {
    // De noche lo útil es el próximo día de esquí, con la frase de «El día».
    const dias = diasDisponibles(doc, m.iAhora);
    const d = dias.find(x => x.fecha >= m.p.fecha && !(x.fecha === m.p.fecha && m.p.hora > DIA_ESQUI.hasta)) || dias[0];
    const r = d && resumenDia(doc, d.fecha, m.iAhora, normaliza);
    const t = r ? titular(r, d, sueloDelDia(doc, d.fecha, m.iAhora, normaliza)) : '';
    return `Fuera del horario de las pistas (9–17 h).${t ? ` ${t}` : ''}`;
  }
  if (m.suelo.estado === 'poca') return `${C}, poca nieve acumulada: menos de 30 cm en el sensor de Bonaigua.`;
  const con = m.secs.filter(x => x.v.motivo && x.v.nivel > 0);
  const despues = m.cambio?.empeora && m.cambio.motivo
    ? ` A partir de las ${m.cambio.hora} h, ${m.cambio.motivo}.` : '';
  if (!con.length) return `${C}, sin viento, niebla ni precipitación que condicionen en las cotas que se esquían.${despues}`;
  // El condicionante que afecta a más sectores, y dónde.
  const principal = motivosPrincipales(con.map(x => x.v.motivo)) || con[0].v.motivo;
  const afectados = con.filter(x => principal.includes(x.v.motivo) || x.v.motivo.includes(principal.split(' y ')[0]));
  const lugares = afectados.length === m.secs.length ? 'en toda la estación'
    : `en ${enLista(afectados.map(x => x.s.nombre))}`;
  const cota = afectados.length ? dondeSector(m.estado.sectores[afectados[0].s.id], afectados[0].v.motivo) : '';
  return `${may(principal)}${cota ? ` ${cota}` : ''} ${lugares} ${m.cuando === 'ahora' ? 'ahora' : m.cuando}.${despues}`;
}

/* ------------------------------------------------------------ la tarjeta */

/** «Condiciones de hoy»: una frase meteorológica, el condicionante de cada
 *  sector y el próximo cambio, con la hora y la naturaleza del dato. Sin
 *  semáforos ni notas de calidad.
 *  op: { iAhora, i (-1 con un escenario), haceCuanto, simulado } */
export function pintaTarjeta(cont, doc, pano, normaliza, op) {
  const cab = '<p class="mu-tj__kick"><span class="mu-tj__nom">Condiciones de hoy</span></p>';
  if (op.simulado) {
    cont.innerHTML = `${cab}<p class="mu-tj__nada"><span class="mu-natur mu-natur--sim">Simulado</span>
      El mapa enseña un escenario inventado. Las condiciones de hoy sólo se calculan con la previsión real.</p>`;
    return null;
  }
  if (!doc) {
    cont.innerHTML = `${cab}<p class="mu-tj__nada"><span class="mu-natur mu-natur--sd">Sin datos</span>
      Sin previsión disponible${op.error ? ` (${esc(op.error)})` : ''}: no hay condiciones que enseñar.</p>`;
    return null;
  }
  const m = momento(doc, pano, normaliza, op);
  // Previsión caducada (más de 36 h): no se saca ninguna conclusión de ella.
  const caduca = (op.viejo ?? 0) > 36;
  const cambioTxt = m.fuera || caduca ? null
    : !m.cambio ? 'Sin cambios hasta las 17 h'
    : `${m.cambio.hora} h: ${m.cambio.empeora ? (m.cambio.motivo || 'más condicionantes') : `${m.cambio.motivo ? `deja de haber ${m.cambio.motivo}` : 'menos condicionantes'}`}`;
  const hora = `${m.i === m.iAhora ? 'Ahora' : may(m.cuando)}, ${String(m.p.hora).padStart(2, '0')}:00`;
  const secs = caduca ? '' : `<ul class="mu-tj__secs" aria-label="Condicionante por sector">${m.secs.map(({ s, v }) => {
    const f = factor(v), donde = v.motivo ? dondeSector(m.estado.sectores[s.id], v.motivo) : '';
    return `<li><button type="button" data-sector="${s.id}" aria-controls="hojaSector"
      aria-label="${esc(`${s.nombre}: ${f.texto.toLowerCase()}${donde ? ` ${donde}` : ''}. Ver el sector`)}">
      <b translate="no">${esc(s.nombre)}</b><span>${marcaFactor(v)}${esc(f.texto)}${donde ? ` <small>${esc(donde)}</small>` : ''}</span></button></li>`;
  }).join('')}</ul>`;
  cont.innerHTML = `${cab}
    <p class="mu-tj__frase" id="tjFrase">${esc(caduca ? `Previsión de ${op.haceCuanto}: demasiado vieja para describir las condiciones de hoy.` : m.est.nivel === 3 ? `${may(m.cuando)} no hay datos suficientes: ${m.est.motivo}.` : frase(m, doc, normaliza))}</p>
    ${secs}
    ${cambioTxt ? `<p class="mu-tj__cambio"><span>Próximo cambio</span> ${esc(cambioTxt)}</p>` : ''}
    <p class="mu-tj__pie"><span class="mu-natur mu-natur--prev">Previsto</span>
      <span>${esc(hora)} · modelo ${esc(op.haceCuanto)}${(op.viejo ?? 0) > 9 ? ' · puede estar desactualizada' : ''}${m.suelo.estado === 'sin_datos' ? ' · sin datos del sensor de nieve' : ''} · no es el parte de pistas</span>
      <button type="button" class="mu-tj__btn" data-accion="comparar">Comparar sectores</button></p>`;
  return m;
}

/* -------------------------------------------------- etiquetas sobre mapa */

/** Una etiqueta por sector sobre la montaña, en el punto de la cota elegida:
 *  nombre, condicionante (icono; la palabra, en su etiqueta) y temperatura. Son botones:
 *  abren el sector. Se usan donde los resúmenes del cielo no caben. */
export function pintaEtiquetas(cont, pano, estado, nivel, sel, suelo) {
  cont.innerHTML = pano.sectores.map(s => {
    const sec = estado.sectores[s.id], c = sec?.cotas[nivel], pt = s.cotas?.[nivel]?.p;
    if (!c || !pt) return '';
    const v = seEsquia(valoraCota(c), suelo);
    return `<button type="button" class="mu-etq${sel === s.id ? ' is-sel' : ''}" data-sector="${s.id}"
      style="left:${(pt[0] / pano.ancho * 100).toFixed(2)}%;top:${Math.max(16, pt[1] / pano.alto * 100).toFixed(2)}%"
      aria-pressed="${sel === s.id}" aria-label="${esc(`${s.nombre}, cota ${nivel} (${miles(c.m)} m): ${factor(v).texto.toLowerCase()}, ${grados(c.temperatura)}`)}">
      <b translate="no">${esc(s.nombre)}</b>${marcaFactor(v)}<span>${grados(c.temperatura)}</span></button>`;
  }).join('');
  separa(cont);
}

/** Los sectores están cerca en pantalla: se mide cada etiqueta y se
 *  separan en horizontal lo justo para no pisarse, sin salirse de la
 *  escena. Primero se mide todo y luego se escribe. */
function separa(cont) {
  const W = cont.clientWidth;
  if (!W) return;
  const et = [...cont.children].map(el => ({ el, x: parseFloat(el.style.left) / 100 * W, w: el.offsetWidth + 6 }))
    .sort((a, b) => a.x - b.x);
  // Si no caben en una fila, se alternan dos alturas (la segunda, debajo).
  const dos = et.reduce((a, e) => a + e.w, 0) > W;
  et.forEach((e, k) => { e.fila = dos ? k % 2 : 0; });
  for (const fila of [0, 1]) {
    const f = et.filter(e => e.fila === fila);
    for (let k = 0; k < 6; k++) {
      for (let i = 1; i < f.length; i++) {
        const falta = (f[i - 1].w + f[i].w) / 2 - (f[i].x - f[i - 1].x);
        if (falta > 0) { f[i - 1].x -= falta / 2; f[i].x += falta / 2; }
      }
      for (const e of f) e.x = Math.max(e.w / 2, Math.min(W - e.w / 2, e.x));
    }
  }
  // En dos filas, todas a la misma altura (la de la cima más alta en
  // pantalla) para que las filas no se crucen.
  const arriba = dos ? Math.min(...et.map(e => parseFloat(e.el.style.top))) : null;
  for (const e of et) {
    e.el.style.left = `${(e.x / W * 100).toFixed(2)}%`;
    if (dos) e.el.style.top = `${arriba}%`;
    e.el.style.marginTop = e.fila ? '48px' : '';
  }
}

/* -------------------------------------------------------------- la lista */

/** La alternativa al mapa: los cuatro sectores en una tabla, a la hora y
 *  la cota elegidas. Cada fila abre su sector. */
export function pintaLista(cont, pano, estado, nivel, sel, suelo, luz) {
  const filas = pano.sectores.map(s => {
    const c = estado.sectores[s.id]?.cotas[nivel];
    if (!c) return '';
    const v = seEsquia(valoraCota(c), suelo);
    return `<tr${sel === s.id ? ' class="is-sel"' : ''}>
      <th scope="row"><button type="button" class="mu-listasec__sec" data-sector="${s.id}" aria-pressed="${sel === s.id}">
        <b translate="no">${esc(s.nombre)}</b><small>${miles(c.m)} m</small></button></th>
      <td>${marcaFactor(v)} ${esc(factor(v).texto)}</td>
      <td>${iconoLineal(iconoCota(c, luz.esNoche), 20)} ${esc(may(fraseCota(c, luz.esNoche)))}</td>
      <td>${grados(c.temperatura)}</td>
      <td>${esc(c.viento_cat.texto)}<small>${Math.round(c.viento ?? 0)} km/h</small></td>
      <td>${esc(c.visibilidadCat.texto)}</td></tr>`;
  }).join('');
  cont.innerHTML = `<table class="mu-listasec__tab">
    <caption><b>El tiempo cambia con la cota</b> Viento, visibilidad y nieve en cada zona de la estación: cota ${esc(nivel)}, a la hora del mapa. Previsión COTA, no el parte de pistas.</caption>
    <thead><tr><th scope="col">Sector</th><th scope="col">Condicionante</th><th scope="col">Cielo</th>
      <th scope="col">Temp.</th><th scope="col">Viento</th><th scope="col">Visibilidad</th></tr></thead>
    <tbody>${filas}</tbody></table>`;
}

/* -------------------------------------------------------- hoja del sector */

/** La nieve de un sector: la acumulada medida es de un punto (XEMA
 *  Bonaigua) y vale para toda la estación; el estado por sector es estimado. */
function nieveTexto(suelo, op) {
  const acum = suelo.cm == null ? 'Sin datos del sensor de nieve (Bonaigua)' : `${suelo.cm} cm de nieve acumulada (sensor de Bonaigua, mediana de 12 h)`;
  const est = op?.estadoNieve ? ` · ${may(op.estadoNieve)}${op.estadoNieveOrigen === 'estimado' ? ' (estimado)' : ''}` : '';
  return acum + est;
}

/** Viento: sostenido, rachas, dirección y evolución, y qué supone. La
 *  dificultad es meteorológica: cerrar un remonte lo decide la estación, y
 *  COTA no tiene su parte. */
function bloqueViento(c, evo, d) {
  const w = c.viento_cat, r = Math.round(c.rachas ?? 0);
  const lee = !w.esquiable ? `${w.texto}: con rachas de ${r} km/h el viento hace difícil esquiar en esta cota.`
    : w.id === 'fuerte' ? `Viento fuerte (rachas de ${r} km/h): incómodo, más frío y peor en crestas y remontes expuestos.`
    : w.id === 'moderado' ? `Viento notable (rachas de ${r} km/h): se nota en los tramos expuestos.`
    : 'Poco viento: no condiciona.';
  const tend = evo.length > 2 && evo[0].rachas != null && evo.at(-1).rachas != null
    ? (evo.at(-1).rachas - evo[0].rachas >= 10 ? 'sube' : evo[0].rachas - evo.at(-1).rachas >= 10 ? 'baja' : 'se mantiene') : null;
  return `<h3 class="mu-hs__sub">Viento ${pildora(d.tipo)}</h3>
    <dl class="mu-hs__mini">
      <div><dt>Sostenido</dt><dd>${c.viento == null ? 'Sin datos' : `${Math.round(c.viento)} km/h`}</dd></div>
      <div><dt>Rachas</dt><dd>${c.rachas == null ? 'Sin datos' : `${r} km/h`}</dd></div>
      <div><dt>Dirección</dt><dd>${esc(d.valor ?? 'Sin datos')}</dd></div>
      <div><dt>Próximas horas</dt><dd>${tend ? `Las rachas ${tend}` : 'Sin datos'}</dd></div>
    </dl>
    ${evo.length ? `<ol class="mu-hs__evo" aria-label="Rachas en las próximas horas">${evo.map(e =>
      `<li><span>${e.hora} h</span><b>${e.rachas == null ? '—' : Math.round(e.rachas)}</b><small>km/h</small></li>`).join('')}</ol>` : ''}
    <p class="mu-hs__lee">${esc(lee)}</p>
    <p class="mu-hs__nota">Es una dificultad meteorológica, no una decisión de cierre: cerrar o abrir un remonte sólo lo decide la estación, y COTA no tiene su parte.</p>`;
}

/** Visibilidad: la distancia si hay dato, qué supone, y si es niebla (la
 *  cota dentro de la nube), nubosidad (nubes por encima) o posible luz
 *  plana (cielo cubierto sin nube en la cota: inferencia, no medida). */
function bloqueVisibilidad(c, d) {
  const dist = c.visibilidad == null ? null : c.visibilidad;
  const lee = dist == null ? 'Sin dato de distancia: sólo se sabe la nubosidad.'
    : dist < 200 ? 'Menos de 200 m: se ve muy poco, cuesta orientarse.'
    : dist < 1000 ? 'Menos de 1 km: se pierde el relieve de lejos; mejor pistas con referencias (bosque, balizas).'
    : dist < 5000 ? 'Entre 1 y 5 km: se ve la pista y el entorno cercano.'
    : 'Más de 5 km: se ve bien.';
  const tipo = c.enNube ? 'Niebla: la cota está dentro de la nube'
    : (c.nubosidad ?? 0) >= 90 ? 'Cielo cubierto por encima: posible luz plana (sin sombras que marquen el relieve)'
    : (c.nubosidad ?? 0) >= 38 ? 'Nubes por encima, sin niebla en la cota'
    : 'Cielo poco nuboso o despejado';
  return `<h3 class="mu-hs__sub">Visibilidad ${pildora(d.tipo)}</h3>
    <dl class="mu-hs__mini">
      <div><dt>Distancia</dt><dd>${esc(d.valor ?? 'Sin datos')}</dd></div>
      <div><dt>Nubosidad</dt><dd>${c.nubosidad == null ? 'Sin datos' : `${Math.round(c.nubosidad)} %`}</dd></div>
    </dl>
    <p class="mu-hs__lee">${esc(lee)} ${esc(tipo)}.</p>
    ${(c.nubosidad ?? 0) >= 90 && !c.enNube ? `<p class="mu-hs__nota">${pildora('estimated')} La luz plana es una inferencia por la nubosidad: ningún modelo la da.</p>` : ''}`;
}

/** Nieve, separada: lo previsto, lo medido y lo convenido, cada uno con su
 *  unidad y su periodo. */
function bloqueNieve(datos) {
  const pick = n => datos.find(d => d.variable.startsWith(n));
  const filas = ['Nieve nueva prevista', 'Precipitación', 'Nieve caída', 'Nieve acumulada', 'Cota de nieve'].map(pick).filter(Boolean);
  return `<h3 class="mu-hs__sub">Nieve</h3>
    <dl class="mu-hs__nieve">${filas.map(d => `<div><dt>${esc(d.variable)} ${pildora(d.tipo)}</dt>
      <dd>${d.estado === 'ok' ? `<b>${esc(d.valor)} ${esc(d.unidad)}</b>` : '<b>Sin datos</b>'}<small>${esc(d.valido)} · ${esc(d.sector)}</small></dd></div>`).join('')}</dl>`;
}

/**
 * La hoja del sector elegido. Tres capas, una debajo de otra, que el CSS
 * enseña según el estado de la hoja:
 *   · .mu-hs__tira     (cerrada): nombre y estado en una línea,
 *   · .mu-hs__inter    (intermedia): valoración, viento, visibilidad, nieve,
 *                       temperatura y «Ver detalle»,
 *   · .mu-hs__exp      (expandida): evolución por horas, cotas, lectura de
 *                       cada variable, fuentes y comparar.
 * ctx: { doc, pano, estado, i, iAhora, sector, nivel, suelo, operativa, luz,
 *        normaliza, haceCuanto }
 */
let turnoDetalle = 0;

export function pintaHojaSector(cont, ctx) {
  const { doc, pano, estado, sector, nivel, suelo, operativa, luz } = ctx;
  const s = pano.sectores.find(x => x.id === sector) || pano.sectores[0];
  const sec = estado.sectores[s.id], c = sec.cotas[nivel];
  const v = seEsquia(valoraCota(c), suelo);
  const op = operativa?.[s.id];
  const etq = factor(v).texto;

  // Evolución por horas del día que se mira (de 9 a 17 h), misma cota.
  let horas = '';
  if (doc && ctx.i >= 0) {
    const f = partes(doc.horas[ctx.i]).fecha;
    const filas = [];
    for (let j = 0; j < doc.horas.length; j++) {
      const q = partes(doc.horas[j]);
      if (q.fecha !== f || q.hora < DIA_ESQUI.desde || q.hora > DIA_ESQUI.hasta || j < ctx.iAhora) continue;
      const cj = ctx.normaliza(doc, j).sectores[s.id].cotas[nivel];
      const vj = seEsquia(valoraCota(cj), sueloDelDia(doc, f, ctx.iAhora, ctx.normaliza));
      filas.push(`<li><button type="button" class="mu-hs__h${j === ctx.i ? ' is-sel' : ''}" data-i="${j}"
        aria-label="${esc(`${q.hora} h: ${factor(vj).texto.toLowerCase()}, ${grados(cj.temperatura)}, ${cj.viento_cat.texto}. Ver en el mapa`)}">
        <span>${q.hora} h</span>${marcaFactor(vj)}<span>${grados(cj.temperatura)}</span>
        <small>${esc(cj.viento_cat.texto)}</small></button></li>`);
    }
    horas = filas.length ? `<h3 class="mu-hs__sub">Cómo cambiará el tiempo · cota ${esc(nivel)}</h3>
      <p class="mu-hs__nota">Consulta las condiciones previstas para las próximas horas.</p>
      <ol class="mu-hs__horas">${filas.join('')}</ol>`
      : '<p class="mu-hs__nota">Ya no quedan horas de esquí ese día.</p>';
  }

  const datos = datosDeCota({ doc, estado, sector: s.id, nivel, i: ctx.i, simulado: ctx.simulado });
  const pasadas = doc ? Object.entries(doc.pasadas || {}).map(([k, t]) => `${k} ${t.slice(5, 13).replace('T', ' ')}Z`).join(' · ') : '';
  cont.innerHTML = `
    <div class="mu-hs__tira">
      <b translate="no">${esc(s.nombre)}</b>${marcaFactor(v)}<span>${esc(factor(v).texto)}</span>
      <span>${grados(c.temperatura)} · ${miles(c.m)} m</span>
    </div>
    <div class="mu-hs__inter">
      <p class="mu-hs__kick">${pildora(ctx.simulado ? 'simulated' : 'forecast')} Cota ${esc(nivel)} · ${miles(c.m)} m · ${esc(c.ref)}</p>
      <h2 class="mu-hs__tit" id="hojaTit" tabindex="-1"><span translate="no">${esc(s.nombre)}</span></h2>
      <dl class="mu-hs__datos">
        <div class="mu-hs__val"><dt>Condicionante</dt><dd>${marcaFactor(v)}${esc(etq)}</dd></div>
        <div><dt>Viento</dt><dd>${esc(c.viento_cat.texto)}<small>${c.viento == null ? 'sin datos' : `${Math.round(c.viento)} km/h · rachas ${Math.round(c.rachas ?? 0)}`}</small></dd></div>
        <div><dt>Visibilidad</dt><dd>${c.visibilidadCat.id === 'desconocida' ? 'Sin datos' : esc(c.visibilidadCat.texto)}<small>${c.enNube ? 'dentro de la nube' : esc(fraseCota(c, luz.esNoche))}</small></dd></div>
        <div><dt>Nieve acumulada</dt><dd>${suelo.cm == null ? 'Sin datos' : `${suelo.cm} cm`}<small>${esc(nieveTexto(suelo, op))}</small></dd></div>
        <div><dt>Temperatura</dt><dd>${grados(c.temperatura)}<small>${c.sensacion != null && c.temperatura - c.sensacion >= 1 ? `sensación ${grados(c.sensacion)}` : 'sin efecto del viento'}</small></dd></div>
      </dl>
      <p class="mu-hs__cta"><button type="button" class="mu-hs__btn" data-estado="expandido">Ver detalle</button>
        <button type="button" class="mu-hs__btn mu-hs__btn--2" data-accion="comparar">Comparar con otro sector</button></p>
    </div>
    <div class="mu-hs__exp" aria-busy="true"></div>`;
  // El detalle (evolución, cotas con el inventario, razones, viento,
  // visibilidad, nieve, procedencia y fuentes) es lo más pesado de la hoja y
  // casi siempre está fuera de la vista: se pinta justo después del
  // siguiente fotograma, para que cambiar de hora responda en el acto. Si
  // llega otro cambio antes, sólo se pinta el último.
  const exp = cont.querySelector('.mu-hs__exp');
  const turno = ++turnoDetalle;
  if (ctx.conDetalle === false) { exp.dataset.pendiente = ''; return { v, c }; }
  // Y sólo cuando entra en la vista (en el escritorio suele quedar debajo,
  // dentro del panel): mientras no se mira, cambiar de hora no lo rehace.
  const cuandoSeVea = f => {
    if (typeof IntersectionObserver === 'undefined') { requestAnimationFrame(() => setTimeout(f, 0)); return; }
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      setTimeout(f, 0);
    }, { rootMargin: '300px 0px' });
    io.observe(exp);
  };
  cuandoSeVea(() => {
    if (turno !== turnoDetalle || !exp.isConnected) return;
    exp.innerHTML = `
      ${horas}
      <h3 class="mu-hs__sub">Por cota</h3>
      <div class="mu-hs__cotas" id="panelSector"></div>
      <h3 class="mu-hs__sub">Lo que se ha mirado</h3>
      <ul class="mu-hs__razones">${(v.razones || []).map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      <p class="mu-hs__nota">Condiciones previstas en esta cota a esta hora. No dicen si una pista está abierta ni si es segura.</p>
      ${bloqueViento(c, evolucionViento(doc, s.id, nivel, ctx.i), datos.find(d => d.variable === 'Dirección del viento'))}
      ${bloqueVisibilidad(c, datos.find(d => d.variable === 'Visibilidad'))}
      ${bloqueNieve(datos)}
      <h3 class="mu-hs__sub">Procedencia de cada dato</h3>
      ${tablaProcedencia(datos)}
      <h3 class="mu-hs__sub">Fuentes</h3>
      <p class="mu-hs__nota">Motor COTA: GFS, IFS e ICON-EU bajados a la cota real, consenso por mediana.
        ${pasadas ? `Pasadas: ${esc(pasadas)}.` : ''} Previsión generada ${esc(ctx.haceCuanto)}.
        Punto: ${esc(c.ref)} (${miles(c.m)} m). Nieve acumulada: Meteocat XEMA, Bonaigua.
        Los umbrales de viento, niebla y frío son una convención COTA. No es el parte de la estación: sin parte, la apertura de pistas y remontes es «sin datos».</p>`;
    exp.removeAttribute('aria-busy');
    // El desglose por cota, el inventario de pistas y remontes y los enlaces
    // de siempre del panel de sector, sin su cabecera (aquí ya hay una).
    pintaPanel(exp.querySelector('#panelSector'), sec, pano, operativa, luz, { cabecera: false, simulado: ctx.simulado });
  });
  return { v, c };
}

/* ------------------------------------------------------------ comparar */

/** Dos sectores lado a lado, a la misma hora y la misma cota. */
export function pintaComparar(cont, { pano, estado, nivel, a, b, suelo, operativa }) {
  const ids = pano.sectores.map(s => s.id);
  const col = id => {
    const s = pano.sectores.find(x => x.id === id), c = estado.sectores[id]?.cotas[nivel];
    return { s, c, v: c && seEsquia(valoraCota(c), suelo), op: operativa?.[id] };
  };
  const A = col(a), B = col(b);
  if (!A.c || !B.c) { cont.innerHTML = ''; return; }
  const sel = (nombre, id, otro) => `<label class="mu-cmp__sel">${nombre}
    <select data-cmp="${nombre === 'Sector A' ? 'a' : 'b'}">${ids.filter(x => x !== otro).map(x =>
      `<option value="${x}"${x === id ? ' selected' : ''}>${esc(pano.sectores.find(s => s.id === x).nombre)}</option>`).join('')}</select></label>`;
  const fila = (etq, f) => `<tr><th scope="row">${etq}</th><td>${f(A)}</td><td>${f(B)}</td></tr>`;
  const veredicto = A.v.nivel === B.v.nivel
    ? `Mismo condicionante en los dos: ${factor(A.v).texto.toLowerCase()}.`
    : `${A.s.nombre}: ${factor(A.v).texto.toLowerCase()}. ${B.s.nombre}: ${factor(B.v).texto.toLowerCase()}.`;
  cont.innerHTML = `
    <div class="mu-cmp__cab">
      <h3 class="mu-hs__sub" id="cmpTit" tabindex="-1">Comparar sectores · cota ${esc(nivel)}</h3>
      <button type="button" class="mu-cerrar" data-accion="cerrar-comparar" aria-label="Cerrar la comparación">×</button>
    </div>
    <div class="mu-cmp__sels">${sel('Sector A', a, b)}${sel('Sector B', b, a)}</div>
    <p class="mu-cmp__ver">${esc(veredicto)}</p>
    <table class="mu-cmp__tab">
      <thead><tr><th scope="col"><span class="mu-oculto">Variable</span></th>
        <th scope="col" translate="no">${esc(A.s.nombre)} <small>${miles(A.c.m)} m</small></th>
        <th scope="col" translate="no">${esc(B.s.nombre)} <small>${miles(B.c.m)} m</small></th></tr></thead>
      <tbody>
        ${fila('Condicionante', x => `${marcaFactor(x.v)} ${esc(factor(x.v).texto)}`)}
        ${fila('Viento', x => `${esc(x.c.viento_cat.texto)}<small>${Math.round(x.c.viento ?? 0)} km/h · rachas ${Math.round(x.c.rachas ?? 0)}</small>`)}
        ${fila('Visibilidad', x => `${esc(x.c.visibilidadCat.texto)}${x.c.enNube ? '<small>en la nube</small>' : ''}`)}
        ${fila('Nieve', x => `${x.op?.estadoNieve ? esc(may(x.op.estadoNieve)) : 'Sin dato por sector'}<small>${x.op?.estadoNieveOrigen === 'estimado' ? 'estimado' : x.op?.estadoNieveOrigen === 'observado' ? 'observado' : 'acumulada: un solo punto medido'}</small>`)}
        ${fila('Temperatura', x => `${grados(x.c.temperatura)}${x.c.sensacion != null && x.c.temperatura - x.c.sensacion >= 1 ? `<small>sensación ${grados(x.c.sensacion)}</small>` : ''}`)}
        ${fila('Limitación principal', x => esc(may(x.v.motivo) || 'Ninguna'))}
      </tbody></table>
    <p class="mu-hs__nota">Misma hora y misma cota en los dos. Previsión COTA, no el parte de pistas.</p>`;
}

/* -------------------------------------------------------------- leyenda */

export function leyendaHTML() {
  const pista = (cls, t) => `<li><i class="mu-dif__p mu-dif__t--${cls}" aria-hidden="true"></i>${t}</li>`;
  return `<div class="mu-ley__cab"><h3 id="leyTit">Leyenda</h3>
      <button type="button" class="mu-cerrar" data-accion="cerrar-leyenda" aria-label="Cerrar la leyenda">×</button></div>
    <h4>Condicionante (previsión COTA)</h4>
    <ul>${[['viento', 'Viento fuerte'], ['ojo', 'Niebla'], ['nieve', 'Nevando o sin nieve acumulada'], ['gota', 'Lluvia o aguanieve'], ['termo', 'Frío intenso']]
      .map(([k, t]) => `<li><i class="pv-fac" aria-hidden="true">${IC[k]}</i>${t}</li>`).join('')}<li><i class="pv-fac" aria-hidden="true">–</i>Sin condicionantes</li></ul>
    <h4>Naturaleza del dato</h4>
    <ul><li><span class="mu-natur mu-natur--obs">Medido</span> observación (XEMA)</li>
      <li><span class="mu-natur mu-natur--prev">Previsto</span> modelo COTA</li>
      <li><span class="mu-natur mu-natur--sd">Sin datos</span> no hay dato: no se sustituye</li>
      <li><span class="mu-natur mu-natur--est">Estimado</span> cálculo propio sin validar</li>
      <li><span class="mu-natur mu-natur--sim">Simulado</span> inventado (sólo con ?demo)</li></ul>
    <h4>Pistas (capa «Pistas» en Capas)</h4>
    <ul>${pista('verde', 'Verde · fácil')}${pista('azul', 'Azul · media')}${pista('roja', 'Roja · difícil')}${pista('negra', 'Negra · muy difícil')}${pista('itinerario', 'Itinerario · ámbar discontinuo')}</ul>
    <p class="mu-hs__nota">El color de una pista dice su dificultad, no si está abierta.</p>
    <h4>Remontes</h4>
    <ul><li><svg width="30" height="8" aria-hidden="true"><line x1="1" y1="4" x2="29" y2="4" stroke="#10243A" stroke-width="2"/></svg>Aéreo</li>
      <li><svg width="30" height="8" aria-hidden="true"><line x1="1" y1="4" x2="29" y2="4" stroke="#10243A" stroke-width="2" stroke-dasharray="5 4"/></svg>De arrastre</li></ul>
    <p class="mu-hs__nota">Sin parte oficial: los vehículos están quietos y la apertura es «sin datos».</p>`;
}
