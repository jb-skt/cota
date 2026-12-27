/* COTA · Modelos — qué dice cada modelo y qué dice COTA.
 *
 * Datos reales del Weather Engine (datos/modelos.json, lo genera
 * export_modelos.py). Nada de esta pantalla es simulado: si un modelo no
 * tiene dato a una hora, la hora sale vacía.
 *
 * Codificación, pensada para no depender sólo del color (libro de marca §03):
 *   · COTA: línea continua gruesa en azul señal, con su banda de incertidumbre
 *     medida, y marcador circular grande.
 *   · Cada modelo: tono propio + trazo propio + forma propia del marcador
 *     (GFS discontinua y cuadrado, IFS punteada y círculo, ICON-EU trazo-punto
 *     y triángulo), y su nombre escrito al final de la línea.
 *   · Acuerdo entre modelos: relleno sólido / rayado / contorno, con texto.
 *   · Fase de la precipitación: relleno + icono (copo, mixta, gota).
 *
 * Horas: el fichero viene en UTC; se convierte a hora de Madrid sólo al
 * pintar. Es la regla del proyecto desde el fallo de zona horaria D1.
 */
const ModelosPantalla = (() => {
  const TZ = 'Europe/Madrid';
  const st = {doc: null, error: null, cargando: false, sector: 'beret',
              cota: 'alta', variable: 'temperatura', i: null, tabla: false,
              ancho: 0, obs: null, raiz: null, cabecera: true};

  const ESTILO = {
    gfs_0p25:      {color: '#587083', dash: '7 4',      cap: 'butt',  forma: 'cuadrado', trazo: 'discontinua'},
    ifs_oper_0p25: {color: '#37465B', dash: '0.1 4.2',  cap: 'round', forma: 'circulo',  trazo: 'punteada'},
    icon_eu:       {color: '#7A8CA0', dash: '11 3 2 3', cap: 'butt',  forma: 'triangulo', trazo: 'trazo y punto'},
  };
  // La estación (mundo/datos.js → estacionCon): se elige al montar. Sin otra, Baqueira.
  let EST = {id: 'baqueira-beret', nombre: 'Baqueira', dir: 'datos/', lat: 42.70, lon: 0.95, piloto: true};
  let SECTORES = [['baqueira', 'Baqueira'], ['beret', 'Beret'], ['baciver', 'Baciver'], ['bonaigua', 'Bonaigua']];
  const COTAS = [['alta', 'Alta'], ['media', 'Media'], ['base', 'Base']];
  const VARS = {
    temperatura:   {titulo: 'Temperatura', unidad: '°C',   corta: 'Temp.'},
    precipitacion: {titulo: 'Precipitación', unidad: 'mm/h', corta: 'Precip.'},
    viento:        {titulo: 'Viento', unidad: 'km/h', corta: 'Viento'},
    nubosidad:     {titulo: 'Nubes', unidad: '%', corta: 'Nubes'},
  };
  // Lo que hay que saber para leer cada gráfico. Corto, y sin prometer más
  // de lo que el dato sostiene.
  const NOTA = {
    temperatura: 'La banda azul es la incertidumbre <b>medida</b> de COTA: el dato real cae dentro unas dos de cada tres veces. Es más estrecha cuando los modelos coinciden y más ancha cuando discrepan o la fecha queda lejos. La franja inferior dice si los modelos coinciden entre sí.',
    precipitacion: 'La fase sale de la temperatura en la cota: nieve hasta +0,5 °C (convención), lluvia desde +1,5 °C (<b>medido</b>: por encima no se acumuló nieve en cinco inviernos de la XEMA). Cada barra es la precipitación del intervalo que acaba a esa hora.',
    viento: 'Viento medio a 10 m <b>en la celda del modelo</b>: no se ajusta por cota ni por exposición, porque no hay base medida para hacerlo. En una cresta puede ser bastante más fuerte.',
    nubosidad: 'Nubosidad total de la celda del modelo, de 0 a 100 %. No dice a qué altura están las nubes: una capa baja puede dejar las cimas al sol.',
  };
  const ACUERDO = {
    coinciden:      {texto: 'Coinciden',      corto: 'Coinciden'},
    discrepan_algo: {texto: 'Discrepan algo', corto: 'Algo'},
    discrepan:      {texto: 'Discrepan',      corto: 'Discrepan'},
    un_modelo:      {texto: 'Un solo modelo', corto: 'Uno'},
    sin_datos:      {texto: 'Sin datos',      corto: '—'},
  };

  /* ------------------------------------------------------------ formato */
  // Un −0,3 redondeado a cero es «0», no «−0».
  const sinMenosCero = (v, d) => (Math.abs(v) < 0.5 / 10 ** d ? 0 : v);
  const num = (v, d = 1) => v == null ? '—'
    : sinMenosCero(v, d).toLocaleString('es-ES', {minimumFractionDigits: d, maximumFractionDigits: d}).replace('-', '−');
  const ent = v => v == null ? '—' : Math.round(v).toLocaleString('es-ES').replace('-', '−');
  // Altitudes con punto de miles desde cuatro cifras (docs/GUIA_EDITORIAL.md):
  // el formato español por defecto no agrupa las de cuatro («2200»).
  const miles = v => Math.round(v).toLocaleString('es-ES', {useGrouping: 'always'});
  const metros = v => `${miles(v)} m`;
  const grados = v => `${String(v).replace('-', '−')} °C`;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  const fHora = new Intl.DateTimeFormat('es-ES', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false});
  const fDia = new Intl.DateTimeFormat('es-ES', {timeZone: TZ, weekday: 'long'});
  const fFecha = new Intl.DateTimeFormat('es-ES', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'});
  const claveDia = d => fFecha.format(d);
  const hora = iso => fHora.format(new Date(iso));
  function dia(iso) {
    const d = new Date(iso), hoy = new Date(), man = new Date(Date.now() + 864e5);
    if (claveDia(d) === claveDia(hoy)) return 'Hoy';
    if (claveDia(d) === claveDia(man)) return 'Mañana';
    const t = fDia.format(d);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  // Las pasadas se nombran en UTC en todo el mundo (la «de las 12Z»). Antes se
  // formateaba en hora de Madrid y se le pegaba «UTC»: salía «14:00 UTC» para
  // una pasada de las 12 UTC.
  const pasadaUTC = iso => `${String(new Date(iso).getUTCHours()).padStart(2, '0')} UTC`;
  function haceCuantoCorto(iso) {
    const h = Math.round((Date.now() - new Date(iso).getTime()) / 36e5);
    return h < 1 ? 'hace < 1 h' : h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
  }
  // «desde el viernes», pero «desde mañana» y «desde hoy»: el artículo va con
  // el día de la semana, no con hoy ni mañana.
  function conArticulo(iso) {
    const d = dia(iso).toLowerCase();
    return d === 'hoy' || d === 'mañana' ? d : `el ${d}`;
  }
  function haceCuanto(iso) {
    const h = Math.round((Date.now() - new Date(iso).getTime()) / 36e5);
    if (h < 1) return 'hace menos de una hora';
    if (h === 1) return 'hace 1 hora';
    return h < 48 ? `hace ${h} horas` : `hace ${Math.round(h / 24)} días`;
  }

  /* Elevación solar (NOAA abreviado). Sólo para sombrear la noche en el
     gráfico: ayuda a leer por qué la temperatura sube y baja. */
  function alturaSol(fecha, lat, lon) {
    const rad = Math.PI / 180, d = fecha.getTime() / 864e5 + 2440587.5 - 2451545;
    const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
    const e = (23.439 - 3.6e-7 * d) * rad;
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / rad;
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const ha = ((gmst * 15 + lon - ra) % 360) * rad;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
  }

  /* ------------------------------------------------------------- datos */
  async function carga() {
    if (st.doc || st.cargando) return;
    st.cargando = true;
    try {
      const r = await fetch(`${EST.dir}modelos.json`, {cache: 'no-cache'});
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      st.doc = await r.json();
      st.error = null;
      // El seguimiento es aparte y opcional: si falta, se dice, pero la
      // comparativa se enseña igual.
      try {
        const a = await fetch('datos/acierto.json', {cache: 'no-cache'});
        st.acierto = a.ok ? await a.json() : null;
      } catch (e) {
        st.acierto = null;
      }
      // Lo que sigue es de la Val d'Aran: en otra estación no se enseña.
      if (!EST.piloto) return;
      // Meteocat, igual: aparte y opcional (pipeline/meteocat.py).
      try {
        const m = await fetch('datos/meteocat.json', {cache: 'no-cache'});
        st.meteocat = m.ok ? await m.json() : null;
      } catch (e) {
        st.meteocat = null;
      }
      // MeteoAran, igual (pipeline/meteoaran.py).
      try {
        const m = await fetch('datos/meteoaran.json', {cache: 'no-cache'});
        st.meteoaran = m.ok ? await m.json() : null;
      } catch (e) {
        st.meteoaran = null;
      }
    } catch (e) {
      st.error = e.message;
    } finally {
      st.cargando = false;
    }
  }
  const punto = () => st.doc && st.doc.puntos.find(p => p.sector === st.sector && p.exposicion === st.cota);
  const modelos = () => st.doc ? st.doc.orden_modelos : [];

  function indiceAhora() {
    const ahora = Date.now(), h = st.doc.horas;
    for (let i = 0; i < h.length; i++) if (new Date(h[i]).getTime() >= ahora - 90 * 60e3) return i;
    return 0;
  }
  const idx = () => st.i == null ? indiceAhora() : st.i;

  /* ------------------------------------------------------------ lenguaje */
  // Umbrales de intensidad de la AEMET (mm/h): débil ≤ 2, moderada ≤ 15,
  // fuerte ≤ 30, muy fuerte > 30.
  function intensidad(mmh) {
    if (mmh == null || mmh < 0.1) return null;
    if (mmh <= 2) return 'débil';
    if (mmh <= 15) return 'moderada';
    if (mmh <= 30) return 'fuerte';
    return 'muy fuerte';
  }
  const FASE = {nieve: 'Nieve', mixta: 'Aguanieve', lluvia: 'Lluvia'};

  function fraseInstante(p, i) {
    const c = p.series.cota, mm = c.precipitacion[i];
    const ven = c.modelos_con_precipitacion[i] || [], n = modelos().filter(m => p.series[m]?.precipitacion[i] != null).length;
    if (mm == null || mm < 0.1) {
      if (!ven.length) return {titulo: 'Seco', detalle: n ? `Ningún modelo ve precipitación` : 'Sin dato de precipitación'};
      return {titulo: 'Seco', detalle: `${ven.length} de ${n} modelos ven algo, pero el consenso no llega a mojar`};
    }
    const f = FASE[c.fase] || 'Precipitación';
    return {titulo: `${f} ${intensidad(mm)}`, detalle: `${num(mm, 1)} mm/h; la ven ${ven.length} de ${n} modelos`};
  }

  function resumenVentana(p) {
    const c = p.series.cota, h = st.doc.horas, desde = indiceAhora();
    let tmin = null, tmax = null, imin = 0, imax = 0, total = 0, nieve = 0, inicioP = null, finP = null;
    let conAcuerdo = 0, conDato = 0;
    for (let i = desde; i < h.length; i++) {
      const t = c.temperatura[i];
      if (t != null) {
        if (tmin == null || t < tmin) { tmin = t; imin = i; }
        if (tmax == null || t > tmax) { tmax = t; imax = i; }
      }
      const mm = c.precipitacion[i];
      if (mm != null && mm >= 0.1) {
        const agua = mm * st.doc.paso_h;
        total += agua;
        if (c.fase[i] === 'nieve') nieve += agua;
        if (inicioP == null) inicioP = i;
        finP = i;
      }
      if (c.acuerdo[i] && c.acuerdo[i] !== 'sin_datos' && c.acuerdo[i] !== 'un_modelo') {
        conDato++;
        if (c.acuerdo[i] === 'coinciden') conAcuerdo++;
      }
    }
    const horas = Math.round((h.length - desde) * st.doc.paso_h);
    const frases = [];
    // Tres datos y ningún paréntesis (revisión del 14-nov, punto 12): a qué
    // hora es cada extremo ya lo dice el gráfico de debajo.
    if (tmin != null) frases.push(`Entre <b>${num(tmin, 0)} °C</b> y <b>${num(tmax, 0)} °C</b>.`);
    if (total >= 0.2) {
      const cm = nieve * 1.0; // 10:1, estimación de manual
      // Cada barra es la precipitación del intervalo que TERMINA a su hora,
      // así que la primera empieza un paso antes. El total es aproximado:
      // suma medianas de modelos cuyos intervalos son de 3 y de 6 h.
      const ini = new Date(new Date(h[inicioP]).getTime() - st.doc.paso_h * 36e5).toISOString();
      const cuando = dia(ini) === dia(h[finP])
        ? `${conArticulo(ini)} de ${hora(ini)} a ${hora(h[finP])}`
        : `de ${conArticulo(ini)} a las ${hora(ini)} a ${conArticulo(h[finP])} a las ${hora(h[finP])}`;
      const mm = `<b>≈ ${num(total, total < 10 ? 1 : 0)} mm</b>`;
      const est = `<span class="mo-est">≈ ${num(cm, 0)} cm, estimado</span>`;
      frases.push(nieve < 0.2 ? `Lluvia o aguanieve a esta cota, ${mm}, ${cuando}.`
        : nieve >= total - 0.05 ? `Nieve, ${mm} (${est}), ${cuando}.`
        : `Precipitación, ${mm}, ${cuando}; una parte, en forma de nieve (${est}).`);
    } else {
      frases.push('Sin precipitación apreciable.');
    }
    if (conDato) {
      const pct = Math.round(100 * conAcuerdo / conDato);
      frases.push(`Los modelos coinciden en el <b>${pct} %</b> de esas horas.`);
    }
    return {horas, texto: frases.join(' ')};
  }

  /* -------------------------------------------------------- piezas SVG */
  function marcador(forma, x, y, r, color, extra = '') {
    if (forma === 'cuadrado') return `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="${color}" stroke="#fff" stroke-width="1.5" ${extra}/>`;
    if (forma === 'triangulo') return `<path d="M${x} ${y - r * 1.2}L${x + r * 1.15} ${y + r * .85}H${x - r * 1.15}Z" fill="${color}" stroke="#fff" stroke-width="1.5" ${extra}/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="#fff" stroke-width="1.5" ${extra}/>`;
  }
  const iconoFase = {
    nieve: (x, y) => `<g transform="translate(${x} ${y})" stroke="#1B6EF3" stroke-width="1.3" stroke-linecap="round"><path d="M0 -5V5M-4.3 -2.5 4.3 2.5M-4.3 2.5 4.3 -2.5"/></g>`,
    mixta: (x, y) => `<g transform="translate(${x} ${y})"><path d="M-2 -5V1M-4.6 -3.5.6 -.5M-4.6 -.5.6 -3.5" stroke="#1B6EF3" stroke-width="1.2" stroke-linecap="round"/><path d="M3.2 -1.5c1.4 2 2 3 2 3.8a2 2 0 0 1-4 0c0-.8.6-1.8 2-3.8Z" fill="#587083"/></g>`,
    lluvia: (x, y) => `<path transform="translate(${x} ${y})" d="M0 -5c2.3 3.2 3.4 4.8 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.4 1.1-3 3.4-6.2Z" fill="#587083"/>`,
  };

  function escalaNice(lo, hi, nTicks = 5) {
    if (lo === hi) { lo -= 1; hi += 1; }
    const bruto = (hi - lo) / nTicks, mag = Math.pow(10, Math.floor(Math.log10(bruto)));
    const paso = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= bruto) || 10 * mag;
    const a = Math.floor(lo / paso) * paso, b = Math.ceil(hi / paso) * paso;
    const ticks = [];
    for (let v = a; v <= b + paso / 2; v += paso) ticks.push(+v.toFixed(6));
    return {lo: a, hi: b, ticks, paso};
  }

  /* Segmentos de una serie: se une un punto con el siguiente si están a no
     más de 6 h. El IFS viene cada 6 h y NO falta dato entre medias; un hueco
     mayor sí es falta de dato y la línea se corta. */
  function segmentos(vals, X, Y) {
    const paso = st.doc.paso_h, maxSalto = Math.round(6 / paso);
    const segs = [];
    let actual = [], ultimo = null;
    vals.forEach((v, i) => {
      if (v == null) return;
      if (ultimo != null && i - ultimo > maxSalto) { if (actual.length) segs.push(actual); actual = []; }
      actual.push([X(i), Y(v)]);
      ultimo = i;
    });
    if (actual.length) segs.push(actual);
    return segs;
  }
  const camino = seg => seg.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

  function grafico(p) {
    const doc = st.doc, H = doc.horas, n = H.length, v = st.variable, c = p.series.cota;
    const movil = st.ancho < 620;
    const W = Math.max(300, st.ancho || 640), alto = movil ? 250 : 320;
    const m = {l: movil ? 34 : 44, r: movil ? 12 : 86, t: 30, b: 54};
    const X = i => m.l + (W - m.l - m.r) * (i / Math.max(1, n - 1));
    const i0 = idx();

    // dominio
    let vals = [];
    modelos().forEach(k => (p.series[k]?.[v] || []).forEach(x => x != null && vals.push(x)));
    (c[v] || []).forEach((x, i) => {
      if (x == null) return;
      vals.push(x);
      if (v === 'temperatura' && c.incertidumbre[i] != null) vals.push(x - c.incertidumbre[i], x + c.incertidumbre[i]);
    });
    if (v === 'viento') (c.racha || []).forEach(x => x != null && vals.push(x));
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (!vals.length) { lo = 0; hi = 1; }
    if (v === 'precipitacion') { lo = 0; hi = Math.max(1, hi * 1.15); }
    if (v === 'viento') lo = 0;
    if (v === 'nubosidad') { lo = 0; hi = 100; }
    if (v === 'temperatura') { lo -= 1; hi += 1; }
    const ej = escalaNice(lo, hi, movil ? 4 : 5);
    const Y = y => m.t + (alto - m.t - m.b) * (1 - (y - ej.lo) / (ej.hi - ej.lo));
    const y0 = m.t, y1 = alto - m.b;

    let s = `<svg viewBox="0 0 ${W} ${alto}" width="${W}" height="${alto}" role="img" aria-labelledby="mo-graf-tit mo-graf-desc" class="mo-svg">`;
    s += `<title id="mo-graf-tit">${VARS[v].titulo} prevista en ${esc(sinPunto(p.nombre))}, ${metros(p.altitud_m)}</title>`;
    s += `<desc id="mo-graf-desc">${esc(resumenVentana(p).texto.replace(/<[^>]+>/g, ''))}</desc>`;
    s += `<defs><pattern id="mo-raya" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fff"/><line x1="0" y1="0" x2="0" y2="5" stroke="#1B6EF3" stroke-width="2.2"/></pattern>` +
         `<pattern id="mo-raya-g" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" stroke="#587083" stroke-width="1.6"/></pattern></defs>`;

    // días: bandas alternas y nombre arriba
    let inicioDia = 0;
    const cortes = [];
    for (let i = 1; i <= n; i++) {
      if (i === n || claveDia(new Date(H[i])) !== claveDia(new Date(H[i - 1]))) { cortes.push([inicioDia, i - 1]); inicioDia = i; }
    }
    // Un solo sombreado, el de la noche, que es el que explica por qué la
    // temperatura sube y baja. Los días se separan con una línea fina.
    cortes.forEach(([a, b], k) => {
      const xa = k ? (X(a) + X(a - 1)) / 2 : m.l, xb = b === n - 1 ? W - m.r : (X(b) + X(b + 1)) / 2;
      if (k) s += `<line x1="${xa}" x2="${xa}" y1="${y0 - 20}" y2="${y1}" stroke="#9BAABB" stroke-width="1"/>`;
      if (xb - xa > 34) s += `<text x="${(xa + xb) / 2}" y="${y0 - 9}" class="mo-dia">${dia(H[a])}</text>`;
    });

    // noche: sombreado según la altura del sol en el punto
    const {lat, lon} = EST, t0 = new Date(H[0]).getTime(), t1 = new Date(H[n - 1]).getTime();
    let enNoche = null;
    const pasoMs = 20 * 60e3;
    for (let t = t0; t <= t1 + pasoMs; t += pasoMs) {
      const noche = t <= t1 && alturaSol(new Date(t), lat, lon) < -0.833;
      const x = X(((t - t0) / (t1 - t0 || 1)) * (n - 1));
      if (noche && enNoche == null) enNoche = x;
      if (!noche && enNoche != null) { s += `<rect x="${enNoche}" y="${y0}" width="${Math.max(0, x - enNoche)}" height="${y1 - y0}" fill="#10243A" opacity=".07"/>`; enNoche = null; }
    }

    // rejilla
    ej.ticks.forEach(t => {
      const y = Y(t);
      if (y < y0 - .5 || y > y1 + .5) return;
      const cero = v === 'temperatura' && t === 0;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="${cero ? '#10243A' : '#D5E0E8'}" stroke-width="${cero ? 1.2 : 1}" ${cero ? '' : 'stroke-dasharray="2 4"'}/>`;
      s += `<text x="${m.l - 7}" y="${y + 3.5}" class="mo-eje" text-anchor="end">${num(t, ej.paso < 1 ? 1 : 0)}</text>`;
    });
    if (v === 'temperatura' && ej.lo < 0 && ej.hi > 0) {
      s += `<text x="${W - m.r - 4}" y="${Y(0) - 5}" class="mo-cero" text-anchor="end">0 °C</text>`;
    }
    s += `<text x="${m.l - 7}" y="${y0 - 9}" class="mo-eje mo-eje--u" text-anchor="end">${VARS[v].unidad}</text>`;

    // horas abajo
    H.forEach((iso, i) => {
      const hh = Number(hora(iso).slice(0, 2));
      if (hh % (movil ? 12 : 6) !== 0 && !(hh % 6 === 2 && false)) return;
      s += `<line x1="${X(i)}" x2="${X(i)}" y1="${y1}" y2="${y1 + 4}" stroke="#9BAABB"/>`;
      s += `<text x="${X(i)}" y="${y1 + 15}" class="mo-eje" text-anchor="middle">${hora(iso).slice(0, 2)}h</text>`;
    });

    // ahora
    const tAhora = Date.now();
    if (tAhora >= t0 && tAhora <= t1) {
      const xa = X(((tAhora - t0) / (t1 - t0)) * (n - 1));
      s += `<line x1="${xa}" x2="${xa}" y1="${y0 - 4}" y2="${y1}" stroke="#10243A" stroke-width="1.2"/>`;
      s += `<rect x="${xa}" y="${y0 - 2}" width="40" height="15" rx="3" fill="#10243A"/><text x="${xa + 20}" y="${y0 + 8.5}" class="mo-ahora" text-anchor="middle">Ahora</text>`;
    }

    // series
    if (v === 'precipitacion') {
      const slot = (W - m.l - m.r) / Math.max(1, n - 1), bw = Math.max(4, Math.min(18, slot * .62));
      c.precipitacion.forEach((mm, i) => {
        if (mm == null || mm < 0.05) return;
        const x = X(i), y = Y(mm), f = c.fase[i];
        // Por debajo de 0,1 mm/h el consenso dice «seco»: se pinta como traza,
        // un contorno fino gris. Un relleno claro se confundía con «nieve».
        const traza = mm < 0.1;
        const relleno = traza ? '#fff' : f === 'nieve' ? '#1B6EF3' : f === 'mixta' ? 'url(#mo-raya)' : 'url(#mo-raya-g)';
        const borde = traza ? '#9BAABB' : f === 'lluvia' ? '#587083' : '#1B6EF3';
        s += `<rect x="${x - bw / 2}" y="${y}" width="${bw}" height="${Math.max(1, y1 - y)}" fill="${relleno}" stroke="${borde}" stroke-width="1" rx="1.5"/>`;
        if (f && mm >= 0.1 && iconoFase[f]) s += iconoFase[f](x, Math.max(y0 + 8, y - 10));
      });
      modelos().forEach((k, j) => {
        const e = ESTILO[k];
        (p.series[k]?.precipitacion || []).forEach((mm, i) => {
          if (mm == null || mm < 0.05) return;
          s += marcador(e.forma, X(i) + (j - 1) * Math.min(5, bw / 3), Y(mm), 2.8, e.color);
        });
      });
    } else {
      if (v === 'temperatura') {
        // banda de incertidumbre MEDIDA de COTA
        const sup = [], inf = [];
        c.temperatura.forEach((t, i) => {
          const u = c.incertidumbre[i];
          if (t == null || u == null) return;
          sup.push([X(i), Y(t + u)]); inf.push([X(i), Y(t - u)]);
        });
        if (sup.length > 1) s += `<path d="${camino(sup)}L${inf.reverse().map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z" fill="#1B6EF3" opacity=".11"/>`;
      }
      modelos().forEach(k => {
        const e = ESTILO[k];
        segmentos(p.series[k]?.[v] || [], X, Y).forEach(seg => {
          s += `<path d="${camino(seg)}" fill="none" stroke="${e.color}" stroke-width="1.7" stroke-dasharray="${e.dash}" stroke-linecap="${e.cap}" stroke-linejoin="round"/>`;
        });
      });
      if (v === 'viento') segmentos(c.racha, X, Y).forEach(seg => {
        s += `<path d="${camino(seg)}" fill="none" stroke="#1B6EF3" stroke-width="1.4" stroke-dasharray="2 3" opacity=".75"/>`;
      });
      segmentos(c[v], X, Y).forEach(seg => {
        s += `<path d="${camino(seg)}" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`;
        s += `<path d="${camino(seg)}" fill="none" stroke="#1B6EF3" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
      });
      // nombres al final de cada línea, sin solaparse (escritorio)
      if (!movil) {
        const etiquetas = [];
        [...modelos().map(k => [k, p.series[k]?.[v]]), ['cota', c[v]]].forEach(([k, serie]) => {
          if (!serie) return;
          let j = serie.length - 1;
          while (j >= 0 && serie[j] == null) j--;
          if (j < 0) return;
          etiquetas.push({k, y: Y(serie[j]), x: X(j), v: serie[j]});
        });
        etiquetas.sort((a, b) => a.y - b.y);
        for (let q = 1; q < etiquetas.length; q++) if (etiquetas[q].y - etiquetas[q - 1].y < 13) etiquetas[q].y = etiquetas[q - 1].y + 13;
        etiquetas.forEach(et => {
          const esC = et.k === 'cota', nombre = esC ? 'COTA' : doc.modelos[et.k].nombre;
          s += `<text x="${W - m.r + 8}" y="${et.y + 3.5}" class="mo-fin ${esC ? 'mo-fin--cota' : ''}" translate="no" fill="${esC ? '#1B6EF3' : ESTILO[et.k].color}">${nombre} ${num(et.v, 0)}</text>`;
        });
      }
    }

    // acuerdo entre modelos (sobre la temperatura)
    const ya = y1 + 26, sh = 9;
    if (v === 'viento' || v === 'nubosidad') {
      // La franja mide el acuerdo en TEMPERATURA; fuera de esa pestaña
      // inducía a leerla como acuerdo en viento o en nubes.
    } else if (v === 'precipitacion') {
      // Aquí el acuerdo que importa es otro: cuántos modelos ven precipitación.
      c.precipitacion.forEach((mm, i) => {
        const ven = (c.modelos_con_precipitacion[i] || []).length;
        const con = modelos().filter(k => p.series[k]?.precipitacion[i] != null).length;
        if (!con || !ven) return;
        s += `<text x="${X(i)}" y="${ya + 8}" class="mo-eje mo-n" text-anchor="middle">${ven}/${con}</text>`;
      });
    } else {
    const slotA = (W - m.l - m.r) / Math.max(1, n - 1);
    c.acuerdo.forEach((a, i) => {
      if (!a || a === 'sin_datos') return;
      const x = X(i) - slotA / 2 + 1, w = Math.max(2, slotA - 2);
      const f = a === 'coinciden' ? '#37465B' : a === 'discrepan_algo' ? 'url(#mo-raya-g)' : a === 'discrepan' ? '#fff' : '#fff';
      const b = a === 'discrepan' ? '#F59E0B' : a === 'un_modelo' ? '#9BAABB' : '#37465B';
      s += `<rect x="${x}" y="${ya}" width="${w}" height="${sh}" fill="${f}" stroke="${b}" stroke-width="${a === 'discrepan' ? 1.6 : 1}" ${a === 'un_modelo' ? 'stroke-dasharray="2 2"' : ''}/>`;
    });
    }

    // cursor
    const xi = X(i0);
    s += `<line x1="${xi}" x2="${xi}" y1="${y0}" y2="${ya + sh}" stroke="#1B6EF3" stroke-width="1.2" opacity=".55"/>`;
    if (v !== 'precipitacion') {
      modelos().forEach(k => {
        const val = p.series[k]?.[v]?.[i0];
        if (val != null) s += marcador(ESTILO[k].forma, xi, Y(val), 3.6, ESTILO[k].color);
      });
      if (c[v][i0] != null) s += `<circle cx="${xi}" cy="${Y(c[v][i0])}" r="5.5" fill="#1B6EF3" stroke="#fff" stroke-width="2.2"/>`;
    }
    // zona sensible: el gráfico entero
    s += `<rect class="mo-sensible" x="${m.l}" y="${y0 - 22}" width="${W - m.l - m.r}" height="${ya + sh - y0 + 22}" fill="transparent"/>`;
    s += '</svg>';
    return s;
  }

  /* ------------------------------------------------------------- tarjetas */
  function veredicto(p) {
    const i = idx(), H = st.doc.horas, c = p.series.cota;
    const t = c.temperatura[i], u = c.incertidumbre[i], a = c.acuerdo[i] || 'sin_datos';
    const fr = fraseInstante(p, i);
    const filas = modelos().map(k => {
      const s = p.series[k] || {}, e = ESTILO[k];
      const tv = s.temperatura?.[i], pv = s.precipitacion?.[i], wv = s.viento?.[i];
      return `<tr><th scope="row"><span class="mo-sw">${muestra(k)}</span><span translate="no">${esc(st.doc.modelos[k].nombre)}</span></th>
        <td>${tv == null ? '<span class="mo-nd">sin dato</span>' : num(tv, 1) + ' °C'}</td>
        <td>${pv == null ? '—' : num(pv, 1)}</td><td>${wv == null ? '—' : ent(wv)}</td></tr>`;
    }).join('');
    return `<div class="mo-ver" aria-live="polite">
      <div class="mo-ver__cuando"><span class="mo-tag">PREVISTO</span>${dia(H[i])}, ${hora(H[i])}. ${esc(nombreCorto(p))}, ${metros(p.altitud_m)}</div>
      <div class="mo-ver__fila">
        <div class="mo-ver__cota">
          <div class="mo-ver__lbl">COTA dice</div>
          <div class="mo-ver__num">${t == null ? '—' : num(t, 0)}<span class="mo-ver__u">°C</span>${u == null ? '' : `<span class="mo-ver__pm">± ${num(u, 0)}</span>`}</div>
          <div class="mo-ver__frase"><b>${esc(fr.titulo)}</b>. ${esc(fr.detalle)}</div>
          <div class="mo-ver__frase">Viento ${ent(c.viento[i])} km/h${c.racha[i] != null ? `, rachas de ${ent(c.racha[i])}` : ''}. Nubes: ${c.nubosidad[i] == null ? '—' : ent(c.nubosidad[i]) + ' %'}</div>
          <div class="mo-acuerdo mo-acuerdo--${a}">${chipAcuerdo(a)}<span>${esc(c.texto_acuerdo[i] || ACUERDO[a].texto)}</span></div>
        </div>
        <table class="mo-ver__tab"><caption class="mo-oculto">Qué dice cada modelo a esta hora</caption>
          <thead><tr><th scope="col">Modelo</th><th scope="col">Temp.</th><th scope="col">mm/h</th><th scope="col">km/h</th></tr></thead>
          <tbody>${filas}</tbody></table>
      </div></div>`;
  }
  function chipAcuerdo(a) {
    const sym = {coinciden: '<svg viewBox="0 0 12 12"><rect x="1" y="1" width="10" height="10" fill="#37465B"/></svg>',
      discrepan_algo: '<svg viewBox="0 0 12 12"><rect x="1" y="1" width="10" height="10" fill="#fff" stroke="#37465B"/><path d="M1.5 6.5 6.5 1.5M1.5 10.5 10.5 1.5M5.5 10.5 10.5 5.5" stroke="#37465B" stroke-width="1.2"/></svg>',
      discrepan: '<svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" fill="#fff" stroke="#F59E0B" stroke-width="2"/></svg>',
      un_modelo: '<svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" fill="#fff" stroke="#9BAABB" stroke-dasharray="2 2"/></svg>',
      sin_datos: '<svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" fill="#fff" stroke="#9BAABB"/></svg>'};
    return `<span class="mo-chip" aria-hidden="true">${sym[a] || sym.sin_datos}</span>`;
  }
  function muestra(k, soloMarcador = false) {
    const e = ESTILO[k];
    if (soloMarcador) return `<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${marcador(e.forma, 6, 6, 3.6, e.color)}</svg>`;
    return `<svg viewBox="0 0 30 12" width="30" height="12" aria-hidden="true"><line x1="1" x2="21" y1="6" y2="6" stroke="${e.color}" stroke-width="1.8" stroke-dasharray="${e.dash}" stroke-linecap="${e.cap}"/>${marcador(e.forma, 25, 6, 3.2, e.color)}</svg>`;
  }
  const nombreCorto = p => `${p.nombre.split('·')[0].trim()} ${({alta: 'alta', media: 'media', base: 'base'})[p.exposicion]}`;
  // modelos.json separa las partes de nombres y citas con «·»; en pantalla, comas
  // (docs/GUIA_EDITORIAL.md).
  const sinPunto = s => String(s ?? '').split(/\s+·\s+/).join(', ');

  function tarjetasModelos(p) {
    return modelos().map(k => {
      const md = st.doc.modelos[k], oro = p.orografia_modelo_m[k], dz = oro == null ? null : p.altitud_m - oro;
      const g = p.gradiente_c_km[k];
      return `<article class="mo-mod">
        <header><span class="mo-sw">${muestra(k)}</span><h4 translate="no">${esc(md.nombre)}</h4><span class="mo-mod__org">${esc(sinPunto(md.organismo))}</span></header>
        <dl>
          <div><dt>Tamaño de cada celda</dt><dd>${esc(md.rejilla)}, ${md.resolucion_km} km</dd></div>
          <div><dt>Calculado con datos de las</dt><dd>${pasadaUTC(md.pasada)} (${haceCuantoCorto(md.pasada)})</dd></div>
          <div><dt>Ve este punto a</dt><dd>${oro == null ? '—' : metros(oro)}</dd></div>
          <div><dt>Está en realidad a</dt><dd>${metros(p.altitud_m)}</dd></div>
          <div class="mo-mod__dz"><dt>COTA ${dz == null ? 'lo corrige' : dz >= 0 ? 'lo sube' : 'lo baja'}</dt><dd>${dz == null ? '—' : metros(Math.abs(dz))}</dd></div>
          <div><dt>Por cada 1.000 m de subida</dt><dd>${g == null ? '—' : num(g, 1) + ' °C'}</dd></div>
        </dl></article>`;
    }).join('');
  }

  function porQue() {
    const v = st.doc.validacion || {}, d = v.descenso, o = v.frente_a_open_meteo;
    const datos = [];
    if (d) datos.push(`<div class="mo-dato"><b>−${d.mejora_pct} %</b><span>de error al bajar cada modelo a la cota real</span><small>${ent(d.casos)} comparaciones con ${d.estaciones} estaciones de la red XEMA; error medio de ${num(d.mae_crudo_c, 2)} a ${num(d.mae_cota_c, 2)} °C</small></div>`);
    if (o) datos.push(`<div class="mo-dato"><b>${o.gana_cota} de ${o.casos}</b><span>veces acierta más que Open-Meteo partiendo del mismo modelo</span><small>Mismo GFS, misma hora y mismo termómetro: ${num(o.mae_cota_c, 2)} °C de error medio frente a ${num(o.mae_open_meteo_mismo_modelo_c, 2)}</small></div>`);
    const b = v.banda;
    if (b) datos.push(`<div class="mo-dato"><b>${ent(b.cobertura_pct)} %</b><span>de las veces el dato real cae dentro de la banda</span><small>Medida en ${b.dias} días de archivo con los termómetros de la XEMA, cada día con lo aprendido en los anteriores: ±${num(b.semiancho_min_c, 1)} °C si los modelos coinciden, hasta ±${num(b.semiancho_max_c, 1)} °C si discrepan</small></div>`);
    else if (d) datos.push(`<div class="mo-dato"><b>${ent(d.cobertura_banda_pct)} %</b><span>de las veces el dato real cae dentro de la banda</span><small>Está medida para que contenga la observación unas dos de cada tres veces</small></div>`);
    return `<section class="mo-porque" aria-labelledby="mo-porque-t">
      <div class="mo-kick">MODELO COTA</div>
      <h3 id="mo-porque-t">Tres pasos que hace COTA y no hace un modelo solo</h3>
      <ol class="mo-pasos">
        <li><b>Baja cada modelo a la cota real.</b> Un modelo global ve ${EST.piloto ? 'Baqueira como una sola celda de 28 km con la montaña a unos 1.900 m' : vistaGlobal()}. COTA usa el perfil vertical de cada modelo para llevar la temperatura a la altura de cada remonte y, en las cimas que sobresalen del relieve del modelo, la del aire libre a esa altura: el modelo ve el ciclo de un valle, no el de una cima.</li>
        <li><b>Contrasta los modelos.</b> Los promedia. Si discrepan mucho, toma la mediana, para que el que falla no arrastre al que acierta.</li>
        <li><b>Muestra el desacuerdo.</b> Si los modelos discrepan, se ve en la franja de acuerdo de cada gráfico: ocultarlo daría más seguridad de la que hay.</li>
      </ol>
      <div class="mo-datos">${datos.join('')}</div>
      ${seguimiento()}
      ${EST.piloto ? meteocat() + meteoaran() : ''}
      <details class="mo-avisos"><summary>Lo que todavía no sabemos</summary><ul>${(st.doc.avisos || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>
    </section>`;
  }

  /* Cómo ve la montaña el GFS: la altura de su celda, leída del fichero. */
  function vistaGlobal() {
    const z = [...new Set(st.doc.puntos.map(p => p.orografia_modelo_m.gfs_0p25).filter(Boolean))].sort((a, b) => a - b);
    const n = esc(EST.nombre);
    if (!z.length) return `${n} con celdas de 28 km`;
    return z.length === 1 ? `${n} como una sola celda de 28 km con la montaña a unos ${miles(z[0])} m`
      : `${n} en ${z.length} celdas de 28 km, con la montaña entre ${miles(z[0])} y ${miles(z.at(-1))} m`;
  }

  /* Tasa de acierto medida contra la XEMA (medicion/acierto.py). Acertar es una
     convención de COTA y se dice cuál; con pocos días es una señal, no un
     resultado, y también se dice. */
  function seguimiento() {
    const a = st.acierto;
    const cab = `<h4 class="mo-h4" id="mo-acierto-t">¿Acierta? Lo previsto frente a lo medido${EST.piloto ? '' : ' en el Pirineo'}</h4>`
      + (EST.piloto ? '' : `<p class="mo-sub">Estas cifras son de los termómetros del Pirineo catalán. En ${esc(EST.nombre)} COTA no tiene todavía uno abierto con el que comparar: aquí el error puede ser otro.</p>`);
    if (!a || !a.casos) {
      return `<section class="mo-acierto" aria-labelledby="mo-acierto-t">${cab}
        <p class="mo-sub">Sin datos de seguimiento todavía: cada actualización guarda lo que dijo COTA y, cuando pasa la hora, se compara con las estaciones de la XEMA.</p></section>`;
    }
    const c = a.cota, t = c.temperatura, v = c.viento, pr = c.precipitacion;
    const mejor = a.mejor_modelo_solo;
    const nombreMod = k => st.doc.modelos[k]?.nombre || k;
    const pct = x => x == null ? '—' : `${ent(x)} %`;
    const obsViento = Object.entries(a.viento_observado_por_categoria || {})
      .map(([k, n]) => `${ent(n)} ${VIENTO_CAT[k] || k}`).join(', ');
    const llovio = pr.con_precipitacion + pr.fallos;
    const datoPrecip = llovio === 0
      ? `<div class="mo-dato"><b>—</b><span>Precipitación: aún sin medir</span><small>En ${ent(pr.n)} tramos de 3 h no ha llovido ni nevado${pr.falsas_alarmas ? `, y COTA anunció precipitación en ${ent(pr.falsas_alarmas)} (falsas alarmas)` : ' y COTA tampoco lo anunció'}. Acertar «seco» no demuestra nada: falta un episodio con precipitación.</small></div>`
      : `<div class="mo-dato"><b>${pct(pr.acierto_pct)}</b><span>de las veces acierta si llueve o nieva, o no, en 3 h</span><small>Avisó en ${ent(pr.con_precipitacion)} de los ${ent(llovio)} tramos de 3 h con lluvia o nieve (${pct(pr.deteccion_pct)}); en ${ent(pr.falsas_alarmas)} avisó y no cayó nada</small></div>`;
    const dias = (a.por_dia || []).slice(-7).reverse().map(d => `<tr><th scope="row">${dia(d.dia + 'T12:00:00Z')}</th>
      <td>${pct(d.temperatura_2c_pct)}</td><td>${pct(d.viento_pct)}</td><td>${d.hubo_precipitacion ? pct(d.precipitacion_pct) : d.falsas_alarmas ? `seco, ${ent(d.falsas_alarmas)} falsa${d.falsas_alarmas === 1 ? '' : 's'} alarma${d.falsas_alarmas === 1 ? '' : 's'}` : 'seco'}</td><td>${ent(d.n)}</td></tr>`).join('');
    return `<section class="mo-acierto" aria-labelledby="mo-acierto-t">
      <div class="mo-kick">Seguimiento: ${ent(a.dias)} ${a.dias === 1 ? 'día' : 'días'}${a.suficiente_para_decidir ? '' : ` de los ${ent(a.dias_para_decidir)} necesarios`}</div>
      ${cab}
      <p class="mo-sub">${a.suficiente_para_decidir ? '' : `<b>Es una señal, no un resultado:</b> con menos de ${ent(a.dias_para_decidir)} días un solo episodio decide el promedio. `}${ent(a.casos)} comparaciones en ${ent(a.estaciones)} estaciones de la XEMA, ${a.desde === a.hasta ? `el ${fDiaMes.format(new Date(a.desde + 'T12:00:00Z'))}` : `del ${fDiaMes.format(new Date(a.desde + 'T12:00:00Z'))} al ${fDiaMes.format(new Date(a.hasta + 'T12:00:00Z'))}`}.</p>
      <div class="mo-datos">
        <div class="mo-dato"><b>${pct(t.acierto_2c_pct)}</b><span>de las veces la temperatura cae a 2 °C o menos de la real</span><small>A 1 °C o menos: ${pct(t.acierto_1c_pct)}; error medio ${num(t.mae_c, 1)} °C. El mejor modelo solo (${esc(nombreMod(mejor.modelo))}): ${pct(mejor.acierto_2c_pct)}</small></div>
        <div class="mo-dato"><b>${pct(v.acierto_categoria_pct)}</b><span>de las veces acierta la fuerza del viento (calma, flojo, notable, fuerte o ventisca)</span><small>Se equivoca como mucho en un escalón: ${pct(v.a_una_categoria_pct)}. Acierta si el viento deja esquiar: ${pct(v.acierto_esquiable_pct)}${obsViento ? `. Medido: ${esc(obsViento)}` : ''}</small></div>
        ${datoPrecip}
      </div>
      <div class="mo-tabla-env"><table class="mo-tabla"><caption>Acierto de COTA por día${(a.por_dia || []).length > 7 ? ' (últimos 7)' : ''}</caption>
        <thead><tr><th scope="col">Día</th><th scope="col">Temperatura ±2 °C</th><th scope="col">Viento</th><th scope="col">Precipitación</th><th scope="col">Casos</th></tr></thead>
        <tbody>${dias}</tbody></table></div>
      <p class="mo-pie">Qué cuenta como acierto (lo decide COTA, no hay una norma): temperatura, ${esc(a.criterio.temperatura)}; viento, ${esc(a.criterio.viento)}; precipitación, ${esc(a.criterio.precipitacion)}. ${esc(a.fuente)} Calculado ${haceCuanto(a.generado_en)}.</p>
    </section>`;
  }
  const fDiaMes = new Intl.DateTimeFormat('es-ES', {day: 'numeric', month: 'long', timeZone: 'UTC'});

  /* La predicción del servicio oficial, Meteocat, al lado de COTA en el mismo
     punto (pipeline/meteocat.py). Sus valores van tal cual los publica: lo
     exigen sus condiciones. Todo el año, y sólo tras informar al SMC. */
  function meteocat() {
    const m = st.meteocat;
    const cab = `<h4 class="mo-h4" id="mo-meteocat-t">Meteocat frente a COTA</h4>`;
    if (!m) return '';
    const lugar = `${esc(m.punto.nombre)}, ${metros(m.punto.altitud_m)}`;
    const aviso = txt => `<section class="mo-acierto mo-meteocat" aria-labelledby="mo-meteocat-t">
      <div class="mo-kick">Servicio oficial de Meteocat</div>${cab}<p class="mo-sub">${txt}</p></section>`;
    if (m.estado === 'pendiente_comunicar_smc') {
      return aviso(`Todavía no se publica: las condiciones de Meteocat piden informarle antes de enseñar su predicción.`);
    }
    if (m.estado !== 'ok') {
      return aviso(`Sin datos de Meteocat ahora mismo${m.error ? ' (la última consulta ha fallado)' : ''}.`);
    }
    const c = m.cota || {};
    const v = (s, i) => s ? s[i] : null;
    const filas = m.horas.slice(0, 9).map((h, i) => `<tr><th scope="row">${dia(h)} ${hora(h)}</th>
      <td>${num(m.meteocat.temperatura[i])}</td><td class="mo-tc">${num(v(c.temperatura, i))}</td>
      <td>${num(m.meteocat.viento[i])}</td><td class="mo-tc">${num(v(c.viento, i))}</td>
      <td>${num(m.meteocat.precipitacion[i])}</td><td class="mo-tc">${num(v(c.precipitacion, i))}</td></tr>`).join('');
    return `<section class="mo-acierto mo-meteocat" aria-labelledby="mo-meteocat-t">
      <div class="mo-kick">Servicio oficial de Meteocat</div>${cab}
      <p class="mo-sub">Meteocat publica su predicción para el municipio de Naut Aran en un solo punto: ${lugar}. COTA calcula ese mismo punto con su motor. No es la misma cuenta: la de Meteocat es una predicción elaborada y no entra en el consenso de COTA.</p>
      <div class="mo-tabla-env"><table class="mo-tabla"><caption>Meteocat y COTA en ${lugar}, cada 3 horas</caption>
        <thead><tr><th scope="col">Hora</th><th scope="col">Temp. Meteocat °C</th><th scope="col">Temp. COTA °C</th><th scope="col">Viento Meteocat km/h</th><th scope="col">Viento COTA km/h</th><th scope="col">Precip. Meteocat mm/h</th><th scope="col">Precip. COTA mm/h</th></tr></thead>
        <tbody>${filas}</tbody></table></div>
      <p class="mo-pie">${esc(sinPunto(m.fuente))}. Consultada ${haceCuanto(m.consultado_en)}; Meteocat no indica la hora de emisión. ${esc(m.aviso)}</p>
    </section>`;
  }
  /* MeteoAran: la previsión escrita desde Vielha (pipeline/meteoaran.py,
     D-24, docs/METEOARAN.md). Autorizada: su texto va tal cual, citado y
     enlazado, con la cota de nieve de COTA al lado. No entra en el consenso. */
  function meteoaran() {
    const m = st.meteoaran;
    const enlace = `<a href="${esc(m?.enlace || 'https://www.meteoaran.com/es/forecast')}" target="_blank" rel="noopener">Ver la previsión en MeteoAran</a>`;
    const cab = `<div class="mo-kick">Previsión local</div><h4 class="mo-h4" id="mo-meteoaran-t">MeteoAran</h4>`;
    const envuelve = cuerpo => `<section class="mo-acierto mo-meteocat" aria-labelledby="mo-meteoaran-t">${cab}${cuerpo}</section>`;
    if (!m || m.estado !== 'ok') {
      const motivo = !m ? 'Sin datos de MeteoAran ahora mismo.'
        : m.estado === 'pendiente_autorizacion' ? 'Pendiente del permiso de MeteoAran para enseñarla aquí.'
        : 'Sin datos de MeteoAran ahora mismo: la última consulta ha fallado.';
      return envuelve(`<p class="mo-sub">${motivo}</p><p class="mo-pie">${enlace}</p>`);
    }
    const p = m.prevision;
    const fecha = new Date(`${p.emitida}T12:00:00Z`).toLocaleDateString('es-ES', {day: 'numeric', month: 'long'});
    const rango = (a, b) => a === b ? metros(a) : `${miles(Math.min(a, b))} a ${metros(Math.max(a, b))}`;
    const filas = p.dias.map(d => {
      const ma = d.cota_nieve.length
        ? rango(Math.min(...d.cota_nieve.map(c => c.min)), Math.max(...d.cota_nieve.map(c => c.max)))
        : 'no la da';
      const c = m.cota?.[d.fecha];
      const co = c ? `${rango(c.min, c.max)} (mediana ${metros(c.mediana)})` : 'sin previsión ese día';
      return `<tr><th scope="row">${esc(d.encabezado || d.fecha)}</th><td>${ma}</td><td class="mo-tc">${co}</td></tr>`;
    }).join('');
    const dias = p.dias.map(d => `<div class="mo-ma-dia"><b>${esc(d.encabezado || d.fecha)}</b>
      ${d.texto.split('\n').map(t => `<p>${esc(t)}</p>`).join('')}
      ${d.temperaturas.length ? `<p>${d.temperaturas.map(t => `${esc(t.lugar)}: mínima ${grados(t.min)}, máxima ${grados(t.max)}`).join('. ')}.</p>` : ''}</div>`).join('');
    const a = m.acuerdo;
    const acuerdo = a?.global?.n
      ? ` Desde el ${new Date(`${a.desde}T12:00:00Z`).toLocaleDateString('es-ES', {day: 'numeric', month: 'long'})}, en ${a.global.dias} días con cota de nieve, la de COTA va de media ${metros(Math.abs(a.global.diferencia_media_m))} ${a.global.diferencia_media_m >= 0 ? 'más alta' : 'más baja'} que la de MeteoAran. Ninguna de las dos se puede medir directamente.`
      : '';
    return envuelve(`<p class="mo-sub">Previsión escrita por un predictor de la Val d'Aran, emitida el ${fecha}. Se reproduce tal cual, con permiso de MeteoAran, y no entra en el consenso de COTA.</p>
      <p class="mo-ma-titular">${esc(p.titular || '')}</p>
      ${dias}
      <div class="mo-tabla-env"><table class="mo-tabla"><caption>Cota de nieve: MeteoAran y COTA</caption>
        <thead><tr><th scope="col">Día</th><th scope="col">MeteoAran</th><th scope="col">COTA, de 8 a 20 h</th></tr></thead>
        <tbody>${filas}</tbody></table></div>
      <p class="mo-pie">Previsión de MeteoAran, consultada ${haceCuanto(m.consultado_en)}. La cota de nieve de COTA es su isocero menos 200 m: una convención sin validar.${acuerdo} ${enlace}</p>`);
  }
  const VIENTO_CAT = {calma: 'calma', flojo: 'flojo', moderado: 'notable', fuerte: 'fuerte',
                      muyfuerte: 'ventisca', temporal: 'temporal'};

  function tabla(p) {
    const v = st.variable, c = p.series.cota, H = st.doc.horas, ms = modelos();
    const filas = H.map((iso, i) => `<tr${i === idx() ? ' class="mo-sel"' : ''}><th scope="row">${dia(iso).slice(0, 3)} ${hora(iso)}</th>
      <td class="mo-tc">${c[v][i] == null ? '—' : num(c[v][i], v === 'precipitacion' ? 1 : 1)}</td>
      ${ms.map(k => `<td>${p.series[k]?.[v]?.[i] == null ? '—' : num(p.series[k][v][i], 1)}</td>`).join('')}
      <td>${ACUERDO[c.acuerdo[i] || 'sin_datos'].corto}</td></tr>`).join('');
    return `<div class="mo-tabla-env"><table class="mo-tabla"><caption>${VARS[v].titulo} en ${VARS[v].unidad}, ${esc(nombreCorto(p))} (${metros(p.altitud_m)})</caption>
      <thead><tr><th scope="col">Hora</th><th scope="col" translate="no">COTA</th>${ms.map(k => `<th scope="col" translate="no">${esc(st.doc.modelos[k].nombre)}</th>`).join('')}<th scope="col">Acuerdo</th></tr></thead>
      <tbody>${filas}</tbody></table></div>`;
  }

  function leyenda() {
    const pr = st.variable === 'precipitacion';
    const items = modelos().map(k => `<li><span class="mo-sw">${muestra(k, pr)}</span><span translate="no">${esc(st.doc.modelos[k].nombre)}</span> <small>${pr ? 'punto' : ESTILO[k].trazo}</small></li>`).join('');
    const cota = pr
      ? `<li><b>COTA</b> <small>la barra: mediana de los modelos</small></li>`
      : `<li><span class="mo-sw"><svg viewBox="0 0 30 12" width="30" height="12" aria-hidden="true"><rect x="1" y="2" width="20" height="8" fill="#1B6EF3" opacity=".14"/><line x1="1" x2="21" y1="6" y2="6" stroke="#1B6EF3" stroke-width="3"/><circle cx="25" cy="6" r="3.6" fill="#1B6EF3"/></svg></span><b>COTA</b> <small>${st.variable === 'temperatura' ? 'con su banda de incertidumbre' : st.variable === 'viento' ? 'medio; punteado, rachas' : 'consenso'}</small></li>`;
    const extra = st.variable === 'precipitacion'
      ? `<li><span class="mo-sw mo-sw--fase"><svg viewBox="0 0 16 12" width="16" height="12"><rect x="2" y="1" width="12" height="10" fill="#1B6EF3"/></svg></span>Nieve</li><li><span class="mo-sw mo-sw--fase"><svg viewBox="0 0 16 12" width="16" height="12"><defs><pattern id="mo-l-r" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#1B6EF3" stroke-width="1.8"/></pattern></defs><rect x="2" y="1" width="12" height="10" fill="url(#mo-l-r)" stroke="#1B6EF3"/></svg></span>Aguanieve</li><li><span class="mo-sw mo-sw--fase"><svg viewBox="0 0 16 12" width="16" height="12"><defs><pattern id="mo-l-g" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#587083" stroke-width="1.6"/></pattern></defs><rect x="2" y="1" width="12" height="10" fill="url(#mo-l-g)" stroke="#587083"/></svg></span>Lluvia</li>`
      : '';
    const traza = pr ? `<li><span class="mo-sw mo-sw--fase"><svg viewBox="0 0 16 12" width="16" height="12"><rect x="2" y="1" width="12" height="10" fill="#fff" stroke="#9BAABB"/></svg></span>Trazas <small>menos de 0,1 mm/h</small></li>` : '';
    const acuerdo = pr
      ? `<li class="mo-leyenda__acuerdo"><span class="mo-leyenda__t">Bajo cada barra: cuántos modelos ven precipitación (p. ej. 2/3).</span></li>`
      : st.variable !== 'temperatura' ? ''
      : `<li class="mo-leyenda__acuerdo"><span class="mo-leyenda__t">Franja inferior, acuerdo entre modelos:</span>
      <span>${chipAcuerdo('coinciden')}coinciden</span><span>${chipAcuerdo('discrepan_algo')}algo</span>
      <span>${chipAcuerdo('discrepan')}discrepan</span><span>${chipAcuerdo('un_modelo')}un solo modelo</span></li>`;
    return `<ul class="mo-leyenda">${cota}${items}${extra}${traza}${acuerdo}</ul>`;
  }

  /* ---------------------------------------------------------------- vista */
  function html() {
    if (!st.doc) {
      // Con error no se vuelve a pedir al pintar: se repetía sin parar.
      if (!st.error) carga().then(pinta);
      return `${cabecera()}<div class="mo">${st.error
        ? `<div class="mo-error" role="alert"><b>No se ha podido cargar la comparativa de modelos.</b><span>${esc(st.error)}. Los datos salen de <code>${EST.dir}modelos.json</code>, que genera <code>export_modelos.py</code>.</span></div>`
        : '<div class="mo-cargando" aria-busy="true"><span></span><span></span><span></span></div>'}</div>`;
    }
    const p = punto();
    if (!p) return `${cabecera()}<div class="mo"><div class="mo-error">No hay datos para ese punto.</div></div>`;
    const r = resumenVentana(p), v = st.variable;
    return `${st.cabecera ? cabecera() : ''}
    <div class="mo">
      <div class="mo-selector" role="group" aria-label="Punto de la estación">
        <div class="mo-seg" role="radiogroup" aria-label="Sector">${SECTORES.map(([k, t]) => `<button type="button" role="radio" aria-checked="${st.sector === k}" tabindex="${st.sector === k ? 0 : -1}" translate="no" class="${st.sector === k ? 'on' : ''}" onclick="ModelosPantalla.pon('sector','${k}')">${t}</button>`).join('')}</div>
        <div class="mo-seg" role="radiogroup" aria-label="Cota">${COTAS.map(([k, t]) => {
          const q = st.doc.puntos.find(x => x.sector === st.sector && x.exposicion === k);
          return `<button type="button" role="radio" aria-checked="${st.cota === k}" tabindex="${st.cota === k ? 0 : -1}" class="${st.cota === k ? 'on' : ''}" onclick="ModelosPantalla.pon('cota','${k}')">${t}<small>${q ? metros(q.altitud_m) : ''}</small></button>`;
        }).join('')}</div>
      </div>
      <p class="mo-resumen"><span class="mo-kick">Próximas ${r.horas} h en ${esc(nombreCorto(p))}</span>${r.texto}</p>
      <div id="mo-ver">${veredicto(p)}</div>
      <section class="mo-panel" aria-labelledby="mo-var-t">
        <div class="mo-panel__cab">
          <h3 id="mo-var-t" class="mo-oculto">Variable</h3>
          <div class="mo-tabs" role="tablist" aria-label="Variable">${Object.entries(VARS).map(([k, x]) => `<button type="button" role="tab" id="mo-tab-${k}" aria-selected="${v === k}" aria-controls="mo-tabpanel" tabindex="${v === k ? 0 : -1}" class="${v === k ? 'on' : ''}" onclick="ModelosPantalla.pon('variable','${k}')">${x.titulo}</button>`).join('')}</div>
          <button type="button" class="mo-link" aria-pressed="${st.tabla}" onclick="ModelosPantalla.pon('tabla',${!st.tabla})">${st.tabla ? 'Ver gráfico' : 'Ver en tabla'}</button>
        </div>
        <div role="tabpanel" id="mo-tabpanel" aria-labelledby="mo-tab-${v}">
        ${st.tabla ? tabla(p) : `<div class="mo-graf" id="mo-graf" tabindex="0" aria-describedby="mo-ayuda">${grafico(p)}</div>
        <p class="mo-ayuda" id="mo-ayuda">Desliza o pasa el dedo por el gráfico para ver cualquier hora. Con teclado, flechas izquierda y derecha.</p>`}
        ${st.tabla ? '' : `${leyenda()}
        <p class="mo-nota">${NOTA[v]}</p>`}
        </div>
      </section>
      <section class="mo-modelos" aria-labelledby="mo-mod-t">
        <h3 id="mo-mod-t" class="mo-h3">Los tres modelos, y por qué no basta con uno</h3>
        <p class="mo-sub">Cada modelo ve la montaña a su resolución. Ninguno la ve a la altura real de este remonte: eso lo pone COTA.</p>
        <div class="mo-mods">${tarjetasModelos(p)}</div>
      </section>
      ${porQue()}
      <footer class="mo-pie"><b>Fuentes:</b> ${modelos().map(k => esc(sinPunto(st.doc.modelos[k].atribucion))).join('; ')}. ${esc(st.doc.aviso_modificacion || '')} Previsión generada ${haceCuanto(st.doc.generado_en)}.</footer>
    </div>`;
  }
  function cabecera() {
    return `<header class="mo-cab"><div class="mo-kick">Modelo COTA</div>
      <h2 class="mo-titulo">Qué prevé cada modelo en cada cota</h2>
      <p class="mo-entrada">GFS, IFS e ICON-EU frente al modelo COTA en ${esc(EST.piloto ? 'Baqueira Beret' : EST.nombre)}, y cuánto acierta COTA frente a lo medido</p></header>`;
  }

  /* ---------------------------------------------------------- interacción */
  function repintaParcial() {
    const p = punto();
    const g = document.getElementById('mo-graf'), vr = document.getElementById('mo-ver');
    if (g && !st.tabla) g.innerHTML = grafico(p);
    if (vr) vr.innerHTML = veredicto(p);
  }
  function indiceEn(ev, svg) {
    const r = svg.getBoundingClientRect(), W = r.width, movil = W < 620;
    const ml = movil ? 34 : 44, mr = movil ? 12 : 86, n = st.doc.horas.length;
    const x = (ev.clientX - r.left) * (svg.viewBox.baseVal.width / W);
    return Math.max(0, Math.min(n - 1, Math.round((x - ml) / ((svg.viewBox.baseVal.width - ml - mr) / (n - 1)))));
  }
  function montar() {
    const g = document.getElementById('mo-graf');
    if (!g || !st.doc) return;
    const w = g.clientWidth;
    if (w && Math.abs(w - st.ancho) > 2) { st.ancho = w; g.innerHTML = grafico(punto()); }
    let arrastrando = false;
    const mueve = ev => {
      const svg = g.querySelector('svg');
      if (!svg) return;
      const i = indiceEn(ev, svg);
      if (i !== idx()) { st.i = i; repintaParcial(); }
    };
    g.onpointerdown = ev => { arrastrando = true; mueve(ev); };
    g.onpointermove = ev => { if (arrastrando || ev.pointerType === 'mouse') mueve(ev); };
    g.onpointerup = g.onpointercancel = () => { arrastrando = false; };
    g.onkeydown = ev => {
      const n = st.doc.horas.length;
      const mapa = {ArrowLeft: -1, ArrowRight: 1};
      if (ev.key in mapa) { st.i = Math.max(0, Math.min(n - 1, idx() + mapa[ev.key])); repintaParcial(); ev.preventDefault(); }
      if (ev.key === 'Home') { st.i = 0; repintaParcial(); ev.preventDefault(); }
      if (ev.key === 'End') { st.i = n - 1; repintaParcial(); ev.preventDefault(); }
    };
    if (st.obs) st.obs.disconnect();
    st.obs = new ResizeObserver(() => {
      const ancho = g.clientWidth;
      if (ancho && Math.abs(ancho - st.ancho) > 2) { st.ancho = ancho; g.innerHTML = grafico(punto()); }
    });
    st.obs.observe(g);
  }
  function pon(k, v) {
    st[k] = v;            // al cambiar de punto se conserva la hora elegida
    if (GUARDA[k]) { try { localStorage.setItem(GUARDA[k], aGuardado(k, v)); } catch { /* modo privado */ } }
    pinta();
    escribeURL();
  }

  /* Estado en la URL, para poder compartir lo que se mira. Sólo se escriben
     las claves propias (mod_*) y sólo si no son el valor por defecto; el
     resto de la dirección lo lleva la página que aloja el componente. */
  const URL_CLAVES = {sector: 'mod_sector', cota: 'mod_cota', variable: 'mod_var', tabla: 'mod_tabla'};
  const DEFECTO = {sector: st.sector, cota: st.cota, variable: st.variable, tabla: st.tabla};
  const VALIDOS = {sector: SECTORES.map(x => x[0]), cota: COTAS.map(x => x[0]),
                   variable: Object.keys(VARS), tabla: [true, false]};
  // El sector y la cota de la portada (main.js los guarda): se abre donde se
  // estaba mirando. Allí la cota más baja se llama «baja»; aquí, «base».
  const GUARDA = {sector: 'cota.vista.sector', cota: 'cota.vista.cota'};
  const deGuardado = (k, v) => (k === 'cota' && v === 'baja' ? 'base' : v);
  const aGuardado = (k, v) => (k === 'cota' && v === 'base' ? 'baja' : v);
  function leeGuardado() {
    for (const [k, clave] of Object.entries(GUARDA)) {
      let v = null;
      try { v = deGuardado(k, localStorage.getItem(clave)); } catch { /* modo privado */ }
      if (VALIDOS[k].includes(v)) st[k] = v;
    }
  }
  function leeURL() {
    leeGuardado();
    const q = new URLSearchParams(location.search);
    for (const [k, c] of Object.entries(URL_CLAVES)) {
      if (!q.has(c)) continue;
      const v = k === 'tabla' ? q.get(c) === '1' : q.get(c);
      if (VALIDOS[k].includes(v)) st[k] = v;
    }
  }
  function escribeURL() {
    const q = new URLSearchParams(location.search);
    for (const [k, c] of Object.entries(URL_CLAVES)) {
      if (st[k] === DEFECTO[k]) q.delete(c);
      else q.set(c, k === 'tabla' ? '1' : st[k]);
    }
    const qs = q.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? '?' + qs : ''}${location.hash}`);
  }

  /* Flechas en los grupos de opción (las cuatro) y en las pestañas
     (izquierda y derecha), con Inicio y Fin. Se enfoca la opción nueva y se
     pulsa; el repintado devuelve el foco a la misma posición. */
  function teclas(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const b = e.target.closest && e.target.closest('[role="tab"], [role="radio"]');
    const grupo = b && b.closest('[role="tablist"], [role="radiogroup"]');
    if (!grupo) return;
    const pasos = grupo.getAttribute('role') === 'tablist'
      ? {ArrowRight: 1, ArrowLeft: -1} : {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1};
    const items = [...grupo.querySelectorAll('[role="tab"], [role="radio"]')];
    const k = items.indexOf(b);
    let j = null;
    if (e.key in pasos) j = (k + pasos[e.key] + items.length) % items.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = items.length - 1;
    if (j == null || j === k) return;
    e.preventDefault();
    items[j].focus();
    items[j].click();
  }

  /* Componente autónomo: se monta en cualquier contenedor y se repinta solo.
     No depende de la carcasa que lo aloje, así que vive igual en la landing
     (mundo/) que en la app de index.html. */
  // Al repintar con innerHTML el control pulsado desaparece; se anota su
  // posición entre los enfocables y se devuelve el foco al que la ocupa.
  const ENFOCABLES = 'a[href], button, input, select, summary, [tabindex]';
  function pinta() {
    if (!st.raiz || !st.raiz.isConnected) return;
    const a = document.activeElement;
    const pos = a && a !== st.raiz && st.raiz.contains(a)
      ? [...st.raiz.querySelectorAll(ENFOCABLES)].indexOf(a) : -1;
    st.raiz.innerHTML = html();
    if (pos >= 0) {
      const el = st.raiz.querySelectorAll(ENFOCABLES)[pos];
      if (el) el.focus({preventScroll: true});
    }
    requestAnimationFrame(montar);
  }
  function montarEn(el, opciones = {}) {
    if (!el) return;
    if (st.raiz !== el) el.addEventListener('keydown', teclas);
    st.raiz = el;
    st.cabecera = opciones.cabecera !== false;
    st.ancho = 0;
    pinta();
  }
  /* Otra estación con Modelos (Sierra Nevada): sus puntos, sus sectores y su
     fichero. Si el módulo no carga, se queda Baqueira, con su nombre. */
  async function ponEstacion() {
    let d;
    try { d = await import('./mundo/datos.js'); } catch { return; }
    const e = d.estacionCon('modelos');
    if (e.id === d.PILOTO) return;
    EST = {id: e.id, nombre: e.nombre, dir: e.datos.replace('../', ''), lat: e.lat, lon: e.lon, piloto: false};
    SECTORES = Object.entries(e.zonas[e.zona].sectores);
    VALIDOS.sector = SECTORES.map(x => x[0]);
    st.sector = DEFECTO.sector = SECTORES[0][0];
    document.title = `COTA: Modelos en ${e.nombre}`;
    NOTA.temperatura = NOTA.temperatura.replace('<b>medida</b> de COTA:', 'de COTA, <b>medida en el Pirineo</b>: allí');
  }
  // Montaje automático donde la página lo pida con data-cota-modelos.
  async function autoMontaje() {
    const el = document.querySelector('[data-cota-modelos]');
    await ponEstacion();
    leeURL();
    if (el) montarEn(el, {cabecera: el.dataset.cotaModelos !== 'sin-cabecera'});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMontaje);
  else autoMontaje();

  return {montarEn, pon, _st: st};
})();
