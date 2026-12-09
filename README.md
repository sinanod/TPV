# TPV

TPV de hostelería al estilo MissTipsi, pensado para dar servicio a muchos
restaurantes:

- **Cada restaurante** tiene su TPV local: app de escritorio (que hace de
  servidor) + app de comandero para los móviles de los camareros (Android e
  iPhone). Funciona aunque se caiga
  internet.
- **Un portal en Azure** para todos: cada restaurante entra con el usuario y
  contraseña que le das de alta tú, ve su estado en vivo y sus ventas, y
  gestiona carta, impresoras, mesas y personal. No se puede usar como TPV.

Es **modular**: cada restaurante contrata solo los servicios que quiere y el
operador de la plataforma los activa desde su panel web (`/operador`):

| Servicio | Qué da | Se contrata por |
|---|---|---|
| **TPV** (base) | Servidor local y pantalla de TPV, impresión por familias, cobro, VERI*FACTU, tickets por email, portal | nº de TPV (PC) vinculados |
| **Comandero** | App de camareros en el móvil (Android e iPhone) | nº de móviles |
| **Pedidos online** | Web de pedidos para recoger con pago online | sí/no |
| **Pago en mesa con QR** | El cliente ve la cuenta y paga desde su móvil | sí/no |

Qué incluye:

- **Comandas por familias**: cada familia de productos tiene su impresora
  (barra, cocina…), de red o USB.
- **Cobro por mesa**: entero o por partes (importe libre, a partes iguales
  o eligiendo artículos), efectivo con cambio o tarjeta, desde el TPV o desde
  el comandero; y el cliente puede pagar desde su móvil con el QR de la mesa,
  también solo lo suyo (pasarela de demostración por ahora).
- **Ticket por email** al cliente, con el QR tributario.
- **Ticket con el logo** del restaurante y textos propios, ajustable desde
  el portal con vista previa y ticket de prueba.
- **Pedidos online para recoger**: cada restaurante tiene su web de pedidos
  (enlace propio o incrustada en su web) con la carta, fotos y alérgenos; el
  cliente paga online y el pedido entra solo en el TPV: la comanda sale en
  cocina, se emite la factura y el cliente recibe emails de cada paso.
- **VERI*FACTU** activable por cada restaurante en su portal: el TPV genera
  los registros y el QR, la nube los remite a la AEAT con el certificado del
  restaurante.

Diseño completo en [`ARCHITECTURE.md`](./ARCHITECTURE.md). Despliegue en
Azure y alta de restaurantes en [`cloud/README.md`](./cloud/README.md).

| Carpeta | Qué es |
|---|---|
| `server/` | Servidor del TPV local (Node + SQLite) con sincronización a la nube |
| `web/` | Interfaz del TPV local |
| `desktop/` | App de escritorio (Electron): arranca el servidor y muestra el TPV |
| `comandero/` | App de los camareros para Android e iPhone (Expo / React Native) |
| `cloud/server/` | Backend del portal (Node + PostgreSQL), CLI de altas |
| `cloud/portal/` | Web del portal de administración (React) |
| `cloud/infra/` | Plantilla Bicep para Azure |

## Probar todo en local

```bash
# 1. Portal en la nube (necesita PostgreSQL)
cd cloud/server && cp .env.example .env && npm install
npx prisma migrate dev
npm run tenant -- create --name "Bar Pepe" --username barpepe --password pepe-demo-2026 --demo \
  --modules tpv:1,comandero:3,pedidos_online,pago_mesa
npm run operator -- create --username operador --name "Operador" --password operador-local-1
npm run dev                                   # http://localhost:8080
cd ../portal && npm install && npm run dev    # http://localhost:5174

# 2. TPV local
cd server && cp .env.example .env && npm install
npx prisma migrate dev && npm run seed
cd ../web && npm install && npm run build     # el servidor sirve este build
cd ../server && npm run dev                   # http://localhost:4000

# 3. Vincular: abre http://localhost:4000 → «Portal: sin vincular · Configurar»
#    → http://localhost:8080, barpepe / pepe-demo-2026
#    Entra en el TPV con PIN 1111 (camarera de demo) o 0000 (encargado).
#    Panel del operador (servicios contratados): http://localhost:5174/operador

# App de escritorio (arranca su propio servidor local)
cd desktop && npm install && npm run dev
```

App de comandero (`comandero/`): `cd comandero && npm install && npx expo start`
y escanea el QR con **Expo Go** en el móvil (misma WiFi). En la app se pone la
dirección del PC del TPV (la muestra la app de escritorio) y el PIN. Cómo
publicarla en Google Play y App Store: [`comandero/README.md`](./comandero/README.md).

Tests: `npm test` en `server/` y en `cloud/server/` (este necesita
PostgreSQL). Prueba completa local + nube, con AEAT, SMTP e impresora
simulados: `node scripts/e2e.mjs`.
