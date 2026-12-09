# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Dueño o encargado del restaurante** (portal en la nube, `cloud/portal`): mira desde casa o fuera del local cómo va el día (caja, mesas ocupadas, pedidos online) y, cuando toca, cambia la carta, el salón, el personal, las impresoras y los ajustes. Lo usa tanto en el móvil como en el ordenador, a partes iguales.
- **Operador de la plataforma** (`/operador`): da de alta restaurantes y gestiona los servicios que contrata cada uno.
- **Personal del restaurante** (TPV de escritorio `web/` y comandero en el móvil `comandero/`): opera el servicio en el local.
- **Clientes del restaurante** (páginas públicas): ven la cuenta y pagan desde el QR de la mesa, o piden para recoger desde la web del restaurante.

## Product Purpose

TPV de hostelería para muchos restaurantes: cada local opera con su TPV propio (que funciona sin internet) y un portal en la nube permite al dueño seguir el negocio y configurarlo desde cualquier sitio. El éxito del portal es que el dueño vea de un vistazo cómo va la jornada y cambie lo que necesita sin ayuda.

## Positioning

Modular: cada restaurante contrata solo lo que usa (TPV por número de terminales, comandero por número de móviles, pedidos online, pago en mesa con QR). El TPV local sigue operando aunque se caiga internet; la nube solo observa y configura.

## Operating Context

- El portal no hace operaciones de TPV: muestra el estado en vivo y las ventas, y gestiona la configuración, que baja sola al TPV vinculado.
- Datos en directo por Socket.IO: mesas, comandas abiertas, caja del día, pedidos online.
- Idioma: castellano de España (euros con coma decimal, fechas es-ES).
- Normativa: VERI*FACTU (facturas simplificadas, rectificativas, envío a la AEAT) y alérgenos obligatorios en la carta online.

## Capabilities and Constraints

- Secciones del portal: En directo, Ventas (tickets, facturas, pagos móvil, pedidos online), Carta, Impresoras, Salón (zonas, mesas, QR), Personal, Ajustes (datos fiscales, ticket, VERI*FACTU, pagos, pedidos online, email) y Mi plan.
- Lo no contratado se oculta en el portal.
- Stack existente: React + Vite + CSS propio, sin librería de componentes; lo sirve `cloud/server` (Express) con CSP de helmet.
- El panel principal debe mostrar: comparativa con el mismo día de hace 7 días, ocupación por zona, plano de mesas con tiempo abierto e importe de cada mesa, ventas por mes y productos más vendidos.

## Brand Commitments

- El producto **aún no tiene nombre comercial**: se usa un nombre provisional neutro, fácil de sustituir. El protagonista visible es el nombre del restaurante.
- El usuario pide un portal **alegre y amigable**. Referencia aportada: un portal de hostelería de la competencia con tema claro, barra lateral y panel de indicadores; sirve de referencia funcional, no se copian su marca ni su estética.
- **Dirección elegida (diciembre 2026): el estándar de la categoría, ejecutado con el máximo acabado** (tema claro, barra lateral, panel de indicadores). Listón de calidad: el panel de Square para TPV. Preferencia permanente: lo familiar y bien hecho por encima de lo llamativo.

## Evidence on Hand

- Datos de demostración (`--demo`): carta, mesas, personal y horario de ejemplo. No hay clientes reales, testimonios ni métricas públicas: no inventarlos.

## Product Principles

1. De un vistazo: lo primero que ve el dueño responde a «¿cómo va hoy?».
2. Cero formación: cada pantalla se entiende sin manual y habla como un compañero, no como un sistema.
3. El local manda: el portal nunca bloquea ni sustituye al TPV; muestra y configura.
4. Igual de bien en el móvil que en el ordenador.
5. Solo lo contratado: nada de pantallas vacías o servicios que no se pueden usar.
