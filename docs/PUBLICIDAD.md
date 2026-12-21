# Publicidad en COTA (Google AdSense)

Preparado el 14 de noviembre de 2026, a petición de Javier. La web ya tiene
los huecos y el código; falta la cuenta de AdSense, que sólo puede abrir
Javier con sus datos.

## Estado de la cuenta (6 de diciembre de 2026)

- COTA pasa a la cuenta principal de Javier: **ID de editor
  `pub-3878334570711786`**, la misma de AdSense para YouTube. Javier eliminó
  la cuenta que se abrió el 2 de diciembre con su otro correo
  (`pub-7650511227252633`). La retención de pagos que tenía la principal ya
  no aparece en Pagos → AdSense (España) el 6 de diciembre.
- `CLIENTE` en `web/mundo/publicidad.js`, `web/ads.txt` y la metaetiqueta
  `google-adsense-account` de `web/index.html` llevan el ID de la cuenta
  principal.
- Los `BLOQUES` siguen en `null`: hasta que AdSense apruebe el sitio no hay
  bloques que crear, y los huecos siguen ocultos.
- Sitio **verificado** con la metaetiqueta y **revisión solicitada** el 6 de
  diciembre (estado «Preparando»). Cuando AdSense lo apruebe, siguen los
  pasos 6 y 8 de abajo.
- Anuncios automáticos (paso 7) y «Optimización automática»
  **desactivados** el 6 de diciembre, para que Google no pruebe anuncios
  fuera de los cuatro huecos.
- Mensaje de consentimiento RGPD **publicado** (paso 5) el 6 de diciembre.
  Google había creado uno por defecto, en inglés y sin «No consentir»; se
  ajustó: idioma por defecto español, nombre «COTA», enlace a
  `https://cotameteo.es/privacidad.html` y botón «No consentir» en todos los
  países, porque la AEPD pide que rechazar sea tan fácil como aceptar.
  Javier lo quiere **lo más pequeño posible**: todos los textos a 0,85em (el
  mínimo de AdSense; el cuerpo no baja más) y «Optimizar mensaje de solicitud
  de consentimiento» activado, porque es lo que permite a Google enseñar a
  parte de los visitantes una nota pequeña que no bloquea la página. No se
  puede fijar esa nota para todos: si se desactiva, sale siempre el grande.
- Política de privacidad completa (responsable Javier García, contacto
  cotameteo@gmail.com), indexable, en el mapa del sitio y enlazada desde el
  pie de todas las páginas.

## Rechazo del 16 de diciembre de 2026: «Contenido de poco valor»

AdSense rechazó `cotameteo.es`. La propiedad y `ads.txt` están bien; pide
contenido propio, mantenimiento continuo e interés de los usuarios, sin señalar
páginas. Lo que se encontró el 21 de diciembre: las seis páginas de estación
traían unas 67 palabras en el HTML, casi iguales (lo demás lo pinta
JavaScript); no había nada escrito sobre las estaciones ni sobre el método, y el
pie decía «Prototipo».

Lo que cambia la rama `contenido-adsense`:

- **Guía de cada estación** en su página, distinta en cada una: sectores,
  alturas, orientación de las laderas, qué mirar y acceso. El texto está en
  `pipeline/textos_estacion.mjs`, escrito a mano; las cifras salen de los datos.
- **Previsión de tres días escrita en el HTML**, con su fecha. Se rehace en cada
  actualización y no se publica si tiene más de 24 h.
- **`como-funciona.html`** (método, acierto medido, límites) y
  **`quien-hace-cota.html`** (responsable, contacto), enlazadas desde el pie.
- Texto propio en Plan y Modelos, y el pie sin «Prototipo».

Una estación nueva necesita su texto: sin él, `paginas_estacion.mjs` se para y
`tests/textos_estacion.test.mjs` falla.

**Antes de pulsar «Solicitar revisión»**: publicar esto, dar de alta la web en
Google Search Console, comprobar que las páginas están indexadas y esperar unas
semanas con visitas. Nada de esto garantiza el aprobado: el interés de los
usuarios no se mide todavía (COTA no cuenta visitas).

## Google Ads no, AdSense sí

- **Google Ads** es para **anunciarse**: se paga para que COTA salga en
  Google. Sirve más adelante para captar usuarios, no para ganar dinero.
- **Google AdSense** es para **poner anuncios en tu web** y cobrar por ellos.
  Es lo que hace falta aquí.

## Qué hay ya en la web

| Hueco | Página | Dónde |
|---|---|---|
| `portada-medio` | Portada | Entre «El día» y la previsión |
| `portada-final` | Portada | Al final, antes del pie |
| `plan-final` | Plan del día | Debajo del plan |
| `modelos-final` | Modelos | Al final |

- Ningún anuncio en el hero, en la sección de un sector ni junto a los
  controles: AdSense penaliza los clics por error, y la montaña es el
  producto.
- **Travesía y Planifica no llevan publicidad**: son páginas con avisos de
  aludes.
- Cada hueco lleva la etiqueta «Publicidad», que AdSense permite y que separa
  el anuncio de los datos de COTA. El libro de marca no define un componente
  de publicidad; el hueco usa sus tokens.
- Todo está en `web/mundo/publicidad.js`. Mientras `CLIENTE` sea `null` no se
  carga nada de Google y los huecos están ocultos.
- **Para ver dónde caen** sin anuncios reales: añadir `?publi=prueba` a la
  dirección (`/?publi=prueba`, `/plan.html?publi=prueba`,
  `/modelos.html?publi=prueba`).
- El script de Google se carga cuando la página ya se ha pintado, para no
  frenar la montaña. Con un bloqueador de anuncios, los huecos siguen ocultos.

## Lo que hace falta antes de pedir el alta

1. **Dominio propio.** AdSense pide demostrar que la web es tuya y poner un
   fichero `ads.txt` en la raíz del dominio. Con `web-six-tan-25.vercel.app`
   no se puede, porque `vercel.app` es de Vercel. Es el punto 1 de
   `docs/REVISION_USABILIDAD_2026-11-14.md`.
2. **Política de privacidad**, enlazada desde el pie. AdSense pone cookies de
   terceros: hay que decir qué se guarda, para qué y quién lo trata (Google).
   Conviene que la revise alguien con criterio legal.
3. **Aviso de consentimiento de cookies.** En la UE AdSense exige una
   plataforma de consentimiento certificada por Google. La más sencilla es la
   del propio AdSense (paso 5 de abajo): es gratis y no necesita código,
   porque viaja con el mismo script.
4. **Contenido suficiente y propio.** COTA lo tiene: AdSense revisa que la
   web no sea una página vacía o copiada.

## Paso a paso

1. **Alta.** Entrar en <https://adsense.google.com> con tu cuenta de Google y
   pulsar «Empezar». Pide la dirección de la web (el dominio propio), el país
   y los datos de pago. Eso lo haces tú; Claude no debe meter datos
   personales ni de pago.
2. **Tu identificador.** En AdSense → Cuenta → Información de la cuenta sale
   el «ID de editor», con la forma `pub-1234567890123456`. Ponerlo en
   `web/mundo/publicidad.js`:

   ```js
   export const CLIENTE = 'ca-pub-1234567890123456';
   ```

   Con eso el script de AdSense sale en todas las páginas con hueco. Es el
   código de verificación que pide el alta («Conectar el sitio»: elegir la
   opción del fragmento de código, que ya está puesto).
3. **El fichero `ads.txt`.** Crear `web/ads.txt` con una sola línea (con tu
   número):

   ```text
   google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0
   ```

   Vercel lo sirve en `https://tudominio/ads.txt`, que es donde lo busca
   AdSense.
4. **Publicar y pedir la revisión.** Subir los cambios (el workflow publica
   solo, o `gh workflow run prevision.yml --repo jb-skt/cota`) y en AdSense
   pulsar «Solicitar revisión». Tarda de unos días a unas semanas. Mientras,
   los huecos siguen ocultos.
5. **Consentimiento.** En AdSense → Privacidad y mensajes → RGPD, crear el
   mensaje de consentimiento (idioma español, enlace a la política de
   privacidad) y publicarlo. Sale solo a los visitantes de la UE.
6. **Los bloques de anuncios.** Ya aprobado, en AdSense → Anuncios → Por
   bloque de anuncios → Anuncios de display, crear cuatro bloques
   adaptables, uno por hueco, con el mismo nombre (`portada-medio`…). Cada
   uno da un número `data-ad-slot`; ponerlo en `publicidad.js`:

   ```js
   export const BLOQUES = {
     'portada-medio': '1234567890',
     'portada-final': '2345678901',
     'plan-final': '3456789012',
     'modelos-final': '4567890123',
   };
   ```

   Un hueco sin número se queda oculto: se pueden activar de uno en uno.
7. **Anuncios automáticos: desactivados.** En AdSense → Anuncios → Por sitio,
   dejar apagados los «Anuncios automáticos». Si no, Google pone anuncios
   donde quiere, también encima de la montaña.
8. **Comprobar.** Abrir la web sin bloqueador. Los primeros días el hueco
   puede salir en blanco hasta que AdSense tenga anuncios para él.

## Alternativas

- **Patrocinio directo**: tiendas de alquiler, escuelas o alojamientos del
  Val d'Aran. Suele pagar más que AdSense con poco tráfico, no necesita
  aviso de cookies y se elige qué marcas salen. El mismo hueco sirve con una
  imagen y un enlace; habría que añadir ese tipo a `publicidad.js`.
- **Redes de anuncios con gestión** (Ezoic, Mediavine, Raptive): sacan más por
  visita, pero piden un mínimo de tráfico mensual. Se mira cuando lo haya.

## Lo que hay que vigilar

- **Rendimiento.** El script de AdSense pesa y se lleva parte del procesador.
  Medir la fluidez del cielo en un teléfono con anuncios reales.
- **No pulsar tus propios anuncios** ni pedir a nadie que lo haga: AdSense
  cierra la cuenta.
