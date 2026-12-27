# Guía editorial de COTA

Cómo se escribe todo lo que ve quien usa COTA: títulos, botones, tarjetas,
notas, avisos y errores. Vale para la web, para los textos que generan los
scripts de `pipeline/` y llegan a pantalla, y para cualquier función nueva.
Parte de los criterios de Humanizer (`.agents/skills/humanizer`), adaptados a
una aplicación de meteorología de montaña. El diseño sigue el libro de marca;
esta guía sólo trata las palabras.

## Voz

Escribe como un editor de producto que esquía y sabe leer un modelo
meteorológico: frases cortas, sustantivos concretos y verbos directos.

- Se tutea en las acciones («Elige una hora», «Consulta el boletín»). Lo
  demás, impersonal («Previsión del motor COTA»).
- Castellano de España. Los nombres propios, como los da su fuente, en aranés,
  catalán o francés: «Centre de Lauegi d’Aran», «Pic de Montardo».
- Sin entusiasmo, sin promesas y sin opinión cuando hay una cifra. «4 °C y
  viento flojo», no «un día perfecto».
- Se entiende a la primera, sin saber cómo se calcula. Una etiqueta y su valor
  se leen juntos: «Visibilidad: 9 h con niebla» no dice nada; «Niebla todo el
  día» sí. Se dice cuándo y dónde, no cuántas horas (Javier, 2026-12-27).
- Cada frase añade algo que no está ya en pantalla. Si el título lo dice, el
  subtítulo no lo repite.

## Qué no se escribe

| Patrón | Ejemplo descartado | Cómo queda |
| --- | --- | --- |
| Lema de dos golpes | «Distintas previsiones. Una decisión informada» | «Qué prevé cada modelo en cada cota» |
| Promesa sin evidencia | «Descubre dónde se esquía mejor» | «Tiempo por sector y cota» |
| Superlativo de plan | «Plan A, el más aprovechado» | «Plan A: más horas esquiando» |
| «No es X, es Y» | «No es solo una previsión…» | Se quita o se dice qué hace |
| Tríada de relleno | «tu nivel, tiempo disponible y condiciones» | Sólo lo que de verdad cuenta |
| Arranque de chatbot | «Anticípate a lo que viene» | «Previsión» |
| Coloquial de relleno | «Ojo:», «se está a gusto» | «Atención:», o se quita |
| Exclamación, emoji | «¡Nieve fresca! ❄️» | «15 cm de nieve nueva» |
| Guion largo de estilo | «Arriba — al sol — se esquía» | Coma, punto o paréntesis |

El lema «El tiempo cambia. Tu plan también» es la excepción: es el lema de
la marca, decidido por Javier, y se mantiene.

Los avisos de seguridad se quedan aunque sean largos: aludes, «no sustituye
al parte oficial», «COTA no sabe si el refugio está abierto».

## Separadores

**No se usa «·» (U+00B7, `&middot;`, `&bull;`, `•`) para separar datos,
etiquetas o frases.** Tampoco se cambia por «|» o por guiones. En su lugar:

1. **Jerarquía visual existente.** Si el componente ya tiene etiqueta, valor y
   pie (`pv-dato`, `mu-cota`, `mo-dato`), cada dato va en su sitio.
2. **Frases con puntuación normal.** Coma para datos del mismo tipo, punto
   para afirmaciones distintas, paréntesis para un matiz.
3. **Etiquetas separadas** (`mu-natur`, `tr-etq`) para la naturaleza o la
   fuente del dato.

| Antes | Después |
| --- | --- |
| `Viento flojo · visib. buena` | `Viento flojo, visibilidad buena` |
| `nuboso · viento flojo · 12 km/h (rachas 20)` | `Nuboso. Visibilidad buena. Viento flojo, 12 km/h con rachas de 20.` |
| `3/20 remontes · 10/50 pistas` | `3/20 remontes, 10/50 pistas` |
| `Plan B · más kilómetros y variedad` | `Plan B: más kilómetros` |
| `TQ Baciver · llegada` | `TQ Baciver (llegada)` |
| `XEMA Bonaigua · 2.266 m · últimos 3 días` | `XEMA Bonaigua, 2.266 m, últimos 3 días` |
| `<title>COTA · Modelos</title>` | `<title>COTA: Modelos</title>` |

Usos que no son separadores y se mantienen:

- `·` tenue (`.pv-nada`) en una celda de tabla: «nada» (precipitación por
  debajo de 0,05 mm). Es un valor, no un separador, y se distingue de «—».
- `—` en una celda o cifra: «sin dato».
- `–` entre dos números: rango («9–17 h», «1.473–2.468 m»).
- `→` en recorridos y desniveles («Beret → Baqueira», «1.800→2.500 m»).
- Fórmulas y unidades compuestas (`mm·m²/W/h`) y el código.

Los ficheros de datos aún nombran puntos y fuentes con «·» («TQ Baciver ·
llegada»). No se tocan: `datos.js → sinPunto, refPunto` y el `nombre` de
`modelos.js` les dan formato al pintarlos. Un texto nuevo que salga de
`pipeline/` hacia la web ya no debe llevar «·».

## Terminología

| Se dice | No se dice | Nota |
| --- | --- | --- |
| nieve acumulada | nieve en el suelo | espesor total |
| nieve nueva | nieve fresca | lo caído en el periodo |
| cota alta, media y base | cota baja | `ETQ_COTA` |
| cota de nieve | límite de nieve | estimada: isocero − 200 m |
| isocero | nivel de congelación | en notas técnicas; en el editor de demostración se mantiene «Nivel de congelación» como control |
| rachas | ráfagas | km/h |
| visibilidad buena, media, mala | «gran visibilidad» | categorías de `meteo.js` |
| viento fuerte, niebla, lluvia o nieve, por su nombre | pega, condicionante | «Pegas» no es profesional y «condicionante» suena a informe (Javier, 2026-12-27). Se nombra lo que pasa |
| Qué esperar en cada sector | Dónde y cuándo hay pegas | sección de la portada |
| A tener en cuenta | Pegas, Condicionante | fila de las tablas |
| sin viento fuerte, niebla, lluvia ni nieve; buen tiempo | sin pegas, sin condicionantes | «buen tiempo» sólo en frases sobre esquiar en la estación; en travesía, «Nada que señalar» |
| con niebla | dentro de la nube | |
| mejor momento para subir | menos condicionantes, horas sin condicionantes | la franja de la portada |
| parte de la estación | reporte, informe | lo que publica Baqueira |
| boletín de aludes | parte de aludes | ICGC, Lauegi |
| abierto, cerrado, sin datos | disponible, operativo | «sin datos» nunca es «cerrado» |
| verde, azul, roja, negra, itinerario | fácil, difícil sin color | escala europea |
| TSD, TQ, telesquí | — | como los nombra la estación |

Naturaleza del dato, siempre con su píldora: **Observado** (medido),
**Previsión** o **Previsto** (salida de modelo), **Estimado** (cálculo de COTA),
**Simulado** o **Demo** (inventado). Nunca se mezclan en la misma cifra.

## Números y unidades

- Decimales con coma: «0,5 mm». Miles con punto desde cuatro cifras en
  altitudes: «2.468 m».
- Espacio entre cifra y unidad: «12 km/h», «4 °C», «15 cm». En las tarjetas
  compactas, «4°».
- Signo menos tipográfico en temperaturas: «−6°».
- Horas: «14 h» en texto, «14:30» con minutos, «de 9 a 17 h» en una frase y
  «9–17 h» en una etiqueta.
- No se redondea ni se cambia una cifra para que la frase quede mejor.

## Microcopia

- **Botones:** de una a tres palabras con la acción exacta: «Ver la
  previsión», «Restablecer», «Cerrar».
- **Etiquetas:** de una a cuatro palabras: «Rachas arriba», «Nieve acumulada».
- **Descripciones:** una frase si basta.
- **Tooltips:** explican el dato o la acción sin repetir la etiqueta.
- **Errores:** qué ha pasado y qué se puede hacer: «No se ha podido leer la
  XEMA. Se vuelve a intentar en 10 minutos.»
- **Cargando:** qué se carga: «Cargando la previsión y las pistas…».
- **Títulos de página:** `COTA: <sección>`.

## Planes e itinerarios

- Se describe el recorrido, la duración, la dificultad y las condiciones que
  dan los datos. Sin «el mejor» ni «las mejores condiciones».
- Los tiempos de cola y de bajada son estimaciones y se dicen así
  («estimada», «aprox.»).
- La calidad de la nieve que calcula el plan es una estimación del modelo de
  COTA, sin validar: se describe («fría», «transformada», «pesada»), no se
  vende.

## Antes de publicar un texto

1. ¿Añade algo que no esté ya en pantalla?
2. ¿Cada cifra tiene unidad, periodo y cota?
3. ¿Se sabe si es observado, previsto, estimado o simulado?
4. ¿Hay «·», «|», «—» de estilo, exclamaciones o emojis?

```bash
grep -rn "·\|&middot;\|&bull;\|•" web --include=*.js --include=*.html
```

La búsqueda sólo debe devolver comentarios, el marcador `.pv-nada`, las
funciones que dan formato a los datos y los nombres que vienen en los datos.
