/* COTA · los mapas dentro de la página en el teléfono (Travesía y Planifica).
 *
 * Un mapa que responde a un solo dedo atrapa la página: se quiere bajar a
 * leer y lo que se mueve es el mapa. En pantalla estrecha:
 *   · un dedo mueve la página y dos, el mapa (gestos cooperativos de
 *     MapLibre; si se intenta con uno, el mapa lo dice);
 *   · «Ampliar mapa» lo abre a pantalla completa, donde un dedo sí lo mueve.
 * En el escritorio no cambia nada.
 */

export const DOS_DEDOS = 'Usa dos dedos para mover el mapa';

/** Textos de MapLibre en español (opción `locale` del mapa): el aviso de los
 *  dos dedos y lo que leen los lectores de pantalla en sus botones. */
export const LOCALE_GESTOS = {
  'AttributionControl.ToggleAttribution': 'Ver las fuentes del mapa',
  'NavigationControl.ZoomIn': 'Acercar',
  'NavigationControl.ZoomOut': 'Alejar',
  'NavigationControl.ResetBearing': 'Girar el mapa, volver al norte',
  'Map.Title': 'Mapa',
  'CooperativeGesturesHandler.MobileHelpText': DOS_DEDOS,
  'CooperativeGesturesHandler.WindowsHelpText': 'Usa Ctrl y la rueda para acercar el mapa',
  'CooperativeGesturesHandler.MacHelpText': 'Usa ⌘ y la rueda para acercar el mapa',
};

export class MapaMovil {
  /**
   * @param caja    lo que se amplía: el mapa con sus controles
   * @param boton   «Ampliar mapa» / «Cerrar mapa»
   * @param ancho   hasta qué ancho de pantalla vale (px)
   * @param fuera   elementos que siguen activos con el mapa ampliado
   * @param alCambiar(ampliado)
   */
  constructor({ caja, boton, ancho, fuera = [], alCambiar }) {
    Object.assign(this, { caja, boton, fuera, alCambiar });
    this.ampliado = false;
    this.ml = null;
    this.inertes = [];
    this.estrecha = matchMedia(`(max-width: ${ancho}px)`);
    this.estrecha.addEventListener('change', () => {
      if (!this.estrecha.matches) this.amplia(false);
      this.gestos();
    });
    boton.addEventListener('click', () => this.amplia(!this.ampliado));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.ampliado) this.amplia(false); });
    this.gestos();
  }

  /** ¿El dedo es para la página (y el mapa pide dos)? */
  get compartido() { return this.estrecha.matches && !this.ampliado; }

  /** El mapa de MapLibre, cuando esté. */
  ponMapa(ml) {
    this.ml = ml;
    this.gestos();
    // En el teléfono las fuentes se abren con su «i»: desplegadas tapaban el
    // mapa y «Ampliar mapa».
    if (this.estrecha.matches) {
      ml.once('load', () => this.caja.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    }
  }

  gestos() {
    this.caja.classList.toggle('is-compartido', this.compartido);
    this.ml?.cooperativeGestures?.[this.compartido ? 'enable' : 'disable']();
  }

  amplia(si) {
    if (si === this.ampliado) return;
    this.ampliado = si;
    this.caja.classList.toggle('is-ampliado', si);
    document.documentElement.classList.toggle('con-mapa-ampliado', si);
    this.boton.textContent = si ? 'Cerrar mapa' : 'Ampliar mapa';
    // Lo de detrás no se alcanza con el teclado ni con el lector de pantalla.
    for (const el of this.inertes) el.inert = false;
    this.inertes = [];
    if (si) {
      for (let n = this.caja; n && n !== document.body; n = n.parentElement) {
        for (const h of n.parentElement.children) {
          if (h === n || h.inert || this.fuera.includes(h)) continue;
          h.inert = true;
          this.inertes.push(h);
        }
      }
    }
    this.gestos();
    this.alCambiar?.(si);
    if (!si) this.boton.focus({ preventScroll: true });
  }
}
