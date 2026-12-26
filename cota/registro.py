"""Registro de fuentes de COTA.

Esto es el entregable que faltaba del paso 1 y del que depende todo lo demás:
**qué fuentes podemos usar y bajo qué condiciones**.

Una fuente no se conecta hasta que su licencia está verificada. El campo
`verificado_en` dice cuándo se comprobó y `evidencia` de dónde salió el texto.
Si una fuente no está aprobada, el orquestador se niega a ingerirla.
"""
from __future__ import annotations

from dataclasses import dataclass


APROBADA = "aprobada"
PENDIENTE = "pendiente_de_verificar"
RECHAZADA = "rechazada"
SOLO_DESARROLLO = "solo_desarrollo"


@dataclass(frozen=True)
class Fuente:
    provider_id: str
    nombre: str
    organismo: str
    url_base: str
    licencia: str
    estado: str
    atribucion_requerida: str
    redistribucion: str
    autenticacion: str
    formato: str
    actualizacion: str
    verificado_en: str
    evidencia: str
    notas: str = ""
    modelos: tuple[str, ...] = ()
    # El TEXTO que se enseña al usuario como atribución. Es distinto de
    # `atribucion_requerida`, que describe la obligación para quien desarrolla.
    # Mezclarlos ya pasó: la app llegó a pintar «Obligatoria por DOS vías
    # independientes» como cita del DWD.
    cita: str = ""


FUENTES: dict[str, Fuente] = {
    # ------------------------------------------------------------ APROBADAS
    "ecmwf": Fuente(
        provider_id="ecmwf",
        cita="ECMWF · IFS (CC BY 4.0)",
        nombre="ECMWF Open Data (IFS)",
        organismo="European Centre for Medium-Range Weather Forecasts",
        url_base="https://data.ecmwf.int/forecasts",
        licencia="CC-BY-4.0 + ECMWF Terms of Use",
        estado=APROBADA,
        atribucion_requerida=(
            "Generated using Copernicus/ECMWF data. "
            "Citar ECMWF como origen y enlazar a la licencia CC-BY-4.0."),
        redistribucion="Permitida, incluido uso comercial, con atribución",
        autenticacion="Ninguna",
        formato="GRIB2, con fichero .index para descarga por rangos de bytes",
        actualizacion="4 pasadas diarias (00/06/12/18 UTC)",
        verificado_en="2026-10-14",
        evidencia=("https://www.ecmwf.int/en/forecasts/datasets/open-data — "
                   "texto comprobado: «Their use is governed by the Creative "
                   "Commons CC-BY-4.0 licence and the ECMWF Terms of Use. This "
                   "means that the data may be redistributed and used "
                   "commercially, subject to appropriate attribution»"),
        notas=("El .index permite pedir sólo los campos necesarios por rango "
               "de bytes. Aun así cada campo es global: ~650 KB por variable "
               "y paso, sin recorte por área. Es el coste de descarga "
               "dominante del sistema. El perfil vertical añade 6 campos "
               "(t y gh en 925/850/700 hPa) = ~3,2 MB por paso, y la "
               "orografía 0,9 MB una vez por pasada. Medido en el .index de "
               "la pasada 2026-10-14 00Z. "
               "LÍMITE DE RITMO: data.ecmwf.int devuelve HTTP 429 «Too Many "
               "Requests» SIN cabecera `Retry-After` cuando se supera su "
               "cuota, y no cedió en 20 minutos tras descargar ~20 MB el "
               "2026-10-14. No está documentado cuál es el umbral. La caché "
               "en disco del cliente HTTP es la única mitigación. "
               "NIVELES: el IFS abierto publica 1000, 925, 850, 700, 600, "
               "500… NO publica 900 hPa, que es el que da el GFS. "
               "RÉPLICAS: desde el 2026-10-15 se descarga primero de "
               "https://storage.googleapis.com/ecmwf-open-data, la réplica en "
               "Google Cloud que el ECMWF enumera en su página de open data "
               "(«replicated and available on major public cloud platforms»); "
               "mismos ficheros, mismo conjunto CC-BY-4.0. La página no repite "
               "la licencia para la copia; la de AWS sí lo hace («This ECMWF "
               "data is published under a Creative Commons Attribution 4.0 "
               "International license», registry.opendata.aws/ecmwf-forecasts). "
               "Orden: Google, portal, AWS (AWS daba 503 «Slow Down» incluso "
               "en serie el 2026-10-15). "
               "HORIZONTE: 00/12Z cada 3 h hasta 144 h y cada 6 h hasta "
               "360 h; 06/18Z sólo hasta 144 h (comprobado el 2026-10-15). "
               "Por eso COTA sólo ingiere las 00/12Z."),
        modelos=("ifs_oper_0p25",),
    ),
    "noaa": Fuente(
        provider_id="noaa",
        cita="NOAA/NCEP · GFS",
        nombre="NOAA NCEP GFS (NOMADS)",
        organismo="National Oceanic and Atmospheric Administration, EE. UU.",
        url_base="https://nomads.ncep.noaa.gov",
        licencia="Dominio público (obra del Gobierno de EE. UU.)",
        estado=APROBADA,
        atribucion_requerida=(
            "No obligatoria por licencia, pero se cita NOAA/NCEP por "
            "transparencia. Prohibido presentarlo como obra propia o sugerir "
            "respaldo oficial de NOAA."),
        redistribucion="Libre",
        autenticacion="Ninguna",
        formato="GRIB2 mediante el filtro de NOMADS (subconjunto geográfico)",
        actualizacion="4 pasadas diarias (00/06/12/18 UTC)",
        verificado_en="2026-10-14",
        evidencia=("https://www.weather.gov/disclaimer — texto comprobado: "
                   "«The information on National Weather Service (NWS) Web "
                   "pages are in the public domain, unless specifically noted "
                   "otherwise, and may be used without charge for any lawful "
                   "purpose so long as you do not: 1) claim it is your own»"),
        notas=("ATENCIÓN: NOAA retiró el servicio OPeNDAP de NOMADS "
               "(Service Change Notice 25-81), comprobado el 2026-10-14. El "
               "acceso sin GRIB ya no existe; se usa el filtro GRIB2, que "
               "además permite recortar por área y sale muy barato: ~255 "
               "bytes por variable y paso para el recorte del Pirineo."),
        modelos=("gfs_0p25",),
    ),

    # ----------------------------------------------------- NO VERIFICADAS
    "dwd": Fuente(
        provider_id="dwd",
        cita="Deutscher Wetterdienst (DWD) · ICON-EU (CC BY 4.0)",
        nombre="DWD Open Data (ICON-EU)",
        organismo="Deutscher Wetterdienst",
        url_base="https://opendata.dwd.de/weather/nwp",
        licencia="CC-BY-4.0 (aviso legal del DWD) + DWD-Gesetz §7 Quellenschutz",
        estado=APROBADA,
        atribucion_requerida=(
            "Obligatoria por DOS vías independientes. Licencia: CC-BY-4.0 "
            "exige citar la fuente. Y la ley alemana: el DWD-Gesetz §7 "
            "(Quellenschutz) permite distribuir datos del DWD «sólo si se "
            "nombra la fuente», con independencia de la licencia. Se cita "
            "«Deutscher Wetterdienst (DWD)» con el modelo (ICON-EU) y la hora "
            "de la pasada. Si el dato se modifica —y el descenso por altitud "
            "lo modifica— hay que señalarlo: el contrato ya lo hace con "
            "`derivation_method`."),
        redistribucion="Permitida, incluido uso comercial, con atribución (CC-BY-4.0)",
        autenticacion="Ninguna: acceso sin registro, confirmado",
        formato="GRIB2 sin comprimir, un fichero por campo y paso, en la malla nativa",
        actualizacion="8 pasadas diarias (00/03/06/09/12/15/18/21 UTC)",
        verificado_en="2026-10-14",
        evidencia=(
            "Aviso legal del DWD leído el 2026-10-14 en "
            "https://www.dwd.de/EN/service/legal_notice/legal_notice_node.html "
            "— texto comprobado: «All open spatial data and spatial data "
            "services of the DWD as well as all DWD services that are defined "
            "as high-value datasets» pueden reutilizarse «under the Creative "
            "Commons licence conditions CC BY 4.0 providing the source is "
            "acknowledged». CC-BY-4.0 autoriza expresamente uso comercial y "
            "redistribución con atribución, igual que el ECMWF. "
            "El README de opendata.dwd.de confirma «DWD offers weather and "
            "climate data free of charge on its Open Data server» y «Access "
            "is granted without registration», y remite a ese aviso legal "
            "como condiciones completas. La obligación de citar la fuente la "
            "impone además el DWD-Gesetz §7 (Quellenschutz)."),
        notas=(
            "CUIDADO CON NO CONFUNDIR DOS COSAS, porque ya pasó: el DWD "
            "también vende SERVICIOS de geodatos a medida, con acuerdo escrito "
            "y contraprestación (su cláusula 12 exige acuerdo de pago para "
            "redistribuir). Eso NO son estos datos. El servidor de datos "
            "abiertos es lo que cubre el CC-BY-4.0 del aviso legal, y es lo "
            "único que se usa. "
            "NO LOCALIZADO: la página «Rules and templates for acknowledging "
            "the DWD as source», a la que enlaza el aviso legal, devuelve 404 "
            "y no aparece en búsqueda. Así que la FORMA EXACTA de la "
            "plantilla de cita no está verificada; se usa la que exige "
            "CC-BY-4.0 (fuente, licencia y aviso de modificación), que la "
            "cumple en cualquier caso. Conviene confirmarla antes de publicar. "
            "ESTRUCTURA comprobada en el servidor: un fichero por campo, paso "
            "y nivel; `hsurf` es campo invariante y se publica una vez por "
            "pasada; el perfil vertical llega a 900, 875, 850, 825, 800, 775 "
            "y 700 hPa, más denso que GFS (900/850/700) o IFS (925/850/700). "
            "Publica además `vis` (visibilidad), `snowlmt` (cota de nieve) y "
            "`hzerocl` (isocero), que hoy el producto ESTIMA. "
            "LÍMITE REAL: el servidor conserva sólo la ÚLTIMA pasada de cada "
            "hora, así que NO hay histórico. No se puede validar hacia atrás "
            "como con el GFS; hay que acumular desde hoy. "
            "COSTE: no hay recorte por área ni por rangos de bytes, y cada "
            "campo es europeo (~1 MB comprimido). Es el precio de un modelo a "
            "7 km, cuatro veces más fino que GFS o IFS."),
        modelos=("icon_eu",),
    ),
    "meteofrance": Fuente(
        provider_id="meteofrance",
        nombre="Météo-France AROME / ARPEGE",
        organismo="Météo-France",
        url_base="https://public-api.meteofrance.fr",
        licencia="Por verificar (el token es de tipo PRODUCTION)",
        estado=PENDIENTE,
        atribucion_requerida="Por determinar",
        redistribucion="Por determinar",
        autenticacion="Token JWT en cabecera `apikey`. OBTENIDO el 2026-10-14, "
                      "válido 3 años (caduca 2029-10-14), cuota 50 peticiones/min",
        formato="GRIB2 vía WCS 2.0.1 / imágenes vía WMS 1.3.0",
        actualizacion="Pasadas cada 3 h; 5.610 coberturas publicadas",
        verificado_en="2026-10-14 (acceso parcial)",
        evidencia=("Token válido y suscripción a AROME 1.0 confirmada. "
                   "GetCapabilities y DescribeCoverage responden HTTP 200. "
                   "Dominio 37,5–55,4 N / −12–16 E: Baqueira DENTRO. "
                   "Paso de rejilla 0,01° (~1,1 km), 25 veces más fino que "
                   "GFS/IFS a 0,25°."),
        notas=("BLOQUEO ACTIVO Y DIAGNOSTICADO (2026-10-14). NO es el modo de "
               "autenticación: probados los dos que ofrece el portal, API Key "
               "en cabecera `apikey` y OAuth2 vigente en `Authorization: "
               "Bearer`, y ambos dan el mismo fallo. Tampoco es el producto: "
               "falla igual en AROME, en Analyse AROME (PAAROME) y en ARPEGE. "
               "Tampoco es el formato: con y sin `format` el resultado es el "
               "mismo. Ni el transporte: la documentación oficial permite "
               "mandar el token en cabecera o como parámetro de consulta "
               "(`?tokenOauth2=` y `?apikey=` codificado), y las dos vías dan "
               "el mismo fallo. Y no es el protocolo: WMS GetMap devuelve "
               "«Runtime Error». En la MISMA petición y con el MISMO token, "
               "GetCapabilities responde 200 con 1,9 MB. Conclusión: el "
               "gateway autentica y autoriza correctamente, y lo que falla es "
               "el backend que sirve los datos. Es incidencia de "
               "Météo-France. Detalle: GetCoverage (WCS) "
               "devuelve 404 «Synopsis backend error» (código 868404) y GetMap "
               "(WMS) devuelve 404 «No matching resource found», probados el "
               "2026-10-14 con 3 pasadas distintas y 5 combinaciones de "
               "parámetros. Los metadatos SÍ se sirven. No se puede distinguir "
               "desde fuera si es una incidencia del gateway de Météo-France o "
               "si la descarga de datos requiere una activación aparte en el "
               "portal. Sin resolverlo no se conecta: el conector no se da por "
               "bueno con metadatos."),
        modelos=("arome_0025", "arpege_01"),
    ),
    "meteocat": Fuente(
        provider_id="meteocat",
        cita="Generalitat de Catalunya · Departament de Territori, Habitatge i Transició Ecològica (Meteocat, XEMA)",
        nombre="Meteocat XEMA (observación, red automática)",
        organismo="Servei Meteorològic de Catalunya · Generalitat de Catalunya",
        url_base="https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json",
        licencia="Llicència oberta d'ús d'informació - Catalunya",
        estado=APROBADA,
        atribucion_requerida=(
            "Obligatoria y con forma fijada por la licencia: «Generalitat de "
            "Catalunya. Departament de Territori, Habitatge i Transició "
            "Ecològica» (METEOCAT). Obligatorio además INFORMAR DE LA FECHA DE "
            "ÚLTIMA ACTUALIZACIÓN del dato. Prohibido alterar el contenido o "
            "desnaturalizar el sentido de la información."),
        redistribucion=("Permitida, incluidas obras derivadas, para todo el "
                        "mundo y sin límite temporal. La licencia no excluye "
                        "el uso comercial, pero tampoco lo menciona de forma "
                        "literal: ver nota."),
        autenticacion="Ninguna: portal de datos abiertos (Socrata), sin clave",
        formato="JSON",
        actualizacion="Continua, resolución semihoraria",
        verificado_en="2026-10-14",
        evidencia=(
            "Metadatos del conjunto nzvn-apee leídos el 2026-10-14: "
            "attribution «Departament de Territori, Habitatge i Transició "
            "Ecològica», licenseId SEE_TERMS_OF_USE, provenance «official», y "
            "attributionLink a la página de licencias de la Generalitat. Texto "
            "literal de esa página: «La Llicència oberta d\u2019ús "
            "d\u2019informació - Catalunya és un acord de llicència que permet "
            "els usuaris compartir, modificar i utilitzar lliurement aquesta "
            "informació»; permite «La reutilització de la informació. La "
            "distribució i la comunicació pública de la informació. La "
            "transformació de la informació per fer-ne obres derivades, per a "
            "tot el món i sense cap limitació temporal»; condiciones: «No es "
            "pot alterar el contingut de la informació. No es pot "
            "desnaturalitzar el sentit de la informació. Cal citar la font [...] "
            "S\u2019ha d\u2019informar de la darrera data d\u2019actualització "
            "de la informació»."),
        notas=(
            "OBSERVACIÓN, no modelo: es la red de estaciones automáticas, el "
            "termómetro contra el que se valida la previsión. Ocho estaciones "
            "alrededor de Baqueira de 1.002 a 2.519 m. Es la fuente de "
            "`validacion_descenso.py`, que midió la mejora del descenso por "
            "altitud (MAE 2,83 → 1,66 °C). Las marcas temporales son UTC, "
            "COMPROBADO midiendo el máximo de irradiancia (11:30-12:00 de la "
            "marca; el mediodía solar en Bonaigua es a las 11:56 UTC). "
            "MATIZ DE LICENCIA: el texto autoriza reutilización, "
            "redistribución y obras derivadas sin limitación temporal y sin "
            "excluir el uso comercial, pero no dice «comercial» de forma "
            "literal en la concesión, a diferencia de ECMWF o AEMET. Para "
            "validación interna está fuera de duda. Antes de REPUBLICAR la "
            "observación en el producto hay que confirmarlo por escrito con "
            "Meteocat."),
        modelos=(),
    ),
    "meteocat_api": Fuente(
        provider_id="meteocat_api",
        cita="Predicció: Servei Meteorològic de Catalunya (Meteocat) · predicció municipal horària de Naut Aran",
        nombre="Meteocat API (predicción municipal horaria)",
        organismo="Servei Meteorològic de Catalunya · Generalitat de Catalunya",
        url_base="https://api.meteo.cat/pronostic/v1/municipalHoraria/250254",
        licencia="Condiciones de uso de la API del SMC (alta personal, no licencia abierta)",
        estado=APROBADA,
        atribucion_requerida=(
            "Obligatoria: lo publicado tiene que llevar una referencia explícita "
            "al producto y a la procedencia de los datos (SMC), y hay que "
            "INFORMAR AL SMC de la publicación. Prohibido alterar el contenido."),
        redistribucion=("Sólo como parte del producto declarado en el alta y con "
                        "la cita; no se pueden dar los datos a terceros, ni "
                        "total ni parcialmente. La rama `verificacion` donde se "
                        "archivan es privada."),
        autenticacion="Clave personal en la cabecera X-Api-Key (METEOCAT_API_KEY), válida hasta el 31-10-2027",
        formato="JSON",
        actualizacion="Predicción a 3 días, hora a hora; Meteocat no da hora de emisión",
        verificado_en="2026-10-21",
        evidencia=(
            "Correo de alta del SMC a Javier (octubre de 2026). Cupos: predicción "
            "100 consultas al mes, XEMA 750, XDDE 250, hasta el 31-10-2027; "
            "/quotes/v1/consum-actual (comprobado el 2026-10-21, no gasta "
            "consulta) añade «Quota» 300 y «Referència Bàsic» 2000. Condiciones "
            "del correo: «No difondre a tercers, total ni parcialment, la "
            "informació rebuda de l\u2019SMC», «No alterar el contingut de la "
            "informació facilitada» y, en caso de difusión, «referència "
            "explícita que indiqui el producte i la procedència de les dades i "
            "s\u2019informarà a l\u2019SMC de la seva publicació»."),
        notas=(
            "Predicción ELABORADA para un punto (el del municipio, 1.253 m en el "
            "MDT05), sin perfil vertical: no entra en la mediana de COTA, se "
            "enseña al lado de COTA en el mismo punto. Se consulta todo el año "
            "mientras valga la clave, sin pasar del cupo (cota/meteocat.py → "
            "se_consulta, pipeline/meteocat.py → sobra_cupo). No se publica "
            "ningún valor hasta que Javier informe al SMC "
            "(pipeline/meteocat.py → COMUNICADO_AL_SMC)."),
    ),
    "aemet": Fuente(
        provider_id="aemet",
        cita="AEMET",
        nombre="AEMET OpenData",
        organismo="Agencia Estatal de Meteorología",
        url_base="https://opendata.aemet.es/opendata",
        licencia="Reutilización libre (Ley 37/2007, modificada por la 18/2015)",
        estado=APROBADA,
        atribucion_requerida=("Citar AEMET como fuente y la fecha de la última "
                              "actualización. No desnaturalizar el dato ni "
                              "sugerir que AEMET respalda el uso que se le da."),
        redistribucion="Permitida, incluido uso comercial",
        autenticacion="Requiere clave de API (gratuita)",
        formato="JSON (predicción elaborada), no GRIB de modelo",
        actualizacion="Según producto",
        verificado_en="2026-10-14",
        evidencia=("Nota legal de AEMET leída el 2026-10-14: «Las condiciones "
                   "generales recogidas en la presente nota legal permiten la "
                   "reutilización de los documentos sometidos a ellas para "
                   "fines comerciales y no comerciales» y «cesión gratuita y "
                   "no exclusiva de los derechos de propiedad intelectual»."),
        notas="Útil para observación y predicción elaborada en España, no "
              "como modelo numérico comparable a IFS o GFS.",
    ),

    # ------------------------------------------------- PENDIENTES
    "saih_ebro": Fuente(
        provider_id="saih_ebro",
        cita="SAIH Ebro · Confederación Hidrográfica del Ebro (datos provisionales)",
        nombre="SAIH Ebro · telenivómetros (observación en Formigal-Panticosa)",
        organismo="Confederación Hidrográfica del Ebro (MITECO)",
        url_base="https://www.saihebro.com/tiempo-real/mapa-telenivometros-TN1-pirineos",
        licencia=("Aviso legal de la CHE (Ley 37/2007): reproducción autorizada "
                  "citando el origen, salvo que se indique lo contrario"),
        estado=PENDIENTE,
        atribucion_requerida="Citar SAIH Ebro / Confederación Hidrográfica del Ebro.",
        redistribucion=("Autorizada citando el origen según el aviso genérico; sin "
                        "licencia específica para los datos ni para su uso automático"),
        autenticacion="Ninguna para el tiempo real de la web",
        formato=("JSON interno de la web (api/ficha/procesarTablaValoresActuales"
                 "?estacion=N014, getDatosMinigraficaSenal?tag=…), sin documentar"),
        actualizacion="Cada 15 min (temperatura, viento, presión); el equivalente en agua, más espaciado",
        verificado_en="2026-10-27",
        evidencia=(
            "Es la única observación abierta encontrada DENTRO de Formigal-Panticosa "
            "(la XEMA es sólo de Cataluña). Mirado el 2026-10-27: "
            "N014 Sarrios-Formigal (Sallent de Gállego; UTM 30 713384/4737624 → "
            "42,7615 N −0,3922; 1.800 m, junto al núcleo de El Cantal, sector "
            "Izas-Sarrios) publica temperatura, viento, racha, dirección, presión y "
            "equivalente en agua de la nieve, pero NO altura de nieve. "
            "N002 Izas (Canfranc; 710242,6/4735937 → 42,7471 N −0,4312; 2.080 m, "
            "al oeste del sector de Izas) tiene la señal de altura de nieve, vacía "
            "ese día. N004 Bachimaña (Panticosa, sobre el balneario) marcaba 119 cm "
            "con 0,4 mm de agua: incoherente en octubre; hay que medir el ruido antes "
            "de fiarse. Aviso legal: https://www.chebro.es/web/guest/aviso-legal — "
            "«Salvo que se indique lo contrario, la reproducción queda autorizada "
            "siempre que se cite su origen»; los datos «se ofrecen únicamente a "
            "título informativo y no tienen carácter oficial» y el SAIH los rotula "
            "«provisionales y sujetos a revisión». AEMET (licencia aprobada) no se ha "
            "podido mirar: sin AEMET_API_KEY en .env no hay inventario de estaciones."),
        notas=(
            "PENDIENTE por tres motivos: (1) el aviso de la CHE es el genérico del "
            "portal, no una licencia de datos; hay que confirmar por escrito con el "
            "SAIH Ebro que se puede leer su API interna de forma automática y "
            "republicar; (2) www.saihebro.com sirve la cadena de certificados "
            "incompleta y la descarga desde Python falla con certifi: hay que "
            "añadir el certificado intermedio a mano, no desactivar la "
            "verificación; (3) Sarrios no mide altura de nieve, así que aunque se "
            "apruebe, la nieve acumulada de Formigal sigue siendo «sin datos» hasta "
            "validar Izas o Bachimaña (medir su ruido como se hizo con Bonaigua). "
            "Mientras tanto, la previsión de Formigal sale sin `observado` y con "
            "`nieve_suelo` «sin datos» (pipeline/export_prevision.py)."),
    ),

    # Aprobada por Javier el 2026-11-28 («Sí, apruébala»), sin licencia
    # publicada que lo prohíba ni la permita: si Aramón pide otra cosa, se
    # vuelve a PENDIENTE y la web enseña otra vez el enlace al parte.
    "aramon_parte": Fuente(
        provider_id="aramon_parte",
        cita="Parte de nieve de Formigal-Panticosa (Aramón)",
        nombre="Parte de nieve de Formigal-Panticosa (espesor, apertura)",
        organismo="Aramón Montañas de Aragón, S.A. (Formigal, S.A.U.)",
        url_base="https://www.aramon.com/formigal-panticosa/partes/parteNieve",
        licencia=("Sin licencia publicada: el aviso legal y la información legal de "
                  "aramon.com no dicen nada sobre reproducir sus datos; la página de "
                  "términos de uso que enlaza el pie da 404 (2026-11-28)"),
        estado=APROBADA,
        atribucion_requerida="Citar el parte de la estación y enlazarlo.",
        redistribucion="Sin condiciones publicadas: por confirmar con Aramón (info@aramon.com).",
        autenticacion=("Ninguna: HTML servido por la propia página (sin JSON detrás), "
                       "200 a cualquier User-Agent; robots.txt «User-agent: * / Allow: /» "
                       "(comprobado el 2026-11-28)."),
        formato=("HTML: «Emitido a las HH:MM h del D de mes de AAAA», etiqueta de "
                 "estado (abierta/cerrada) y la franja «Live» (remontes, km, pistas, "
                 "temperatura, espesor de nieve mín./máx.)"),
        actualizacion="Diaria en temporada; cerrada, cuando cambia algo (el 26-nov-2026 fue el último)",
        verificado_en="2026-11-28",
        evidencia=("Página del parte leída el 2026-11-28 en el navegador y con curl "
                   "(tests/fixtures/aramon_parte_cerrada.html); robots.txt; "
                   "https://www.aramon.com/aviso-legal.html e informacion-legal.html. "
                   "Aprobada por Javier el 2026-11-28 a la vista de todo ello."),
        notas=("Es lo que sustituye a «sin datos» en la nieve acumulada de Formigal "
               "mientras no haya sensor abierto (saih_ebro). Lector en "
               "cota/parte_aramon.py, descarga en pipeline/parte_aramon.py, uso en "
               "pipeline/export_prevision.py → nieve_aramon. Una petición por "
               "actualización y, con visitas, una cada 3 min (web/api/parte-aramon.mjs). Con la estación abierta la "
               "página aún no se ha visto: el lector sólo lee la cabecera y la "
               "franja «Live», y la descarga guarda el HTML crudo para completarlo."),
    ),

    # Aprobada por Javier el 2026-12-14 («publica sin autorización») A PESAR de
    # que el aviso legal de ATUDEM (§4) pide autorización escrita para
    # reproducir sus contenidos: la misma decisión que con las webcams de
    # Baqueira. Se le pide el permiso a la vez (docs/AUTORIZACIONES.md). Si
    # ATUDEM pide otra cosa, se pasa a PENDIENTE y no se pide nada más.
    "atudem_parte": Fuente(
        provider_id="atudem_parte",
        cita="Parte de nieve de ATUDEM",
        nombre="Parte de nieve de ATUDEM (resumen por estación: apertura, remontes, pistas, km, espesor)",
        organismo="Asociación Turística de Estaciones de Esquí y Montaña (ATUDEM)",
        url_base="https://www.atudem.es/20151009/Partes-nieve.aspx",
        licencia=("Sin licencia: aviso legal de atudem.es (§4, propiedad intelectual): la "
                  "reproducción total o parcial y el uso «requiere en todo caso de previa "
                  "autorización escrita»"),
        estado=APROBADA,
        atribucion_requerida="Citar el parte de ATUDEM y enlazarlo.",
        redistribucion=("Prohibida sin autorización escrita según su aviso legal. Publicado "
                        "por decisión de Javier del 2026-12-14; autorización pedida a "
                        "presidencia@atudem.es (docs/AUTORIZACIONES.md)."),
        autenticacion=("Ninguna: HTML servido por su servidor, 200 a cualquier User-Agent; "
                       "robots.txt «User-agent: * / Disallow:» vacío (comprobado el 2026-12-14)."),
        formato=("HTML: «Última actualización HH:MM» (sin fecha) y una fila por estación con "
                 "estado (title Abierta/Cerrada), remontes, pistas y km abiertos y totales, "
                 "espesor mín./máx., tipo de nieve y observaciones"),
        actualizacion=("La página se rehace varias veces al día; su hora es ésa, una para todas las "
                       "estaciones, y no la de cada parte (docs/PARTE.md, 2026-12-21)"),
        verificado_en="2026-12-14",
        evidencia=("https://www.atudem.es/aviso_legal.aspx y robots.txt leídos el 2026-12-14; "
                   "tabla guardada en tests/fixtures/atudem_partes_20261214.html. Javier, "
                   "2026-12-14: «publica sin autorización»."),
        notas=("Para las estaciones sin otro parte leído: Baqueira (mientras baqueira_parte "
               "siga pendiente), Astún-Candanchú y Sierra Nevada. Lector en "
               "cota/parte_atudem.py, descarga en pipeline/parte_atudem.py (una petición por "
               "actualización y, con visitas, una cada 3 min: web/api/parte-atudem.mjs), parte_atudem.json en la carpeta de cada estación. Lo usan "
               "«La estación hoy», el plan del día y, en Astún-Candanchú y Sierra Nevada, la "
               "nieve acumulada."),
    ),

    # El boletín de aludes del Pirineo aragonés (2026-12-21). Activado el
    # 2026-12-22 por decisión de Javier, sin esperar al permiso de Aragón: los
    # avisos legales se contradicen y AEMET autoriza reproducirlo citándola.
    # Se pide el permiso a la vez (docs/AUTORIZACIONES.md → «Boletín de aludes
    # del Pirineo aragonés»). Si Aragón dice que no, se pasa a PENDIENTE: deja
    # de pedirse y la web vuelve a enlazarlo.
    "aludes_aragon": Fuente(
        provider_id="aludes_aragon",
        cita="Boletín de peligro de aludes de AEMET y el Gobierno de Aragón",
        nombre="Boletín de peligro de aludes del Pirineo aragonés (CAAMLv6)",
        organismo="AEMET y Protección Civil del Gobierno de Aragón",
        url_base="https://static-aludes.aragon.es/bulletins",
        licencia=("Contradictoria. aludes.aragon.es/aviso-legal: prohibida la reproducción "
                  "«con fines comerciales o no» sin autorización escrita. "
                  "aludes.aragon.es/open-data: «todos los datos desarrollados y generados "
                  "dentro de este proyecto están disponibles gratuitamente». La página de "
                  "AEMET que cuelga el mismo boletín en PDF: «autorizado el uso de la "
                  "información y su reproducción citando a AEMET como autora»."),
        estado=APROBADA,
        atribucion_requerida=("Citar a AEMET y al Gobierno de Aragón, con la hora de emisión y la "
                              "validez. Enlazar sólo la portada https://aludes.aragon.es/ (su "
                              "aviso legal, §7, no admite enlaces a páginas interiores)."),
        redistribucion=("Publicado por decisión de Javier del 2026-12-22, sin la autorización "
                        "escrita que pide el aviso legal de aludes.aragon.es; permiso pedido a "
                        "bpa@aragon.es (docs/AUTORIZACIONES.md)."),
        autenticacion=("Ninguna: 200 a cualquier programa, con CORS abierto (`*`). Sin robots.txt "
                       "en static-aludes.aragon.es; el de aludes.aragon.es sólo veta /wp-admin/ "
                       "(comprobado el 2026-12-21)."),
        formato=("CAAMLv6 en JSON: bloques con zonas (ES-AR-01 a ES-AR-20), grado por altitud y "
                 "por parte del periodo, horas de publicación y de validez en UTC"),
        actualizacion=("Diaria en temporada, a las 17:00 (Madrid), válido 24 h; algún día se "
                       "corrige o se reedita antes (medido sobre los 80 boletines archivados "
                       "de enero a diciembre de 2026)"),
        verificado_en="2026-12-21",
        evidencia=("Los dos avisos legales y la página de datos abiertos, leídos el 2026-12-21. "
                   "El PDF de AEMET y el de aludes.aragon.es de ese día tienen el mismo texto. "
                   "Javier, 2026-12-22: «Activar ya»."),
        notas=("Lector en cota/boletin_aludes.py, descarga en pipeline/boletin_aludes.py (una "
               "petición por actualización), web/datos/aludes_aragon.json. Los polígonos de las "
               "zonas son de EAWS (CC0) y no dependen de este permiso."),
    ),

    # ------------------------------------------- PENDIENTES DE AUTORIZACIÓN
    # Preparada y sin conectar (D-05). El día que Baqueira autorice: pasar
    # `estado` a APROBADA, poner en `evidencia` el texto de la autorización y
    # sus condiciones en `atribucion_requerida`/`redistribucion`, y seguir
    # docs/PARTE.md → «El día de la autorización».
    "baqueira_parte": Fuente(
        provider_id="baqueira_parte",
        cita="Parte oficial de Baqueira Beret",
        nombre="Parte de Baqueira Beret (apertura y sensores)",
        organismo="Baqueira Beret, S.A.",
        url_base="https://www.baqueira.es/bb-content/headless",
        licencia="Sin licencia: aviso legal de la web, §5",
        estado=PENDIENTE,
        atribucion_requerida="Por definir en la autorización.",
        redistribucion=("Prohibida sin autorización expresa: el aviso legal "
                        "dice que el acceso gratuito no da licencia para "
                        "reproducir ni distribuir, y protege sus bases de datos."),
        autenticacion=("Ninguna desde su web. Fuera de ella responde 200 a un "
                       "navegador y 403 a cualquier otro User-Agent (comprobado "
                       "el 2026-11-14; el 403 del 2026-10-27 era esto), sin CORS."),
        formato="JSON (Spotlio): resumen, cuatro zonas y cinco sensores (Baqueira tiene 1800 y 2500)",
        actualizacion="Continua en temporada; la estación da la hora de su última sincronización",
        verificado_en="2026-11-14",
        evidencia=("Aviso legal de baqueira.es (§5), leído el 2026-10-22. "
                   "Pendiente de pedir autorización (D-05)."),
        notas=("Conector, cruce con OSM, filtro de sensores y pintado de la "
               "web preparados: cota/parte.py, pipeline/parte.py, "
               "web/mundo/parte.js. Mientras esté PENDIENTE no se hace "
               "ninguna petición y la web dice «sin datos»."),
    ),

    # Sin lector. Los datos del parte sólo están en una API cuyo robots.txt
    # cierra el paso a los programas: la web enlaza el parte y ya está.
    "sierranevada_parte": Fuente(
        provider_id="sierranevada_parte",
        cita="Parte de nieve de Sierra Nevada (Cetursa)",
        nombre="Parte de nieve de Sierra Nevada (espesor, apertura por zona)",
        organismo="Cetursa Sierra Nevada, S.A.",
        url_base="https://sierranevada.es/es/invierno/la-estacion/en-directo/parte-nieve/",
        licencia="Sin licencia: aviso legal de la web, «Propiedad intelectual e industrial»",
        estado=PENDIENTE,
        atribucion_requerida="Por definir en la autorización.",
        redistribucion=("Prohibida sin autorización previa por escrito: el aviso legal la pide "
                        "para reproducir, usar, explotar o distribuir sus contenidos."),
        autenticacion=("Ninguna para quien visita la página. El HTML llega sin valores: los "
                       "pide el navegador a umb.sierranevada.es, cuyo robots.txt prohíbe "
                       "todo salvo /media/."),
        formato="JSON de su API (no se usa)",
        actualizacion="Diaria en temporada",
        verificado_en="2026-12-07",
        evidencia=("https://sierranevada.es/es/legales/aviso-legal/ y los robots.txt de "
                   "sierranevada.es y umb.sierranevada.es, leídos el 2026-12-07. "
                   "Pendiente de pedir autorización a Cetursa (sierranevada@cetursa.es)."),
        notas=("Su página de meteorología da temperatura y viento en Veleta, Borreguiles y "
               "Pradollano: pedirlos en la misma autorización. "
               "El mismo aviso legal alcanza a sus webcams: web/mundo/webcams.js las tiene "
               "con `imagenes: false`. Con la autorización hay que escribir el lector "
               "(como cota/parte_aramon.py) y pedir a Cetursa por dónde leerlo. "
               "Carta en docs/AUTORIZACIONES.md."),
    ),

    # Grandvalira y Astún-Candanchú (2026-12-14): como Sierra Nevada, sin
    # lector. Sus avisos legales piden autorización para reproducir; la web
    # sólo enlaza el parte y las cámaras.
    "grandvalira_parte": Fuente(
        provider_id="grandvalira_parte",
        cita="Estat de pistes de Grandvalira",
        nombre="Estat de pistes de Grandvalira (gruix de neu, pistes i remuntadors per sector)",
        organismo="Grandvalira Resorts",
        url_base="https://www.grandvalira.com/ca/estat-de-pistes",
        licencia="Sin licencia: aviso legal de grandvaliraresorts.com («Avís legal», 1.1)",
        estado=PENDIENTE,
        atribucion_requerida="Por definir en la autorización.",
        redistribucion=("Prohibida sin autorización expresa: el aviso legal prohíbe reproducir "
                        "y distribuir sus contenidos."),
        autenticacion="Ninguna para quien visita la página.",
        formato="HTML (no se lee)",
        actualizacion="Diaria en temporada",
        verificado_en="2026-12-14",
        evidencia=("https://www.grandvaliraresorts.com/ca/notal-legal, leído el 2026-12-14. "
                   "El parte de ese día: «Gruixos de neu (cm) 5-50», sin espesor por sector."),
        notas=("Lo mismo vale para sus webcams (web/mundo/webcams.js, `imagenes: false`). "
               "Lector escrito y probado el 2026-12-14, con candado: "
               "cota/partes_estacion.py → lee_grandvalira, sobre "
               "/ca/estacio/estat-de-pistes (robots.txt no la cierra). Con la "
               "autorización se activa como dice docs/AUTORIZACIONES.md."),
    ),
    "astuncandanchu_parte": Fuente(
        provider_id="astuncandanchu_parte",
        cita="Parte de nieve de Astún y de Candanchú",
        nombre="Partes de nieve de Astún (astun.com) y Candanchú (candanchu.com)",
        organismo="EIVASA (Astún) y Candanchú",
        url_base="https://www.candanchu.com/es/parte-de-nieve",
        licencia=("Sin licencia: astuncandanchu.com/condiciones-legales-uso-web (§5) y "
                  "candanchu.com/es/legal"),
        estado=PENDIENTE,
        atribucion_requerida="Por definir en la autorización.",
        redistribucion=("Prohibida sin autorización: los dos avisos legales piden permiso previo "
                        "(«autorización escrita previa» en el de Candanchú)."),
        autenticacion="Ninguna para quien visita la página.",
        formato="HTML (no se lee)",
        actualizacion="Diaria en temporada (Candanchú anuncia su parte a las 07:30)",
        verificado_en="2026-12-14",
        evidencia=("Leídos el 2026-12-14: Candanchú «LA ESTACIÓN ESTÁ CERRADA: NO HAY LECTURAS "
                   "PUBLICADAS»; Astún, «Estación cerrada temporalmente»; el enlace al parte "
                   "de astun.com (astuncandanchu.com/partenieve/partenieve) daba 404."),
        notas=("Las webcams de las dos, con el mismo aviso legal, sólo se enlazan desde el "
               "2026-12-14 (web/mundo/webcams.js, `imagenes: false`): candanchu.com/es/webcams "
               "y astun.com/webcams. Lector de Candanchú escrito y probado el 2026-12-14, "
               "con candado: cota/partes_estacion.py → lee_candanchu, sobre "
               "candanchu.com/data/estado.json, que su llms.txt anuncia como el parte del "
               "día en JSON (pero su aviso legal pide «autorización escrita previa»). "
               "Astún, sin lector: su parte sólo sale en un widget que pide "
               "xmlpartes.astun.com con una clave escrita en su JavaScript; sin permiso "
               "no se usa. Cartas en docs/AUTORIZACIONES.md."),
    ),

    # Previsión local de la Val d'Aran (D-24, docs/METEOARAN.md). Gente del
    # valle pidió que COTA la use; MeteoAran lo autorizó el 2026-11-14.
    "meteoaran": Fuente(
        provider_id="meteoaran",
        cita="MeteoAran",
        nombre="MeteoAran (previsión local de la Val d'Aran)",
        organismo="Maladeta Studio, S.L. (Vielha e Mijaran), según la App Store",
        url_base="https://meteoaran.com",
        licencia=("Sin licencia pública («© 2026 MeteoAran. Todos los derechos "
                  "reservados.»); uso autorizado por MeteoAran el 2026-11-14"),
        estado=APROBADA,
        atribucion_requerida=("Citar «MeteoAran» y enlazar a meteoaran.com, como se "
                              "propuso en la petición. Confirmar con el texto de su "
                              "respuesta cuando se archive aquí."),
        redistribucion=("Autorizada, según comunicó Javier el 2026-11-14, para lo que "
                        "pedía la petición (docs/METEOARAN.md): enseñar su previsión "
                        "citada y enlazada, y guardarla para medir. El texto tal cual, "
                        "sin modificarlo."),
        autenticacion=("Ninguna. Se lee su web pública, /es/forecast (robots.txt "
                       "permite todo), una vez por actualización (cuatro al día), con "
                       "el User-Agent de COTA. El histórico, /es/forecast/archive?page=N, "
                       "sólo para rellenar el archivo, con pausas."),
        formato=("HTML con la previsión escrita para hoy y mañana (la maqueta cambia: "
                 "docs/METEOARAN.md): titular, un "
                 "párrafo por día (cielo, precipitación, cota de nieve, viento) y "
                 "mínima/máxima en dos pueblos que cambian cada semana. Lo convierte "
                 "en datos cota/meteoaran.py."),
        actualizacion="Diaria (una previsión con fecha de emisión; histórico de diez por página)",
        verificado_en="2026-11-14",
        evidencia=("Autorización comunicada por Javier en la sesión de desarrollo del "
                   "2026-11-14. PENDIENTE: pegar aquí el texto de la respuesta de "
                   "MeteoAran y sus condiciones exactas."),
        notas=("Por qué interesa: es la previsión de alguien que conoce el valle, y "
               "da la cota de nieve, que COTA no puede medir con la XEMA (§5.6) y "
               "fija por convención (isocero − 200 m). Se enseña en Modelos al lado "
               "de la de COTA (pipeline/meteoaran.py) y se archiva en la rama "
               "verificacion; medicion/verificacion_meteoaran.py mide cuánto se "
               "apartan las dos cotas de nieve. Los puntos del mapa (Vielha 970 m, "
               "Bagergue 1.420 m, Les 632 m, Baqueira 1800) no publican medidas en "
               "su web: si son estaciones, habría que pedir sus datos aparte."),
    ),

    # ------------------------------------------------- USO RESTRINGIDO
    "open_meteo": Fuente(
        provider_id="open_meteo",
        nombre="Open-Meteo",
        organismo="Open-Meteo (reempaquetador)",
        url_base="https://api.open-meteo.com",
        licencia="CC-BY-4.0 para uso no comercial; comercial requiere plan",
        estado=SOLO_DESARROLLO,
        atribucion_requerida="Open-Meteo.com y los modelos de origen",
        redistribucion="Restringida",
        autenticacion="Ninguna en el nivel gratuito",
        formato="JSON",
        actualizacion="Continua",
        verificado_en="2026-10-14",
        evidencia="Decisión de producto: no convertirlo en dependencia de "
                  "producción. Se mantiene sólo como contraste de desarrollo.",
        notas=("Ya no alimenta el producto: desde el 2026-10-15 la portada "
               "lee el motor COTA (`export_prevision.py`) y `meteo_cotas.py` "
               "y `meteo_rejilla.py` se han retirado. Sólo lo usa "
               "`comparativa_pipelines.py`, como contraste medido."),
    ),
    "snowsure": Fuente(
        provider_id="snowsure",
        nombre="SnowSure.ai",
        organismo="SnowSure",
        url_base="—",
        licencia="—",
        estado=RECHAZADA,
        atribucion_requerida="—",
        redistribucion="—",
        autenticacion="—",
        formato="—",
        actualizacion="—",
        verificado_en="2026-10-14",
        evidencia="Decisión de producto explícita: referencia conceptual, "
                  "nunca dependencia.",
        notas="El entorno de desarrollo expone un servidor MCP de SnowSure. "
              "NO se utiliza, ni directa ni indirectamente.",
    ),
}


def aprobadas() -> list[Fuente]:
    return [f for f in FUENTES.values() if f.estado == APROBADA]


def exige_aprobada(provider_id: str) -> Fuente:
    """Puerta de entrada: nada se ingiere de una fuente sin aprobar."""
    f = FUENTES.get(provider_id)
    if f is None:
        raise KeyError(f"proveedor desconocido: {provider_id}")
    if f.estado != APROBADA:
        raise PermissionError(
            f"la fuente '{provider_id}' está en estado '{f.estado}'. "
            f"No se ingiere hasta verificar su licencia. Evidencia actual: {f.evidencia}")
    return f

