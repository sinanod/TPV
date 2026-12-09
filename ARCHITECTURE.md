# TPV — Arquitectura

TPV de hostelería al estilo MissTipsi con dos niveles:

- **En cada restaurante**, un TPV local completo: app de escritorio (que es
  también el servidor) + app de comandero (Android e iPhone) para los camareros. Es lo único que
  opera: abrir mesas, comandas, envío a cocina/barra y cobro. Funciona sin
  internet.
- **En la nube (Azure)**, un único portal de administración para todos los
  restaurantes. Cada restaurante entra con el usuario y contraseña que le da
  el operador de la plataforma. El portal no hace operaciones de TPV: muestra
  el estado en vivo y las ventas, y gestiona la configuración (carta, salón,
  personal).

```
                        Azure (una instalación para todos)
              +--------------------------------------------------+
              |  cloud/server  (Express + Socket.IO + Prisma)     |
              |     PostgreSQL, datos separados por restaurante  |
              |  cloud/portal  (React, lo sirve cloud/server)     |
              +------------------^-------------------^------------+
          HTTPS: eventos arriba  |                   |  HTTPS
          config abajo (socket)  |                   |  navegador del dueño
                                 |                   |
  Restaurante A                  |          Restaurante B ...
  +------------------------------+----+
  | desktop/ (Electron)               |
  |   └─ server/  Node + SQLite  <--- LAN --- comandero/ (móviles)
  |        └─ web/ (UI del TPV)       |
  +-----------------------------------+
```

## Componentes

| Carpeta | Dónde corre | Qué es |
|---|---|---|
| `server/` | PC del restaurante | API REST + Socket.IO + SQLite. Fuente de verdad de la operación. Sincroniza con la nube si está vinculado. |
| `web/` | PC del restaurante | Interfaz del TPV (la sirve `server/`, la muestra `desktop/`). Incluye la pantalla de vinculación con el portal. |
| `desktop/` | PC del restaurante | Electron: arranca `server/` y muestra `web/`. Enseña la IP local para los comanderos. |
| `comandero/` | Móviles de los camareros (Android e iPhone) | App Expo / React Native: comandas y cobro contra el servidor local por la WiFi del local. |
| `cloud/server/` | Azure | API multi-restaurante, sincronización, CLI de altas. |
| `cloud/portal/` | Azure | Web de administración. |

## Quién manda sobre qué

| Dato | Fuente de verdad | Dirección |
|---|---|---|
| Carta y familias, impresoras, zonas/mesas, personal (PIN), datos fiscales, diseño del ticket y logo, VERI*FACTU sí/no | Portal | nube → local (snapshot completo versionado) |
| Estado de mesas, comandas, cobros | TPV local | local → nube (eventos) |
| Facturas simplificadas y su registro VERI*FACTU (huella, QR) | TPV local (las genera) | local → nube, que las guarda tal cual y las remite a la AEAT |
| Pagos desde el móvil del cliente | Nube (pasarela) | nube → local, el TPV los registra como un cobro más |
| Pedidos online para recoger | Nube (web de pedidos + pasarela) | nube → local; el TPV los acepta solo, imprime la comanda y factura; los estados vuelven a la nube |
| Impresoras USB instaladas en el PC | App de escritorio | local → nube (para elegirlas en el portal) |

Con el TPV sin vincular, todo es local (modo autónomo, con los datos de demo
de `npm run seed`). Al vincularlo, la configuración local se sustituye por la
del portal; lo anterior queda desactivado (`active = false`), no se borra,
porque comandas antiguas lo referencian.

## Sincronización

### Vincular (una vez por TPV)

`POST /api/setup/cloud/link` en el servidor local con la URL del portal y el
usuario/contraseña del restaurante → el servidor local llama a
`POST /api/sync/register` en la nube, que devuelve un **token de dispositivo**
(en la nube solo se guarda su hash). La contraseña no se almacena en el TPV.
Solo se puede vincular sin mesas abiertas, y para desvincular hay que volver a
dar la contraseña (cualquiera en la WiFi del local llega al servidor local).

### Subida: outbox

Cada cambio de mesa o comanda en el TPV encola un evento en la tabla
`OutboxEvent` (SQLite) con el estado completo de esa mesa/comanda. Al encolar
se descartan los pendientes con la misma clave, así una comanda editada 20
veces sin conexión se envía una sola vez. Un worker los envía en lotes a
`POST /api/sync/events` cada pocos segundos y los borra al confirmarse.

- La nube aplica cada evento solo si es más reciente que lo que tiene
  (`sourceAt`/`statusAt`): los reintentos y el desorden no hacen retroceder
  el estado.
- Un evento mal formado se rechaza individualmente; no bloquea la cola.
- En cada reconexión el TPV reenvía el estado de todas las mesas y comandas
  abiertas, así la nube converge aunque se haya perdido algo.

Eventos:

- `table.status` → `{ tableId (id de la nube), status }`
- `order.upsert` → `{ localUuid, tableId, tableLabel, waiterName, status,
  paymentMethod, total, openedAt, closedAt, lines[], payments[],
  invoiceNumber }`. Cada línea lleva su id local y las unidades pagadas por
  artículos (`localId`, `paidQty`), y cada pago sus `items`. `tableLabel` y los nombres de producto van copiados para
  que el informe de ventas no cambie si luego se renombra o borra algo en la
  carta.
- `invoice.issued` → la factura con su registro de alta VERI*FACTU ya
  generado (XML, huella, QR) y los emails a los que mandar el ticket. Es
  inmutable: la nube la guarda una vez y nunca la modifica; mientras haya
  alguna sin subir, el TPV no se deja desvincular.
- `invoice.email` → reenviar el ticket de una factura a otro email.
- `payment.applied` → el TPV confirma que registró un pago móvil (o que hay
  que devolverlo porque la cuenta ya estaba cobrada).
- `device.printers` → impresoras instaladas en el PC (las USB que ve la app
  de escritorio).
- `online-order.registered` → el TPV ya tiene la comanda de un pedido online.
- `online-order.status` → pedido online listo, recogido o cancelado (con el
  motivo, que se le envía al cliente).

`invoice.issued` también lleva las rectificativas (`type: "R5"`,
`rectifiesUuid`), que se remiten a la AEAT igual que el resto.

### Bajada: configuración

Cada cambio en el portal incrementa `Tenant.configVersion` y emite
`config:updated` por el namespace `/device` de Socket.IO. El TPV descarga el
snapshot (`GET /api/sync/config`) y lo aplica en una transacción, haciendo
upsert por `cloudId`. Además consulta la versión cada 5 minutos por si se
perdió algún aviso. Al aplicarse, el servidor local emite `config:updated` a
la UI del TPV y a los comanderos, que recargan.

Si en el portal se da de baja a un camarero, su sesión en el TPV deja de
valer al llegar la configuración.

## Familias e impresoras

Cada producto pertenece a una familia (categoría) y cada familia tiene una
impresora: al enviar una comanda, el TPV agrupa las líneas nuevas por
impresora y saca un ticket en cada una (bebidas en barra, platos en cocina,
etc.). Las impresoras se dan de alta en el portal y son de dos tipos:

- **Red** (`NETWORK`): impresora térmica ESC/POS con IP fija, puerto 9100.
  El servidor local le manda el ticket directamente por TCP (página de
  códigos PC858 para tildes y €, corte de papel, QR nativo).
- **Instalada en el PC** (`SYSTEM`): USB o compartida, con su driver del
  sistema. El servidor no puede imprimir en ellas; lo hace la app de
  escritorio, que se conecta al namespace `/print-agent` del servidor local
  con un token que genera al arrancarlo, informa de las impresoras que ve y
  recibe el documento en HTML para imprimirlo en silencio.

Cada impresión queda en la tabla `PrintJob`. Si falla (impresora apagada,
sin papel…), el TPV lo avisa en pantalla y en la cabecera («⚠ N sin
imprimir») hasta que se reintenta o se descarta: un plato que no se imprime
es un plato que no sale. Además de las comandas, se imprimen la cuenta
previa («Imprimir cuenta», no es factura) y el ticket/factura al cobrar, en
la impresora de tickets elegida en el portal.

## Cobros

Una mesa se puede cobrar de una vez o por partes:

- **En el TPV o en el comandero**: importe libre, «dividir entre N» (el reparto
  se recalcula tras cada pago) o **por artículos** (cada uno paga lo que ha
  tomado), efectivo con cálculo del cambio o tarjeta, y opcionalmente el
  email del cliente.
- **Desde el móvil del cliente**: cada mesa tiene un QR (se imprimen desde
  el portal) que abre `/m/<token>` en el portal. El cliente ve la cuenta,
  paga todo, una parte o solo lo suyo eligiendo artículos, y deja su email. La nube avisa al TPV
  (`payments:pending` por socket, y además lo consulta cada minuto), que lo
  registra como un pago `ONLINE` de esa comanda.

Todos los importes se calculan en céntimos enteros. El pago que completa la
cuenta emite la factura simplificada, libera la mesa e imprime el ticket.
Reglas:

- No se puede cobrar con tarjeta más de lo pendiente; con efectivo sí (es el
  cambio).
- No se pueden quitar líneas por debajo de lo ya cobrado, ni las que tienen
  unidades pagadas por artículos.
- **Cobro por artículos**: el importe lo calcula el servidor (TPV o nube)
  con lo que valen las unidades elegidas, nunca el cliente. Cada pago guarda
  sus artículos (`PaymentItem`) y cada línea sabe cuántas unidades le quedan
  sin pagar, así no se ofrecen dos veces. Las líneas iguales (mismo producto,
  precio y nota) se muestran juntas aunque se pidieran en rondas distintas.
  Si antes se cobró una parte por importe, los artículos cuestan como mucho
  lo que queda pendiente. Un pago móvil por artículos que llega cuando el
  camarero ya ha cobrado alguno de ellos se aplica igual como importe (y lo
  que sobre, para devolver). Mientras el TPV no registra un pago móvil, la
  nube ya descuenta sus artículos de lo que ofrece a otros comensales.
- Una factura simplificada no puede superar 3.000 € (IVA incluido); por
  encima el TPV pide hacer factura completa (no implementada todavía).
- Si un pago móvil llega cuando la cuenta ya estaba cobrada en el TPV, se
  registra con importe 0 y se marca para devolver; el TPV y el portal lo
  avisan.
- Los pagos móviles son idempotentes: si el aviso llega dos veces, se
  registra una.

La pasarela es intercambiable (`PaymentProvider` en `cloud/server`). Hoy
solo existe el proveedor `demo`, que simula el cobro sin mover dinero.

## Facturación y VERI*FACTU

El TPV numera las facturas simplificadas con una serie por equipo
(`T<n>-AAAA-000001`; `L-…` si no está vinculado) para que dos TPV del mismo
restaurante nunca repitan número. Cada factura lleva el desglose de IVA por
tipo (cada producto tiene el suyo, 10 % por defecto).

**VERI*FACTU es opcional y lo activa cada restaurante desde su portal**
(Ajustes → Facturación). El sistema funciona en modalidad «solo
VERI*FACTU»: si está activado, todas las facturas se remiten a la AEAT; si
no, se emiten igual pero sin registro ni QR tributario.

Con VERI*FACTU activado, al emitir cada factura el TPV local:

1. Genera el registro de alta (`RegistroAlta`, tipo F2) según el XSD
   oficial, encadenado con la huella del registro anterior de ese equipo.
2. Calcula la huella SHA-256 con el algoritmo de la AEAT (verificado con sus
   ejemplos oficiales en los tests).
3. Imprime el QR tributario al principio del ticket, con los textos
   «QR tributario:» y «VERI*FACTU».

La nube recibe el registro sin tocarlo y lo envía al servicio web de la
AEAT (SOAP con certificado de cliente):

- Con el certificado del restaurante (o un certificado de sello), que el
  restaurante sube en el portal. Se guarda cifrado (AES-256-GCM con
  `CERT_ENCRYPTION_KEY`).
- Agrupando hasta 1.000 registros por envío y respetando el tiempo de
  espera que devuelve la AEAT entre envíos (60 s por defecto).
- Guardando la respuesta de cada registro (correcto, aceptado con errores,
  rechazado) y el CSV del envío. En el portal se ven en «Facturas».
- Entorno de **pruebas** o **producción**, elegido en el portal. Tras el
  primer envío real a producción no se puede volver a pruebas, y
  desactivarlo solo surte efecto al terminar el año (se comunica a la AEAT
  con `FechaFinVeriFactu`).

Esto es lo que avala la propia AEAT (FAQ de diciembre de 2025): el TPV
genera registro y QR, y otro componente del mismo sistema los remite sin
alterarlos.

**Rectificativas**: cuando el restaurante cancela un pedido online ya
cobrado, el TPV emite una rectificativa de factura simplificada (R5, «por
diferencias»: los mismos importes en negativo) en su serie propia
(`R-T1-2026-000001`), que identifica la factura que anula y va en la misma
cadena de huellas. El registro valida contra el XSD oficial.

Pendiente: facturas completas (F1), rectificativas de cobros en mesa y
anulaciones de registros.

## Diseño del ticket

Cada restaurante ajusta en el portal (Ajustes → Diseño del ticket) el ticket
que recibe el cliente, con una vista previa que reproduce la maqueta del TPV:

- **Logo**: se sube cualquier imagen; el navegador la reduce a 576×320 px
  como mucho (el ancho útil de una térmica de 80 mm) y la nube la vuelve a
  codificar desde los píxeles (PNG sin transparencia ni metadatos). Tamaño
  en el papel (40–100 % del ancho) y cómo pasarlo a blanco y negro: nítido
  (umbral, para logos planos) o tramado (Floyd–Steinberg, para fotos).
- **Nombre comercial** (se puede ocultar si el logo ya lo lleva), **texto de
  cabecera** y **pie** de hasta 4 líneas, y si se muestran la mesa y el
  camarero.
- Lo que exige la ley (razón social, NIF, número, fecha, desglose de IVA, QR
  tributario arriba) no es configurable.

El diseño viaja en el snapshot de configuración; el logo solo por su hash y
el TPV lo descarga aparte (`GET /api/sync/ticket-logo`) cuando cambia. Al
imprimir, el documento guardado en `PrintJob` solo lleva la referencia al
logo, que se carga al enviarlo: en ESC/POS va como imagen de trama
(`GS v 0`) reducida al ancho en puntos del papel; en impresoras USB, como
imagen en el HTML. Si el logo aún no ha llegado, el ticket sale sin él.

«Imprimir ticket de prueba» en el portal pide a cada TPV conectado (socket
`print:sample-receipt` con respuesta) que saque un ticket de ejemplo, marcado
como sin validez, en su impresora de tickets; el portal muestra cómo le fue a
cada uno. El mismo logo y textos se usan en el email del ticket y en la
página del QR de la mesa.

## Pedidos online para recoger

Cada restaurante tiene una web de pedidos en `/r/<slug>` (en el mismo
despliegue que el portal): su carta con fotos, descripciones y **alérgenos**
(obligatorios en la venta a distancia; un producto sin alérgenos declarados
no se puede vender online), horas de recogida y pago online. La misma página
se puede incrustar en la web del restaurante con un `<iframe>`
(`/r/<slug>?embed=1`; solo esa ruta admite que la incrusten otras webs) o
enlazarla desde Instagram, Google o un QR.

```
cliente ──pide y paga──▶ nube ──online-orders:pending──▶ TPV del restaurante
                          │  ◀──── reclama el pedido (solo uno de sus TPV) ──┤
                          │                                                  ├─ comanda a cocina/barra (por familias)
                          │                                                  ├─ apunta el cobro → factura (VERI*FACTU) + ticket
                          │  ◀──── online-order.registered / .status ────────┘
                          └─ emails al cliente: confirmado · listo · cancelado (con devolución)
```

- **Se aceptan solos**: el TPV que lo recibe primero lo reclama en la nube
  (operación atómica: si hay varios TPV, uno solo lo imprime) y la comanda
  sale al momento. Todo el proceso es repetible: si algo falla a medias, el
  siguiente intento sigue sin imprimir dos veces.
- **Solo se cobra si puede llegar a cocina**: la web solo admite pedidos con
  el horario abierto, sin pausa y con algún TPV del restaurante conectado.
  Si aun así ningún TPV lo recoge en 5 minutos, se cancela y se devuelve el
  dinero solo. Los pedidos sin pagar caducan a los 30 minutos.
- **Horario**: por tramos y día de la semana, en hora de España peninsular.
  Se pide mientras el tramo está abierto y se recoge dentro de ese tramo,
  de 15 en 15 minutos a partir del tiempo de preparación.
- **El precio lo pone la carta**, nunca el navegador; un pedido no puede
  pasar de 3.000 € (límite de la factura simplificada).
- **En el TPV**, «Pedidos online» (con aviso sonoro): listo (email al
  cliente), recogido, o cancelar con motivo (rectificativa R5 y devolución
  automática por la pasarela). También se pueden pausar los pedidos nuevos.
- **Pasarela**: la misma interfaz `PaymentProvider` de los pagos en mesa,
  ahora también con devoluciones. Hoy solo hay la de demostración.

## Servicios contratados (módulos)

Cada restaurante contrata servicios sueltos; no hay autoservicio: los activa
el operador de la plataforma en su panel (`/operador`) y quedan en
`TenantModule` (servicio + cantidad). Catálogo en `cloud/server/src/lib/modules.ts`.

| Servicio | Cantidad | Dónde se aplica |
|---|---|---|
| `tpv` (base, no se puede quitar) | TPV vinculados | la nube rechaza `POST /api/sync/register` por encima del número (409) |
| `comandero` | móviles | el TPV local: licencia por dispositivo (abajo) |
| `pedidos_online` | — | la web de pedidos no acepta pedidos y sus ajustes devuelven 403 |
| `pago_mesa` | — | el QR muestra la cuenta pero no deja pagar; sus ajustes devuelven 403 |

El portal del restaurante oculta lo no contratado y tiene «Mi plan» (con un
enlace para pedir cambios a `OPERATOR_CONTACT_EMAIL`). Un cambio de plan
sube la versión de configuración, así que los TPV lo reciben al momento, y
el portal se refresca con `plan:updated`. Cada acción del operador queda en
`OperatorAudit`.

**Licencia de comanderos.** La nube no ve los móviles (van por la WiFi del
local contra el TPV), así que la aplica el servidor local:

1. Todo lo que entra con PIN desde otro equipo es un comandero: la app
   manda `X-TPV-Client: comandero-android` y un identificador propio
   (`X-TPV-Device`, generado al instalar) con su nombre
   (`X-TPV-Device-Name`). El navegador del propio PC del TPV no cuenta.
2. Se registra en `Handheld` y tienen licencia **los N primeros activos por
   orden de alta**. N es lo que el snapshot llama
   `modules.comandero.availableForThisDevice`: los contratados menos los que
   usan los otros TPV del restaurante. Sin vincular hay 1 de prueba.
3. El JWT lleva el dispositivo y cada petición comprueba que sigue activo y
   con licencia: desactivarlo en el TPV (panel «Comanderos» del encargado)
   o bajar el plan lo echa en la siguiente petición (403
   `HANDHELD_NOT_ALLOWED`, la app vuelve a la entrada con el motivo).
4. El TPV informa a la nube de sus comanderos con licencia (evento
   `device.handhelds`, solo si cambian); la nube recalcula el reparto y
   avisa a los demás TPV.

## Emails al cliente

Si en el cobro se indica un email (en el TPV, en el comandero o en el pago
móvil), la nube manda el ticket por correo al cerrar la cuenta, con el QR
tributario incrustado. Los envíos van por SMTP desde una cola con
reintentos (hasta 5, caducan a los 7 días); el estado de cada email se ve en
el portal y desde ahí o desde el TPV se puede reenviar a otro email.

## Autenticación

| Quién | Cómo | Token |
|---|---|---|
| Restaurante en el portal | usuario + contraseña (bcrypt), con rate limit | JWT 12 h, se revalida que la cuenta siga activa en cada petición |
| TPV local frente a la nube | token de dispositivo aleatorio (256 bits) | revocable desde el portal |
| Personal en el TPV local | PIN | JWT local 12 h, se revalida que el usuario siga activo |
| Operador de la plataforma | usuario + contraseña en `/operador` (cuentas creadas con `npm run operator`), con rate limit | JWT 8 h, se revalida que la cuenta siga activa |
| Comandero frente al TPV local | PIN + identificador del dispositivo | el mismo JWT local, con licencia comprobada en cada petición |

Los tokens de portal, de operador y de dispositivo no son intercambiables.

## API del servidor local (`server/`, puerto 4000)

- `POST /api/auth/login { pin }` → `{ token, user }`
- `GET /api/zones`, `GET /api/tables`, `GET /api/categories`
- `POST /api/tables/:id/open`, `POST /api/tables/:id/request-bill`
- `GET /api/orders/table/:tableId`, `GET /api/orders/:id`
- `POST /api/orders/:id/lines`, `DELETE /api/orders/:id/lines/:lineId`
- `POST /api/orders/:id/send` → la comanda + `prints[]` (resultado por
  impresora)
- `POST /api/orders/:id/payments { method: CASH|CARD, amount? | items?,
  tendered?, email? }` → `{ order, change, invoice, receiptPrint }`. Sin
  `amount` ni `items`, cobra todo lo pendiente. `items: [{ lineId, qty }]`
  cobra esos artículos (el servidor calcula el importe). Las líneas de la
  comanda llevan `paidQty`.
- `POST /api/orders/:id/close { paymentMethod, email? }` → cobra todo lo
  pendiente de una vez, o libera la mesa si no tiene consumiciones
- `POST /api/orders/:id/print-bill` → cuenta previa
- `GET /api/invoices?day=AAAA-MM-DD`, `POST /api/invoices/:id/print`,
  `POST /api/invoices/:id/email { email }`
- `GET /api/printers`, `POST /api/printers/:id/test`,
  `GET /api/print-jobs/failed`, `POST /api/print-jobs/:id/retry|dismiss`
- `GET /api/dashboard/summary`
- Pedidos online: `GET /api/online-orders`, `POST /api/online-orders/:id/ready|picked-up`,
  `POST /api/online-orders/:id/cancel { reason }`, `POST /api/online-orders/pause { paused }`
- Comanderos (solo encargado): `GET /api/handhelds`,
  `POST /api/handhelds/:id/revoke|reactivate`, `DELETE /api/handhelds/:id`.
  El login acepta las cabeceras `X-TPV-Client`, `X-TPV-Device` y
  `X-TPV-Device-Name` (licencia de comandero).
- Vinculación (sin PIN): `GET /api/setup/cloud`,
  `POST /api/setup/cloud/link`, `POST /api/setup/cloud/unlink`,
  `POST /api/setup/cloud/sync`

Socket.IO `/realtime`: `table:updated`, `order:updated`, `order:sent`,
`order:closed`, `config:updated`, `payment:online`,
`print:failed`, `online-order:new`, `online-orders:updated`. `/print-agent`: solo para la app de escritorio.

## API de la nube (`cloud/server`, puerto 8080)

- Portal: `POST /api/auth/login`, `GET /api/auth/me`,
  `GET /api/portal/overview|floor|orders/open|sales`,
  `DELETE /api/portal/devices/:id`, CRUD de
  `/api/portal/categories|products|printers|zones|tables|staff`,
  `GET /api/portal/catalog`, `GET /api/portal/tables/qr`,
  `POST /api/portal/tables/:id/qr/rotate`
- Facturación: `GET /api/portal/invoices`, `POST /api/portal/invoices/:id/email`,
  `GET /api/portal/verifactu/submissions`, `GET /api/portal/online-payments`,
  `GET /api/portal/settings`, `PUT /api/portal/settings/business|verifactu|certificate|online-payments|ticket`,
  `PUT|DELETE /api/portal/settings/ticket/logo`, `POST /api/portal/settings/ticket/test-print`,
  `DELETE /api/portal/settings/certificate`
- Pedidos online (portal): `PUT /api/portal/settings/online-orders`,
  `PUT /api/portal/settings/online-orders/slug`, `PUT|DELETE /api/portal/products/:id/image`,
  `GET /api/portal/online-orders`, `POST /api/portal/online-orders/:id/refund`
- Público (cliente en la mesa, sin login): `GET /api/public/tables/:token`,
  `GET /api/public/tables/:token/logo`,
  `POST /api/public/tables/:token/payments`, `GET /api/public/payments/:id`;
  web de pedidos: `GET /api/public/r/:slug`, `POST /api/public/r/:slug/orders`,
  `GET /api/public/orders/:token`, `GET /api/public/images/:id`
- Plan: `GET /api/portal/plan`
- Operador (token de operador): `POST /api/operator/login`, `GET /api/operator/me|catalog|audit`,
  `GET|POST /api/operator/tenants`, `GET /api/operator/tenants/:id`,
  `PUT /api/operator/tenants/:id/modules|active|name`,
  `POST /api/operator/tenants/:id/reset-password`,
  `POST /api/operator/tenants/:id/devices/:deviceId/revoke`
- Sincronización: `POST /api/sync/register`, `GET /api/sync/config`,
  `POST /api/sync/events`, `GET /api/sync/online-payments`,
  `GET /api/sync/ticket-logo`, `GET /api/sync/online-orders`,
  `POST /api/sync/online-orders/:id/claim`, `POST /api/sync/online-orders/pause`
- Socket.IO `/portal` (token de portal): `live:updated`, `config:updated`,
  `devices:updated`, `plan:updated`. `/device` (token de dispositivo): `config:updated`,
`payments:pending`, `online-orders:pending`, `print:sample-receipt` (con
respuesta del TPV). `/portal` también recibe `orders:updated`.

Detalle de despliegue y operación: [`cloud/README.md`](./cloud/README.md).
