/* Conexión: registra el service worker (sw.js, la web sigue a mano sin
 * cobertura) y avisa cuando no hay red, para que nadie tome por reciente una
 * previsión guardada. Lo cargan todas las páginas. */

const AVISO = 'Sin conexión. Ves lo último que se descargó en este dispositivo.';

function aviso() {
  let el = document.getElementById('sinConexion');
  if (!el) {
    el = document.createElement('p');
    el.id = 'sinConexion';
    el.className = 'mu-sinred';
    el.setAttribute('role', 'status');
    el.hidden = true;
    document.querySelector('.mu-cabecera')?.after(el);
  }
  return el;
}

function pinta() {
  const el = aviso();
  const sin = navigator.onLine === false;
  // El texto se pone al aparecer: un role=status sólo se anuncia si cambia.
  el.textContent = sin ? AVISO : '';
  el.hidden = !sin;
}

addEventListener('online', pinta);
addEventListener('offline', pinta);
pinta();

// En local (python -m http.server) también vale: localhost es contexto seguro.
if ('serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {
      /* sin service worker (modo privado, navegador antiguo): la web funciona igual con red */
    });
  });
}
