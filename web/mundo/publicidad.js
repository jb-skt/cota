/* COTA · huecos de publicidad (Google AdSense).
 *
 * Pedido por Javier el 2026-11-14. Cómo darse de alta y conectarlo, paso a
 * paso: docs/PUBLICIDAD.md.
 *
 * Mientras CLIENTE sea null no se carga nada de Google y los huecos siguen
 * ocultos: la página es la de siempre, sin cajas vacías ni cookies de
 * terceros. Con `?publi=prueba` se ven los huecos reservados (rotulados
 * «Hueco de prueba») para revisar dónde caen sin anuncios reales.
 *
 * Dónde hay hueco (atributo data-publi del <aside> en cada página):
 *   portada-medio   portada, entre «El día» y la previsión
 *   portada-final   portada, al final, antes del pie
 *   plan-final      plan del día, debajo del plan
 *   modelos-final   modelos, al final
 * Travesía y Planifica no llevan publicidad: son páginas de seguridad
 * (aludes) y un anuncio al lado de un aviso de aludes resta seriedad.
 *
 * El libro de marca no define un componente de publicidad: el hueco usa sus
 * tokens (papel, línea, acero) y la etiqueta «Publicidad», que exige AdSense
 * y que separa el anuncio de los datos de COTA.
 */

// El identificador de editor de AdSense: «ca-pub-» y 16 cifras. Lo da
// AdSense → Cuenta → Información de la cuenta. No es secreto: va en la página.
export const CLIENTE = 'ca-pub-3878334570711786';

// Un bloque de anuncio por hueco: el número de «data-ad-slot» que da AdSense
// al crear el bloque (Anuncios → Por bloque de anuncios → Display). Un hueco
// sin número se queda oculto.
export const BLOQUES = {
  'portada-medio': null,
  'portada-final': null,
  'plan-final': null,
  'modelos-final': null,
};

const prueba = new URLSearchParams(location.search).get('publi') === 'prueba';

function huecos() {
  return [...document.querySelectorAll('aside.mu-publi[data-publi]')];
}

function pintaPrueba() {
  for (const h of huecos()) {
    h.innerHTML = `<p class="mu-publi__etq">Publicidad</p>
      <div class="mu-publi__caja mu-publi__caja--prueba">Hueco de prueba «${h.dataset.publi}»: aquí irá un anuncio adaptable</div>`;
    h.hidden = false;
  }
}

/** El script de AdSense, después de que la página se haya pintado: pesa y no
 *  debe retrasar la montaña ni la previsión. */
function cargaScript() {
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(CLIENTE)}`;
    s.onload = ok;
    s.onerror = () => mal(new Error('AdSense no ha cargado (bloqueador o sin conexión)'));
    document.head.append(s);
  });
}

async function pintaAnuncios() {
  const conBloque = huecos().filter(h => BLOQUES[h.dataset.publi]);
  // Sin bloques también se carga: es lo que AdSense busca para verificar la
  // web durante el alta, y lo que usan sus anuncios automáticos si se activan.
  try { await cargaScript(); } catch { return; }       // con bloqueador, los huecos siguen ocultos
  for (const h of conBloque) {
    h.innerHTML = `<p class="mu-publi__etq">Publicidad</p>
      <div class="mu-publi__caja"><ins class="adsbygoogle" style="display:block"
        data-ad-client="${CLIENTE}" data-ad-slot="${BLOQUES[h.dataset.publi]}"
        data-ad-format="auto" data-full-width-responsive="true"></ins></div>`;
    h.hidden = false;
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { h.hidden = true; }
  }
}

function inicia() {
  if (prueba) { pintaPrueba(); return; }
  if (!CLIENTE) return;
  const luego = () => (window.requestIdleCallback ? requestIdleCallback(pintaAnuncios, { timeout: 4000 }) : setTimeout(pintaAnuncios, 1500));
  // Con la elección de estación delante (primera visita) no se pide nada a
  // Google: son 700 KB que compiten con la landing y su aviso de
  // consentimiento quedaría debajo del diálogo, sin poderse pulsar.
  if (document.documentElement.dataset.eleccion === 'primera') document.addEventListener('cota:eleccion-cerrada', luego, { once: true });
  else if (document.readyState === 'complete') luego(); else addEventListener('load', luego, { once: true });
}

inicia();
