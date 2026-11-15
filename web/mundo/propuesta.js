/* COTA · «Cómo se hace esta previsión», la franja de la portada.
 *
 * Tres hechos que distinguen a COTA, a la vista sin abrir Modelos: por
 * sector y cota, tres modelos en una previsión y el acierto medido. Los dos
 * primeros van escritos en index.html; el acierto sale de datos/acierto.json
 * (medicion/acierto.py, el mismo fichero que pinta Modelos) y sólo se enseña
 * si se ha podido leer: una cifra sin su medida no se escribe.
 */
const pct = v => `${Math.round(v)} %`;
const miles = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

async function inicia() {
  const el = document.getElementById('propAcierto');
  if (!el) return;
  let a;
  try {
    const r = await fetch(new URL('../datos/acierto.json', import.meta.url), { cache: 'no-cache' });
    if (!r.ok) return;
    a = await r.json();
  } catch { return; }
  const t = a?.cota?.temperatura, mejor = a?.mejor_modelo_solo;
  if (!t || t.acierto_2c_pct == null || !a.suficiente_para_decidir) return;
  const solo = mejor?.acierto_2c_pct != null && mejor.acierto_2c_pct < t.acierto_2c_pct
    ? ` El mejor modelo por separado, ${pct(mejor.acierto_2c_pct)}.` : '';
  el.innerHTML = `<b class="mu-prop__cifra">${pct(t.acierto_2c_pct)} de acierto</b>
    <span class="mu-prop__txt">Temperatura a 2 °C o menos de la medida.${solo}
      <small>${miles(t.n)} comparaciones en ${a.dias} días, ${a.estaciones} estaciones de Meteocat.
      <a href="modelos.html">Cómo se mide</a></small></span>`;
  el.hidden = false;
}

inicia();
