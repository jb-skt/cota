# COTA · zona privada de suscripción (diseño, sin implementar)

Escrito el 16 de octubre de 2026. **Es una propuesta de arquitectura, no
una decisión:** decide Javier. No se ha tocado ni una línea de la web ni del
pipeline. Al final del documento están las decisiones que le tocan a él
(§12).

Las tarifas de terceros se han leído en sus páginas oficiales el 2026-10-16
(enlaces en §13). Lo que **no** se ha podido comprobar va marcado «sin
comprobar». Los precios de COTA, las proporciones de planes y las cuotas de
autónomo y gestoría son **supuestos** para hacer cuentas, no datos.

---

## 1. Resumen en diez líneas

1. **Lo abierto sigue siendo estático** y no cambia: lo que hay hoy en Vercel.
2. **Lo de pago no puede estar en `web/datos/`**: todo lo que se publica ahí lo
   lee cualquiera. Los datos de pago se escriben fuera de `web/` y se suben a un
   **almacén privado** que sólo entrega a quien tenga suscripción activa.
3. **Cuentas, base de datos y almacén privado: Supabase, región UE (Fráncfort)**.
   Entrada con **código o enlace por correo** y **Google**. Sin contraseñas.
4. **Pagos: Paddle como «merchant of record»** (vende él, factura él, liquida
   el IVA de cada país y gestiona reembolsos y contracargos). Alternativa:
   Stripe Billing + Stripe Tax si Javier prefiere pagar menos comisión a cambio
   de llevar él el IVA (OSS) y las facturas.
5. **Lo que se cobra: anticiparse y que te avisen.** Días 4–14, alertas (nevada,
   viento, ventana buena), plan del día guardado con tus preferencias y, si
   Meteocat lo permite por escrito, «ahora» corregido con la observación.
6. **Lo que nunca se cobra:** hoy y mañana por sector y cota, el mini mundo, la
   comparativa de modelos, **el acierto** (es el argumento de confianza) y todo
   lo de seguridad (aludes, travesía).
7. **Licencias:** GFS, IFS, ICON-EU, MDT05 y OSM permiten cobrar con
   atribución. **Meteocat (XEMA) no lo dice literalmente**: antes de cobrar por
   algo derivado de la observación hay que confirmarlo por escrito.
8. **Vercel Hobby prohíbe el uso comercial**: con la zona de pago hay que pasar
   a **Pro (20 $/mes)**.
9. **Costes:** unos 40 €/mes fijos hasta ~1.000 suscriptores; ~100 €/mes con
   10.000. Equilibrio de infraestructura: **~25 suscriptores**; con cuota de
   autónomo y gestoría (supuestas): **~110**.
10. **Fases:** F0 legal y licencias (sin código) → F1 cuentas sin pago → F2 pago
    con días 4–14 → F3 alertas → F4 «ahora» corregido y datos de Baqueira →
    F5 varias estaciones. Meta razonable: F2 antes de la apertura de temporada
    (principios de diciembre).

---

## 2. Cómo es hoy

```
GitHub Actions (4×día)                                   Vercel (proyecto cota9/web)
┌────────────────────────────────────┐                   ┌──────────────────────────┐
│ actualiza.sh                       │                   │  web/  (estático, CDN)   │
│  ingesta GFS · IFS · ICON-EU       │  cp -r web $tmp   │   index.html             │
│  export_prevision → web/datos/…    │ ────────────────▶ │   mundo/*.js (módulos ES)│
│  export_modelos, nieve             │  vercel deploy    │   datos/*.json  ◀── TODO │
│  comprueba_publicacion             │                   │   público, sin cuentas   │
│ archiva_verificacion (rama aparte) │                   └────────────┬─────────────┘
└────────────────────────────────────┘                                │ fetch
                                                                      ▼
                                                       Navegador: main.js, datos.js,
                                                       Worker ruta_calculo.js (plan del día)
```

Lo que importa para este diseño:

- **No hay servidor.** Vercel sirve ficheros; no hay funciones, ni sesiones, ni
  base de datos de usuarios.
- **Todo se calcula en el navegador.** El plan del día corre en un Web Worker
  (`web/mundo/ruta_calculo.js`) con `prevision.json` y `pistas_sol.json`. El
  código JS es público: **un algoritmo que corre en el navegador no se puede
  proteger**, sólo los datos que recibe.
- `prevision.json` lleva en producción `horas` (días 1–3 hora a hora), `largo`
  (días 4–14) y `observado` (72 h de la XEMA en Bonaigua). Si una parte pasa a
  ser de pago, **tiene que salir de ese fichero**; esconderla en la interfaz no
  la protege.
- El despliegue copia `web/` fuera del repo y hace `vercel deploy --prod`. La
  protección de despliegues de Vercel **no se toca** en ningún punto de esta
  propuesta.

---

## 3. Qué va en abierto y qué en privado

### 3.1 Qué paga un esquiador

Las previsiones generalistas a 14 días son gratis en cualquier sitio, así que
cobrar «más días» por sí solo vende poco. Un esquiador de Baqueira paga por
tres cosas:

1. **Decidir cuándo subir** (qué día de la semana, qué fin de semana) con algo
   mejor que una app genérica: por sector y por cota, con lo que dice cada
   modelo y cuánto se ponen de acuerdo.
2. **Que le avisen sin tener que mirar**: «mañana nevada en Beret y poco viento»,
   «el sábado el viento cierra la cota alta», «se abre una ventana buena».
3. **Que le ahorre trabajo una vez arriba**: el plan del día con su aparcamiento
   y su nivel ya puestos, y «ahora» corregido con lo que se mide.

Y no paga, y COTA no debería cobrar, por:

- **Lo de seguridad.** El boletín de aludes, la travesía y cualquier aviso de
  peligro se quedan abiertos. Cobrar por eso sería un riesgo ético y legal.
- **El acierto.** La verificación pública es lo que distingue a COTA: si se
  esconde, el resto pierde credibilidad.
- **Hoy y mañana.** Es lo que trae gente; si el gratis es pobre, nadie llega al
  de pago.

### 3.2 Reparto propuesto

Tres niveles: **anónimo**, **registrado gratis** (puerta de entrada, permite
guardar preferencias) y **suscriptor**.

| Contenido | Anónimo | Registrado | Suscriptor | Por qué |
|---|:-:|:-:|:-:|---|
| Mini mundo, «El día en la estación», sectores | ✓ | ✓ | ✓ | Es el escaparate |
| Previsión por cota, días 1–3 hora a hora | ✓ | ✓ | ✓ | Hoy está en abierto; quitarlo es un paso atrás (decisión D-S1) |
| Observado 72 h (XEMA Bonaigua) | ✓ | ✓ | ✓ | Licencia Meteocat sin confirmar para uso comercial (§7) |
| Modelos y **acierto** | ✓ | ✓ | ✓ | Confianza: nunca de pago |
| Travesía y boletín de aludes | ✓ | ✓ | ✓ | Seguridad: nunca de pago |
| Pistas y remontes (OSM) | ✓ | ✓ | ✓ | ODbL: cobrar por la base derivada no tiene sentido (§7) |
| Plan del día de hoy, con valores por defecto | ✓ | ✓ | ✓ | Engancha |
| Preferencias guardadas (aparcamiento, nivel) | — | ✓ | ✓ | Motivo para registrarse |
| Resumen semanal por correo (jueves: el fin de semana) | — | ✓ | ✓ | Embudo; poco volumen de correo |
| **Días 4–14** por sector (bloques de 6 h y tendencia) | — | — | ✓ | Datos: candado real |
| **Plan del día para mañana y pasado**, guardado | — | — | ✓ | Comodidad (candado de interfaz, ver 3.3) |
| **Alertas** (nevada, viento, ventisca, ventana buena) | — | — | ✓ | Exigen servidor: candado real |
| **«Ahora» corregido con observación** | — | — | ✓ | Sólo si Meteocat lo autoriza (F4) |
| **Datos de Baqueira por sector** | — | — | ? | Depende del acuerdo con la estación (D-05) |
| **Varias estaciones y comparador** | 1 estación | 1 estación | todas | Cuando haya segunda estación (F5) |
| Histórico propio (archivo más allá de 72 h) | — | — | ✓ | Valor bajo; barato de ofrecer |

### 3.3 Candado de datos frente a candado de interfaz

- **Candado de datos (real):** el dato no está en ningún fichero público; el
  navegador lo pide al almacén privado con la sesión. Días 4–14, «ahora»
  corregido, alertas, histórico.
- **Candado de interfaz (blando):** la función usa datos que ya son públicos
  (p. ej. el plan del día de mañana con los días 1–3 abiertos). Quien lea el JS
  podría calcularlo él mismo. Se acepta a sabiendas: lo que se vende ahí es la
  comodidad, no el dato. Si algún día se quiere proteger, hay que mover las
  horas de los días 2–3 al almacén privado, lo que cambia el panorama y la
  tabla (decisión D-S1).

### 3.4 Lo que se enseña a quien no paga

Regla de Javier: **nunca datos simulados.** Nada de capturas difuminadas con
cifras inventadas. Lo que no está incluido se enseña como **estructura vacía
con su descripción** («Días 4–14 por sector y cota. Con suscripción.») o con un
**ejemplo real y fechado** («Así se vio el 12 de enero, previsión de aquel
día»), rotulado como tal.

**El libro de marca no tiene componentes de cuenta, precios, candado ni
pago** (buscado en `COTA_Brand_Book_Studio_v3_ACTUALIZADO.html`). Hay que
diseñarlos y añadirlos al libro antes de implementarlos, no inventarlos en el
código (decisión D-S9).

---

## 4. Arquitectura propuesta

```
                         ┌────────────────────── GitHub Actions (4×día) ──────────────────────┐
                         │ actualiza.sh                                                        │
                         │   export_prevision ──┬─▶ web/datos/prevision.json   (lo abierto)    │
                         │                      └─▶ privado/baqueira/*.json    (fuera de web/) │
                         │   comprueba_publicacion  (+ falla si algo privado está en web/)     │
                         │   pipeline.sube_privado ──── service key (secreto) ───────┐         │
                         │   vercel deploy (igual que hoy)                           │         │
                         │   pipeline.alertas ─── lee alertas y suscripciones ──┐    │         │
                         └──────────────────────────────────────────────────────┼────┼─────────┘
                                                                                │    │
 ┌────────────── Vercel Pro ─────────────┐        ┌──────────── Supabase · UE (Fráncfort) ─────┴──────┐
 │ web/ estático (sin cambios de fondo)  │        │ Auth: código/enlace por correo, Google            │
 │  + mundo/cuenta.js                    │ sesión │ Postgres: perfiles, suscripciones, preferencias,  │
 │  + vendor/supabase-js (versión fija)  │◀──────▶│           alertas, avisos_enviados, eventos_pago  │
 │  + cuenta.html (entrar, plan, borrar) │        │ Storage: bucket «privado» con RLS                 │
 └──────────────┬────────────────────────┘        │   (sólo lo lee quien tiene_acceso())              │
                │                                 │ Edge Functions: crea_pago, portal, webhook_paddle │
                │ checkout (Paddle.js)            └──────────▲───────────────────────┬────────────────┘
                ▼                                            │ webhook firmado       │ correo (SMTP UE)
        ┌──────────────── Paddle (merchant of record) ───────┴───┐            ┌──────▼──────┐
        │ cobro, IVA de cada país, facturas, reembolsos,         │            │  Brevo / SES│
        │ contracargos, portal del cliente, cancelación          │            │ (alertas,   │
        └────────────────────────────────────────────────────────┘            │  códigos)   │
                                                                              └─────────────┘
```

Principios:

- **La parte abierta no depende de la de pago.** Si Supabase o Paddle se caen,
  la web abierta sale igual. La zona privada dice «no se ha podido cargar» y
  la hora del último dato, nunca rellena con nada.
- **El despliegue de Vercel sigue siendo estático.** Toda la lógica de servidor
  (pagos, webhooks) vive en Supabase Edge Functions, que se despliegan aparte y
  rara vez. Las 4 publicaciones diarias no cambian de forma.
- **Datos de usuario en la UE, en un solo proveedor.** Una base, una región, un
  contrato de encargo del tratamiento.
- **Nada de contraseñas.** No se guardan, no se piden, no se pueden filtrar.

### 4.1 Flujo de entrada

```
Usuario ── correo ──▶ cuenta.html ── supabase.auth.signInWithOtp ──▶ Supabase Auth
                                                                       │ correo con código de 6 cifras
Usuario ◀──────────────────── (y enlace, por si abre el correo en el mismo móvil)
Usuario ── código ──▶ verifyOtp ──▶ sesión (JWT corto + refresco) guardada por supabase-js
```

El **código de 6 cifras** va mejor que sólo el enlace mágico en móvil: el
enlace suele abrirse en el navegador de la app de correo, no en el que se usa
para COTA, y la sesión se queda en el sitio equivocado. Se mandan los dos.

### 4.2 Flujo de pago

```mermaid
sequenceDiagram
  participant N as Navegador (cuenta.js)
  participant F as Edge Function crea_pago
  participant P as Paddle
  participant W as Edge Function webhook_paddle
  participant D as Postgres (Supabase)
  N->>F: plan elegido + JWT de la sesión
  F->>F: verifica el JWT → usuario_id
  F->>P: crea transacción (precio, custom_data.usuario_id)
  F-->>N: id de transacción
  N->>P: Paddle.js abre el checkout
  P-->>W: subscription.created / updated / canceled (firmado)
  W->>W: verifica firma Paddle-Signature
  W->>D: eventos_pago (idempotente) + upsert suscripciones
  N->>D: relee tiene_acceso() → desbloquea
```

- El `usuario_id` lo pone el servidor, no el navegador: nadie puede asociar su
  pago a otra cuenta tocando la página.
- El webhook es **la única fuente** del estado de la suscripción. La página no
  se fía de «volví del checkout»: espera a que la base diga `active` o
  `trialing` (unos segundos; con mensaje «confirmando el pago»).
- Cada evento se guarda por su id antes de aplicarlo: si Paddle lo reenvía, no
  se aplica dos veces.

### 4.3 Flujo de datos privados

```
pipeline.sube_privado ──PUT──▶ Storage/privado/baqueira/largo.json      (service key)
                              Storage/privado/baqueira/ahora.json       (F4)
                              Storage/privado/baqueira/historico/…      (F3+)

Navegador (suscriptor) ── supabase.storage.from('privado').download(...) con su JWT
                          └─ política RLS: bucket_id = 'privado' AND tiene_acceso(auth.uid())
```

`datos.js` sigue cargando lo abierto igual que hoy; después, sólo si hay
sesión con acceso, pide lo privado y lo añade (`resultado.privado`). El Worker
del plan del día no cambia: recibe los datos por `postMessage`, nunca la sesión.

---

## 5. Alternativas comparadas

### 5.1 Autenticación

| | **Supabase Auth (UE)** | Clerk | Auth0 | Auth.js (NextAuth) | Propia |
|---|---|---|---|---|---|
| Coste hasta 10.000 usuarios | Incluido en el Pro de 25 $ (100.000 MAU) | Gratis hasta 50.000 «retained users»; Pro 25 $ | Plan gratuito con límite de MAU (cifra sin comprobar) | Gratis (código) + servidor y base propios | Gratis en dinero, caro en riesgo |
| Dónde están los datos | Región UE elegida (Fráncfort) | Su página no menciona residencia UE | Inquilino en región UE disponible | Donde pongas la base | Donde pongas la base |
| Encaje con web estática y módulos ES | Bueno: `supabase-js` en el navegador, sin compilar | Bueno, pero pensado para React/Next | Correcto | **Malo**: exige framework de servidor (Next, SvelteKit…) | Exige servidor |
| Base de datos y almacén privado incluidos | **Sí** (Postgres + Storage con RLS) | No | No | No | No |
| Correo, enlace/código, Google, Apple | Sí (correo necesita SMTP propio) | Sí | Sí | Sí | Hay que hacerlo |
| Salida si hay que irse | Postgres estándar: `pg_dump` | Exportación de usuarios | Exportación | — | — |

**Recomendación: Supabase Auth en la UE.** No por la autenticación en sí (Clerk
y Auth0 son tan buenos o mejores), sino porque **con un solo proveedor en la UE
se tienen cuentas, base de datos y almacén privado**, y la regla de acceso a
los datos de pago se escribe en SQL en un solo sitio. Auth.js se descarta
porque obliga a reconstruir la web sobre un framework; la autenticación propia,
porque supone guardar credenciales y Javier no quiere contraseñas en ningún
sitio.

Métodos de entrada:

- **Código/enlace por correo**: imprescindible. Supabase trae un SMTP de prueba
  con un límite muy bajo de envíos por hora: hay que configurar **SMTP propio**
  (Brevo, empresa francesa, o Amazon SES en una región UE) y un **dominio
  propio** con SPF/DKIM, o los códigos acaban en spam.
- **Google**: sí. Una pantalla de consentimiento con el dominio propio.
- **Apple**: sólo si llega una app de iOS. Exige cuenta de desarrollador de
  Apple (de pago, anual) y, en una app nativa, pasa a ser obligatorio si hay
  otros inicios de sesión sociales.
- **Contraseña**: no.

### 5.2 Pagos

Comisión por cobro con los precios supuestos de §8 (tarjeta estándar del EEE;
1 $ ≈ 0,90 €, supuesto):

| | Stripe Billing + Tax | Stripe Managed Payments | **Paddle** | Lemon Squeezy |
|---|---|---|---|---|
| Tarifa | 1,5 % + 0,25 € (pago) + 0,7 % (Billing) + 0,5 % (Tax) | Pago + **3,5 %** extra | **5 % + 0,50 $** | 5 % + 0,50 $ (+ recargos fuera de EE. UU. sin cifrar) |
| Mensual 4,99 € | ≈ 0,38 € (7,7 %) | ≈ 0,50 € + Billing si aplica | ≈ 0,70 € (14 %) | ≈ 0,70 € o más |
| Temporada 24,99 € | ≈ 0,92 € (3,7 %) | ≈ 1,50 € | ≈ 1,70 € (6,8 %) | ≈ 1,70 € o más |
| Anual 34,99 € | ≈ 1,19 € (3,4 %) | ≈ 2,00 € | ≈ 2,20 € (6,3 %) | ≈ 2,20 € o más |
| ¿Quién vende? | **Javier** | Stripe | **Paddle** | Lemon Squeezy (de Stripe desde 2024) |
| IVA UE (OSS, modelo 369) | Javier (Tax calcula; él declara) | Ellos | **Ellos** | Ellos |
| Facturas a consumidores (y Verifactu) | **Javier** | Ellos | **Ellos**; Javier factura sólo a Paddle | Ellos |
| Reembolsos y contracargos | Javier (disputa: 20 €) | Ellos | **Ellos** | Ellos |
| Portal de cliente y cancelación | Sí (Stripe) | Sí | Sí | Sí |
| Disponible para vendedor en España | Sí | **Sin comprobar** | Sí, tras revisión del negocio | Sí |

**Recomendación: Paddle.** Para un proyecto de una persona en España, la
diferencia de comisión (≈ 1 € por suscriptor y año: 2,34 € frente a 1,28 €) es menor que lo que
cuesta llevar el IVA de 27 países, emitir facturas a consumidores con
Verifactu (obligatorio para autónomos en 2027, fecha a confirmar con la
gestoría), atender reembolsos y defender contracargos. Paddle pide contacto
para productos de menos de 10 $: es otra razón para que el plan principal sea
la **temporada** y no el mensual.

Cuándo cambiar a Stripe directo: si se superan ~2.000 suscriptores, la
diferencia de comisión empieza a pagar una gestoría que lleve el OSS. Migrar
suscripciones entre proveedores es costoso (los datos de tarjeta no se
llevan fácilmente): conviene elegir bien al principio.

### 5.3 Dónde guardar y cómo servir lo privado

| | **Supabase Storage + RLS** | Vercel Function + Vercel Blob privado | Middleware de Vercel sobre `/privado/*` | R2/S3 + URL firmada | Cifrar el JSON en el navegador |
|---|---|---|---|---|---|
| Cómo | El navegador descarga con su JWT; una política SQL decide | Función comprueba sesión y suscripción, lee el Blob (privado, GA desde el 30-06-2026) y lo devuelve | Los ficheros van en el despliegue; el middleware corta a quien no tenga sesión | Función firma una URL de 60 s | El fichero es público pero cifrado; la clave llega tras pagar |
| Piezas nuevas | Ninguna más (ya está Supabase) | Funciones en el despliegue de Vercel | Middleware en el despliegue | Otro proveedor + función | Gestión de claves |
| Cambia el despliegue de 4×día | No | Sí: pasa a llevar funciones con dependencias | Sí | Sí | No |
| Riesgo de fuga | Bajo: un fichero fuera del bucket no se ve | Bajo | **Alto**: un fallo de configuración publica el dato | Bajo | **Alto**: la clave no se puede revocar |
| Datos en la UE | Sí | Región elegible | — | Sí | — |

**Recomendación: Supabase Storage con RLS.** No añade piezas y la regla de
acceso es la misma función SQL que usa todo lo demás. El middleware se
descarta: con él lo privado viaja dentro del despliegue público y un error lo
publica. Si algún día se deja Supabase, la segunda opción (Vercel Blob
privado) es el recambio natural.

### 5.4 Dónde corre la lógica de pago

| | **Supabase Edge Functions** | Vercel Functions (`web/api/`) |
|---|---|---|
| Despliegue | Aparte (`supabase functions deploy`), rara vez | Con cada publicación (4×día) |
| Secretos | Secretos de Supabase | Variables de entorno de Vercel |
| Efecto sobre la publicación actual | Ninguno | El despliegue deja de ser estático: Vercel instala dependencias |
| Región | UE, junto a la base | Elegible (`fra1`) |

**Recomendación: Supabase Edge Functions.** La publicación cuatro veces al día
es lo más delicado del sistema y no conviene complicarla.

---

## 6. Base de datos

### 6.1 Esquema mínimo

Todo con **RLS activada**: cada usuario sólo ve sus filas; lo que escriben el
webhook y el pipeline usa la clave de servicio.

```sql
-- Una fila por cuenta (auth.users la gestiona Supabase: correo y nada más).
create table perfiles (
  id               uuid primary key references auth.users on delete cascade,
  creado_en        timestamptz not null default now(),
  condiciones_ver  text not null,          -- versión aceptada de las condiciones
  condiciones_en   timestamptz not null,
  acepta_novedades boolean not null default false  -- consentimiento aparte
);

create table suscripciones (                -- sólo la escribe webhook_paddle
  id_proveedor     text primary key,        -- id de la suscripción en Paddle
  usuario_id       uuid not null references perfiles on delete cascade,
  id_cliente       text not null,           -- cliente en Paddle
  plan             text not null check (plan in ('mensual','temporada','anual')),
  estado           text not null check (estado in
                     ('trialing','active','past_due','paused','canceled')),
  periodo_fin      timestamptz not null,    -- hasta cuándo está pagado
  cancela_al_final boolean not null default false,
  actualizado_en   timestamptz not null default now()
);

create table eventos_pago (                 -- idempotencia y auditoría
  id_evento   text primary key,
  tipo        text not null,
  recibido_en timestamptz not null default now(),
  carga       jsonb not null
);

create table preferencias (
  usuario_id   uuid primary key references perfiles on delete cascade,
  estacion     text not null default 'baqueira',
  aparcamiento text check (aparcamiento in ('1500','orri','beret','bonaigua')),
  nivel        text check (nivel in ('debutante','intermedio','experto')),
  favoritas    text[] not null default '{baqueira}'
);

create table alertas (
  id         bigint generated always as identity primary key,
  usuario_id uuid not null references perfiles on delete cascade,
  estacion   text not null,
  tipo       text not null check (tipo in ('nevada','viento','ventisca','visibilidad','ventana','resumen')),
  umbral     jsonb not null,               -- p. ej. {"cm": 15, "sector": "beret"}
  canal      text not null default 'correo',
  activa     boolean not null default true
);

create table avisos_enviados (              -- no avisar dos veces del mismo episodio
  alerta_id  bigint references alertas on delete cascade,
  episodio   text not null,                 -- p. ej. 'nevada:2027-01-14:beret'
  enviado_en timestamptz not null default now(),
  primary key (alerta_id, episodio)
);

-- La única regla de acceso de todo el sistema.
create function tiene_acceso(uid uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from suscripciones s
    where s.usuario_id = uid
      and (s.estado in ('trialing','active')
           or (s.estado = 'past_due' and now() < s.periodo_fin + interval '3 days')
           or (s.estado = 'canceled' and now() < s.periodo_fin))
  );
$$;
```

Notas:

- **No se guarda** nombre, teléfono, ubicación ni datos de tarjeta. El correo
  está en `auth.users`. La tarjeta y la dirección de facturación, en Paddle.
- La **prueba gratuita** la gestiona Paddle (`trialing`), así que entra por el
  mismo camino que un pago. Si se quiere sin tarjeta (D-S7), se añade
  `perfiles.prueba_hasta` y una línea en `tiene_acceso()`.
- Las preferencias del registrado gratis viven en la misma tabla: registrarse
  no obliga a pagar.
- `tiene_acceso()` puede copiarse en el token de sesión con el «custom access
  token hook» de Supabase si algún día hace falta ahorrarse la consulta. Con
  estos volúmenes no hace falta.

### 6.2 Copias de seguridad

- Supabase Pro hace **copia diaria con 7 días de retención**. La recuperación a
  un instante concreto (PITR) cuesta 100 $/mes: no compensa.
- **La fuente de verdad de los pagos es Paddle**: si se pierde la tabla
  `suscripciones`, se reconstruye desde su API. Lo irrecuperable son las
  preferencias y las alertas, que son de poco valor y el usuario rehace en un
  minuto.
- Opcional: `pg_dump` semanal **cifrado** (p. ej. con `age`) desde GitHub
  Actions a un almacén privado en la UE. **Nunca** como artefacto de Actions sin
  cifrar: llevaría los correos de los usuarios.

---

## 7. Licencias de los datos: qué se puede cobrar

Revisado en `cota/registro.py` (verificado el 2026-10-14) y en la FAQ de la
OSMF (2026-10-16). No es asesoramiento jurídico; donde hay duda se dice.

| Fuente | Licencia | ¿Se puede cobrar? | Condiciones | Estado |
|---|---|---|---|---|
| **NOAA GFS** | Dominio público | **Sí** | No presentarlo como propio ni sugerir respaldo de NOAA. Se cita «NOAA/NCEP · GFS» | OK |
| **ECMWF IFS** (open data) | CC BY 4.0 + Terms of Use del ECMWF | **Sí**: «may be redistributed and used commercially, subject to appropriate attribution» | Citar ECMWF, enlazar la licencia, **indicar que el dato está modificado** (el descenso lo modifica). El texto de `registro.py` dice «Generated using Copernicus/ECMWF data»: **confirmar** que ésa es la fórmula para el open data y no la de Copernicus | Revisar la fórmula |
| **DWD ICON-EU** | CC BY 4.0 + DWD-Gesetz §7 | **Sí** | Citar «Deutscher Wetterdienst (DWD)», modelo, pasada y que está modificado. La plantilla oficial de cita daba 404: **confirmar** | Revisar la plantilla |
| **Meteocat XEMA** | Llicència oberta d'ús d'informació – Catalunya | **No está claro.** Permite reutilizar, redistribuir y hacer obras derivadas, sin excluir el uso comercial, pero **no lo menciona literalmente** | Cita con forma fijada, fecha de última actualización, no alterar ni desnaturalizar | **Pedir confirmación por escrito antes de cobrar** por nada derivado de la observación («ahora» corregido, histórico) |
| **IGN MDT05** | CC BY 4.0 | **Sí** | Citar IGN / MDT05 y la licencia; indicar que es obra derivada (panorama, sol) | OK |
| **OpenStreetMap** | ODbL | **Sí**: la OSMF dice que se puede cobrar «any amount of money you want» | Atribución «© OpenStreetMap» con enlace a openstreetmap.org/copyright (hoy la web dice «OpenStreetMap (ODbL)» **sin enlace**: añadirlo). `pistas_sol.json` y el grafo son **base de datos derivada**: si se da a otros, tiene que ir bajo ODbL y quien la reciba puede redistribuirla gratis. El plan del día y el panorama son **«produced work»**: se pueden cobrar, ofreciendo la base derivada a quien la pida | OK si la geometría sigue abierta |
| **camptocamp** (travesía) | CC BY-SA | Sí, pero lo derivado sigue en BY-SA | Enlace a cada reseña | Se queda abierto |
| **ICGC, boletín de aludes** | No está en `registro.py` | Sin verificar | Se consulta en directo desde el navegador | Abierto siempre; **añadirlo al registro** |
| AEMET | Reutilización libre, uso comercial permitido | Sí | Citar y fecha | Aprobada, no se usa |
| Open-Meteo | No comercial | **No** | — | Sólo desarrollo. Que siga fuera del producto |
| SnowSure | — | **No** | — | Rechazada |

Consecuencias para el diseño:

- **Los días 4–14 se pueden cobrar** (GFS + IFS, ambos lo permiten) con la
  atribución que ya pinta la web.
- **«Ahora» corregido y el histórico observado esperan a Meteocat.** Por eso
  van en F4 y no en F2.
- **La geometría de OSM no se esconde.** Esconderla no protege nada (ODbL) y
  obligaría igualmente a entregarla.
- **Datos de Baqueira**: lo que diga el acuerdo. Es posible que la estación
  prefiera que su parte sea gratis; hay que preguntarlo (D-05).
- En la zona de pago se pinta **la misma atribución que en la abierta**, y en
  las condiciones de venta se dice que COTA vende su elaboración y su
  servicio, no los datos de terceros.

---

## 8. Seguridad, privacidad y legal

### 8.1 Claves

| Clave | Dónde | Quién la usa |
|---|---|---|
| `SUPABASE_URL`, clave pública (anon/publishable) | En la página: **es pública por diseño**; la protege la RLS | Navegador |
| Clave de servicio de Supabase | Secreto de GitHub `SUPABASE_SERVICE_ROLE_KEY` y `.env` local (chmod 600) | Sólo los pasos `sube_privado` y `alertas` |
| Token de cliente de Paddle | En la página: público por diseño | Paddle.js |
| Clave de API y secreto de webhook de Paddle | Secretos de Supabase Edge Functions | `crea_pago`, `portal`, `webhook_paddle` |
| SMTP (Brevo/SES) | Supabase Auth y secreto de GitHub | Códigos de entrada y alertas |

Nunca en git, nunca en un commit ni en un ticket. Se añaden a `.env.example`
sin valores. Además:

- **`supabase-js` copiado en `web/vendor/` con versión fija**, no cargado de un
  CDN: la sesión vive en `localStorage` y un script de terceros comprometido la
  leería.
- **Cabecera Content-Security-Policy** en `vercel.json` (sólo el propio
  dominio, Supabase y Paddle).
- `comprueba_publicacion` **falla si algo privado aparece en `web/datos/`**
  (p. ej. `prevision.json` con `largo`), y un test lo vigila. Es el error más
  probable de todo el diseño.
- Respuestas privadas con `Cache-Control: private, no-store`.

### 8.2 RGPD

- **Responsable**: Javier (o su sociedad, D-S3). **Encargados**: Supabase
  (región UE), Vercel (registros de acceso), Paddle (es responsable de los datos
  de pago, como vendedor), Brevo o AWS (correo), GitHub (pipeline). Con todos,
  contrato de encargo (DPA). Supabase y Vercel son empresas de EE. UU.:
  revisar en su DPA las cláusulas contractuales tipo o su adhesión al marco UE–EE. UU.
  (sin comprobar).
- **Bases legales**: contrato (cuenta y suscripción), consentimiento aparte
  (novedades por correo; casilla sin marcar), interés legítimo (registros de
  seguridad, cortos).
- **Minimización**: sólo correo. Nada de ubicación, ni siquiera para «cerca de
  ti».
- **Derechos**: en `cuenta.html`, **borrar la cuenta** (cancela la suscripción y
  borra en cascada) y **descargar mis datos** (JSON con perfil, preferencias y
  alertas). Las facturas las conserva Paddle.
- **Registro de actividades** y política de privacidad en lenguaje claro.

### 8.3 Cookies

Si no se añade analítica, **no hace falta banner**: la sesión en
`localStorage` es estrictamente necesaria para un servicio pedido por el
usuario (exenta según el art. 22.2 de la LSSI y la guía de la AEPD). Paddle
pone sus cookies sólo dentro del checkout. Si algún día se quiere medir
visitas, analítica sin cookies o banner con rechazo en primer nivel (D-S10).

### 8.4 Textos legales que hacen falta

1. **Aviso legal** (LSSI art. 10): titular, NIF, domicilio, correo.
2. **Política de privacidad** (§8.2).
3. **Política de cookies** (corta, si sólo hay técnicas).
4. **Condiciones de uso y de venta**: precio con IVA, renovación automática y
   aviso previo, cómo cancelar (tan fácil como suscribirse, TRLGDCU), qué
   incluye cada plan, **qué no es COTA** (no evalúa aludes, no es un parte
   oficial, la previsión puede fallar y su acierto medido está publicado), y
   que los días 8–14 son tendencia sin precisión medida todavía. Con Paddle,
   sus condiciones de comprador se enlazan, porque el vendedor es él.
5. **Desistimiento**: 14 días. Propuesta: **reembolso íntegro si se pide en
   los 14 primeros días**, sin preguntas; es más simple que prorratear y cuesta
   poco. La Directiva (UE) 2023/2673 exige una **función de desistimiento**
   igual de sencilla que la contratación desde el 19 de junio de 2026; España
   no la había transpuesto en esa fecha (según la OCU). Hacerla igualmente: un
   botón «Desistir del contrato» en la cuenta durante los 14 días.

**Recomendación: que un abogado revise los textos antes de cobrar el primer
euro.** No se han redactado aquí a propósito.

---

## 9. Costes

### 9.1 Supuestos (todos discutibles)

- Precios: **mensual 4,99 €**, **temporada (1-dic → 30-abr) 24,99 €**,
  **anual 34,99 €**, IVA incluido.
- Reparto: 30 % mensual (que se paga ~5 meses y se cancela en primavera),
  50 % temporada, 20 % anual.
- Ingreso bruto medio por suscriptor y año: 0,3·(5×4,99) + 0,5·24,99 +
  0,2·34,99 ≈ **26,98 €** → sin IVA (21 %) ≈ **22,30 €** → menos comisión de
  Paddle (≈ 2,34 €) ≈ **19,96 €/año ≈ 1,66 €/mes** por suscriptor.
- 1 $ ≈ 0,90 €.

### 9.2 Coste mensual

| Concepto | 0 | 100 | 1.000 | 10.000 |
|---|---|---|---|---|
| Vercel Pro | 20 $ | 20 $ | 20 $ | 20 $ (1 TB de transferencia incluido; ver nota) |
| Supabase Pro (UE) | 25 $ | 25 $ | 25 $ | 25 $ + más cómputo si hace falta (sin comprobar) |
| Correo (códigos + alertas) | 0 | 0 | 0 (plan gratuito; límite sin comprobar) | plan pequeño de pago (sin comprobar) |
| GitHub Actions | 0 | 0 | 0 | 0 (los pasos nuevos añaden < 1 min por ejecución) |
| Paddle | 0 fijo | % por cobro | % por cobro | % por cobro (ya restado en el ingreso) |
| **Total aproximado** | **≈ 40 €** | **≈ 40 €** | **≈ 45 €** | **≈ 80–120 €** |
| Ingreso neto medio | 0 € | ≈ 166 € | ≈ 1.660 € | ≈ 16.600 € |

Notas:

- **Con 0 suscriptores ya se pagan ~40 €**: Vercel Hobby no admite uso
  comercial y el plan gratuito de Supabase se pausa tras una semana sin
  actividad y no tiene copias. Para F1 (cuentas sin pago) se puede empezar en
  gratis; para cobrar, no.
- Transferencia de Vercel: la primera visita pesa ~1,5–2 MB (código ~0,4 MB,
  panorama, superficie, láminas y JSON). Con 10.000 suscriptores a ~40 visitas
  al mes, más el público gratis, se roza el terabyte incluido; por encima,
  0,15 $/GB. Las visitas repetidas tiran de caché.
- Lo privado es pequeño (días 4–14: decenas de KB comprimido): 10.000
  suscriptores × 2 cargas al día ≈ 60 GB/mes, dentro de los 250 GB de Supabase.
- Minutos de Actions: `docs/ROADMAP.md` dice ~1.300 al mes y el workflow
  ~700; en cualquier caso, dentro de los 2.000 gratuitos.
- **Estacionalidad**: casi todo el ingreso entra entre noviembre y enero; el
  coste es de doce meses. Las cifras mensuales son medias del año.

### 9.3 Puntos de equilibrio

| Qué se cubre | Coste mensual | Suscriptores |
|---|---|---|
| Sólo infraestructura | ≈ 40 € | **≈ 25** |
| + cuota de autónomo en tarifa plana (80 €, primer año; supuesto) + gestoría (60 €, supuesto) | ≈ 180 € | **≈ 110** |
| + un sueldo modesto para Javier (1.500 € netos; supuesto, sin impuestos) | ≈ 1.700 € | **≈ 1.000** |

Con el mismo cálculo, Stripe directo daría ≈ 1,75 €/mes por suscriptor en vez
de 1,66, pero añade la gestión del IVA y las facturas.

---

## 10. Cambios en la app y en el pipeline (para cuando se implemente)

### Web (`web/`)

- `mundo/cuenta.js` (nuevo): sesión, `tieneAcceso()`, `cargaPrivado(nombre)`.
- `vendor/supabase-js-<versión>.mjs` (nuevo, copiado y fijado).
- `cuenta.html` (nueva): entrar, plan, gestionar pago (portal de Paddle),
  desistir, descargar datos, borrar cuenta, preferencias y alertas.
- `mundo/datos.js`: tras `cargar()`, si hay acceso, `resultado.privado`. Lo
  demás, igual.
- `mundo/prevision.js`: los días 4–14 se pintan desde `resultado.privado` o,
  si no hay, el bloque «con suscripción» (§3.4).
- `mundo/ruta.js`: lee aparcamiento y nivel de las preferencias si las hay
  (hoy los toma de la URL; la URL sigue mandando si viene).
- El Worker `ruta_calculo.js` **no cambia**.
- `vercel.json`: CSP y cabeceras.

### Pipeline

- `pipeline/export_prevision.py`: escribe `largo` en `privado/baqueira/largo.json`
  (fuera de `web/`, ignorado en git) y deja de meterlo en `prevision.json`.
- `pipeline/comprueba_publicacion.py`: falla si `web/datos/` tiene algo privado.
- `pipeline/sube_privado.py` (nuevo): sube `privado/` al bucket. Paso propio en
  el workflow, **antes** del despliegue; si falla, se publica lo abierto igual y
  queda aviso (la zona privada enseña la hora del último dato bueno).
- `pipeline/alertas.py` (nuevo): **después** del despliegue (para que el correo
  y la web digan lo mismo). Lee alertas de suscriptores con acceso, evalúa con
  la previsión recién hecha, deduplica por episodio y manda el correo. La
  ejecución de las 05:10 UTC (07:10/06:10 en Baqueira) es la buena para «hoy».
  `continue-on-error`, como la verificación.
- Las alertas se basan en **la previsión de precipitación y viento, rotulada
  como previsión**, no en el modelo de nieve (r ≈ 0,39, sin validar). Su acierto
  se mide y se publica como el resto (`medicion/`).

---

## 11. Plan por fases

| Fase | Qué | Sale cuando | Riesgos |
|---|---|---|---|
| **F0 · Legal y licencias** (sin código, 2–4 semanas) | Forma jurídica y alta; carta a Meteocat; confirmar fórmulas del ECMWF y del DWD; ICGC al registro; Vercel Pro; **dominio propio**; revisión de textos legales; componentes nuevos en el libro de marca; alta en Paddle (revisan el negocio) | Respuestas por escrito y cuenta de Paddle aprobada | Meteocat tarda o dice que no → «ahora» corregido no se cobra |
| **F1 · Cuentas sin pago** | Supabase UE, entrada por código/enlace y Google, preferencias guardadas, `cuenta.html` con borrar y descargar, resumen semanal del jueves | Gente registrada y correos que llegan (SPF/DKIM) | Correos en spam; la sesión en móvil |
| **F2 · Pago (MVP de pago)** | Paddle (temporada, anual, mensual), webhooks, `tiene_acceso()`, bucket privado con días 4–14, bloque «con suscripción», condiciones de venta, desistimiento | **Antes del ~1 de diciembre** (apertura de temporada) | Fuga por dejar `largo` en lo público (lo vigila la comprobación); vender días 8–14 sin precisión medida (decirlo) |
| **F3 · Alertas** | Nevada, viento, ventisca, visibilidad, ventana buena; por correo; baja con un clic; acierto de las alertas publicado | Primeros episodios de nieve | Avisos falsos que queman la confianza; volumen de correo |
| **F4 · Observación y Baqueira** | «Ahora» corregido con la XEMA (si Meteocat dice sí); datos de Baqueira por sector (si hay acuerdo); notificaciones push (PWA; en iOS sólo instalada) | Permisos por escrito | Dependencia de terceros; una sola estación XEMA dentro de la estación |
| **F5 · Varias estaciones** | Segunda estación, favoritas, comparador | ROADMAP paso 7 | Coste de construcción por estación; si llega app nativa, las reglas de pago dentro de la App Store |

Riesgos generales:

- **Una persona**: si el pipeline falla en enero, pagan y no ven datos nuevos. La
  web ya enseña la hora del dato; hace falta además un aviso a Javier (correo
  de GitHub en fallo) y un texto de estado.
- **Prometer de más**: el acierto medido es corto (desde el 15-oct). Lo que se
  vende tiene que describirse con lo medido, no con lo deseado.
- **Compartir cuentas**: aceptarlo al principio. Si se nota, limitar sesiones
  simultáneas en Supabase.
- **Encierro con el proveedor**: Supabase es Postgres (se va con `pg_dump`);
  Paddle es lo difícil de cambiar.

---

## 12. Decisiones para Javier

| # | Decisión | Propuesta |
|---|---|---|
| **D-S1** | ¿Qué se cobra? ¿Los días 4–14 pasan a ser de pago (hoy son públicos)? ¿Los días 1–3 siguen abiertos? | Días 1–3 abiertos; 4–14 de pago |
| **D-S2** | Precios y planes | Temporada 24,99 € como principal; anual 34,99 €; mensual 4,99 € |
| **D-S3** | ¿Quién vende? Autónomo o sociedad (datos del aviso legal, IVA, Verifactu) | Consultarlo con una gestoría |
| **D-S4** | Paddle (merchant of record) o Stripe directo | Paddle |
| **D-S5** | Cuentas: Supabase UE; entrada por código/enlace + Google; ¿Apple? | Supabase; Apple sólo con app de iOS |
| **D-S6** | Pasar Vercel a Pro y comprar dominio propio (necesario para correos y Google) | Sí, en F0 |
| **D-S7** | Prueba gratuita: ¿7 días, con tarjeta (Paddle) o sin tarjeta (en la base)? | 7 días con tarjeta, cancelable en un clic |
| **D-S8** | Escribir a Meteocat (uso comercial de la XEMA) y a Baqueira (D-05) | Sí, ya; puedo redactar las cartas |
| **D-S9** | Nombre de la suscripción y componentes del libro de marca (precios, candado, cuenta) | Ampliar el libro antes de F2 |
| **D-S10** | ¿Analítica de visitas? | Ninguna al principio (sin banner); si hace falta, sin cookies |

---

## 13. Fuentes consultadas (2026-10-16)

- Stripe, tarifas España: https://stripe.com/es/pricing
- Paddle, tarifas: https://www.paddle.com/pricing
- Lemon Squeezy, tarifas: https://www.lemonsqueezy.com/pricing
- Supabase, tarifas: https://supabase.com/pricing
- Clerk, tarifas: https://clerk.com/pricing
- Vercel, tarifas y uso no comercial de Hobby: https://vercel.com/pricing
- Vercel Blob privado (GA 30-06-2026): https://vercel.com/changelog/vercel-private-blob-is-now-generally-available
- OSMF, FAQ de licencia: https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ
- Función de desistimiento: https://www.iubenda.com/es/blog/la-nueva-funcion-de-desistimiento-online-que-significa-la-directiva-ue-2023-2673-para-tu-empresa/ y https://www.ocu.org/consumo-familia/compras-online/noticias/boton-desistimiento-directiva
- Licencias de los datos meteorológicos y de observación: `cota/registro.py`
  (con sus evidencias, verificadas el 2026-10-14).
