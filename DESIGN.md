---
name: Portal del restaurante
description: Portal en la nube del TPV de hostelería; el dueño ve de un vistazo cómo va hoy y configura su local.
colors:
  canvas: "#f3f5f8"
  surface: "#ffffff"
  surface-sunken: "#f7f8fa"
  surface-hover: "#f1f3f7"
  hairline: "#e6e9ef"
  hairline-strong: "#d4d9e2"
  ink: "#111827"
  ink-2: "#374151"
  muted: "#5d6677"
  faint: "#8a93a3"
  accent: "#2563eb"
  accent-hover: "#1d4fd8"
  accent-soft: "#eaf1fe"
  accent-ink: "#1e47c2"
  link: "#1f5ad8"
  success: "#137a43"
  error: "#c62f2f"
  warn: "#9a5b00"
  serious: "#b4470f"
  online: "#16a34a"
  table-free: "#16a34a"
  table-occupied: "#d03f2b"
  table-bill: "#f0ad1f"
  table-bill-ink: "#3d2a00"
  comparison-gray: "#c9d1de"
typography:
  display:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "2.35rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
    fontFeature: "\"cv11\", \"ss01\""
  headline:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.6rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  stat:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.65rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"cv11\", \"ss01\""
  label:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 500
    lineHeight: 1.4
  caption:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.76rem"
    fontWeight: 600
    lineHeight: 1.5
rounded:
  xs: "6px"
  sm: "8px"
  control: "10px"
  tile-sm: "12px"
  card: "14px"
  dialog: "16px"
  pill: "999px"
spacing:
  gutter-phone: "16px"
  gutter-tablet: "20px"
  gutter-desktop: "32px"
  tile-gap: "16px"
  section-gap: "20px"
  card-padding: "20px 24px"
  sidebar-width: "248px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.surface}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.surface-hover}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.error}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  button-danger-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "5px 11px"
    height: "32px"
  button-danger-quiet-hover:
    textColor: "{colors.error}"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "7px 14px"
  chip-active:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.card-padding}"
  stat-tile:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.stat}"
    rounded: "{rounded.card}"
    padding: "18px 20px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  nav-item-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-ink}"
  badge:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.muted}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
  badge-info:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-ink}"
  floor-tile-occupied:
    backgroundColor: "{colors.table-occupied}"
    textColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "11px 13px"
  floor-tile-bill:
    backgroundColor: "{colors.table-bill}"
    textColor: "{colors.table-bill-ink}"
    rounded: "{rounded.card}"
    padding: "11px 13px"
---

# Design System: Portal del restaurante

> Alcance: el portal del restaurante en `cloud/portal` y el panel del operador en `/operador` (mismos tokens, con cabecera superior en lugar de barra lateral). Quedan fuera las páginas públicas para clientes (`cloud/portal/src/public/*`, con su propio `public.css`), el TPV local (`web/`) y el comandero móvil (`comandero/`).

## Overview

**Creative North Star: "La libreta de caja a la vista"**

El portal responde a una sola pregunta antes que a ninguna otra: «¿cómo va hoy?». Es el estándar de la categoría (tema claro, barra lateral, panel de indicadores) ejecutado con acabado de primera; el listón es el panel de Square para TPV. Lo familiar y bien hecho gana siempre a lo llamativo: el dueño no tiene que aprender nada para leerlo, desde el móvil o desde el ordenador.

El mundo es un lienzo gris frío y claro sobre el que descansan tarjetas blancas de esquinas amables, con borde finísimo y una sombra suave desplazada hacia abajo. Un único azul hace todo el trabajo de acción, selección y «dato de este año». La alegría que pide el producto no viene de decoración: viene de las mesas. Verde suave para libre, coral para ocupada, ámbar para «pide la cuenta»; son las únicas notas de color cálido y cada una significa exactamente una cosa.

Densidad media, ritmo tranquilo. El movimiento solo acompaña cambios de estado (150–250 ms, con salida suave), el punto de «en directo» late y el cajón móvil se desliza; nada se anima al cargar y todo respeta `prefers-reduced-motion`.

**Key Characteristics:**
- Lienzo gris frío, tarjetas blancas de 14 px con borde fino y sombra suave.
- Un solo acento azul para acciones, selección, foco y la serie del año actual.
- Los colores de estado de mesa son las únicas notas alegres y tienen significado fijo.
- Inter Variable autoalojada, cifras tabulares en todo lo que se compara.
- Iconos lucide de línea; nada de glifos tipográficos como iconos.
- Movimiento solo de estado, nunca de entrada.

## Colors

Neutros fríos y un acento azul, con tres colores de estado de mesa como única calidez.

### Primary
- **Azul de acción** (`accent`): botón primario, chip seleccionado, pestaña activa, anillo de foco, interruptores encendidos, barras de «Lo más pedido», medidores del plan y la serie del año actual en el gráfico mensual. `accent-hover` es su estado de pulsación/hover y la barra del mes señalado.
- **Azul lavado** (`accent-soft`) con **Azul tinta** (`accent-ink`): fondo y texto del elemento de navegación activo, del avatar con iniciales, de la insignia informativa (p. ej. «Enviada») y del puesto n.º 1 del ranking. Es la forma de marcar «esto es lo tuyo / lo actual» sin un bloque de azul pleno.
- **Azul enlace** (`link`): enlaces de texto, «Ver como tabla» y botones-enlace. Ligeramente distinto del acento para leerse bien a tamaño de texto.

### Secondary: estados de mesa
- **Verde libre** (`table-free`): mesa libre, siempre como tinte suave (7 % sobre blanco, borde al 28 %), nunca como bloque lleno. El punto de leyenda sí es sólido.
- **Coral ocupada** (`table-occupied`): mesa ocupada, bloque lleno con texto blanco; también el tramo «ocupadas» de la barra de ocupación.
- **Ámbar cuenta** (`table-bill`) con **Tinta ámbar** (`table-bill-ink`): mesa que pide la cuenta, bloque lleno con texto oscuro (el blanco no contrasta sobre ámbar).

### Tertiary: estados del sistema
- **Verde correcto** (`success`): texto de cambio positivo, «en directo», insignias OK, aceptada por la AEAT.
- **Rojo error** (`error`): errores, cambio negativo, botones de borrar, filas con error, insignia de alerta en pestañas.
- **Ocre aviso** (`warn`): texto de avisos y pendientes; su fondo se deriva del ámbar (`table-bill` al 14–16 %).
- **Teja grave** (`serious`): solo «aceptada con errores» en VERI\*FACTU.
- **Verde en línea** (`online`): punto de conexión del TPV y de los avisos emergentes; lleva un halo del 22 %.

### Neutral
- **Lienzo frío** (`canvas`): fondo de toda la aplicación.
- **Blanco tarjeta** (`surface`): tarjetas, barra lateral, controles, ventanas modales.
- **Hundido** (`surface-sunken`): cabeceras de tabla, insignias neutras, fondo del selector de zona, filas de detalle.
- **Hover** (`surface-hover`): fondo de filas, botones y elementos de navegación al señalar.
- **Filete** (`hairline`) y **Filete marcado** (`hairline-strong`): bordes de tarjeta y separadores; bordes de controles (botón, campo, chip).
- **Tinta** (`ink`), **Tinta 2** (`ink-2`), **Apagado** (`muted`), **Tenue** (`faint`): títulos y cifras; etiquetas de formulario y navegación; texto secundario y ejes; marcadores de posición e iconos de navegación en reposo.
- **Gris de comparación** (`comparison-gray`): la serie del año anterior en el gráfico mensual y su muestra en leyenda y tooltip. Nada más.

### Named Rules
**The One Blue Rule.** El azul es el único color de interacción. Si algo se pulsa, está seleccionado o es «este año», es azul; ningún otro tono hace de acento.

**The Amber Means Bill Rule.** El ámbar lleno significa solo «pide la cuenta». Los avisos usan ocre sobre un tinte claro de ámbar, nunca el bloque ámbar lleno.

**The Derived Tint Rule.** Los fondos de estado no son tokens propios: se derivan con `color-mix(in srgb, <estado> N%, var(--surface))` (7–20 %), y el texto va en el tono legible del estado.

## Typography

**Display Font:** Inter Variable (autoalojada con `@fontsource-variable/inter`, respaldo `Inter, system-ui, -apple-system, "Segoe UI", sans-serif`)
**Body Font:** la misma
**Label/Mono Font:** `ui-monospace, "Cascadia Mono", Menlo, monospace` solo para `code`

**Character:** una sola familia neutra y cercana, con las alternativas `cv11` y `ss01` activadas en todo el documento para una «a» y unas cifras más amables. La jerarquía sale del peso (400–750) y del tracking negativo en cifras grandes, no de cambiar de familia.

### Hierarchy
- **Display** (700, 2.35rem, 1.15, −0.025em): solo la cifra protagonista del panel «Hoy» (ventas del día). En móvil baja a 2rem.
- **Headline** (700, 1.6rem, 1.2, −0.02em): título de página. 1.4rem en móvil.
- **Stat** (700, 1.65rem, 1.15, −0.025em): cifras del resto de indicadores; 1.3rem en móvil. Los indicadores de Ventas (`.kpi`) usan 1.5rem.
- **Title** (650, 1.05rem): título de tarjeta (`h2` de panel). Las ventanas modales usan 1.15rem.
- **Body** (400, 15px, 1.5): texto general; 14.5px en móvil. Párrafos explicativos a 70ch como máximo.
- **Label** (500, 0.85rem): etiquetas de formulario, de indicador y de leyenda; en frase normal, sin mayúsculas forzadas.
- **Caption** (600, 0.76rem): insignias; las cabeceras de tabla van a 0.8rem/600 en tono apagado; las ayudas a 0.78–0.82rem.

### Named Rules
**The Tabular Figures Rule.** Toda cifra que se compara con otra (importes de tabla, unidades, totales de mesa, ejes, tooltips, recuentos) lleva `font-variant-numeric: tabular-nums`.

**The Sentence Case Rule.** Etiquetas, botones y títulos van en minúscula de frase y hablan como un compañero («Ver como tabla», «Pide la cuenta»). No hay antetítulos ni etiquetas en versalitas sobre los títulos.

## Layout

- **Armazón:** barra lateral fija de 248 px (`sidebar-width`) a la izquierda y contenido con `max-width` de 1360 px más la barra. El panel del operador no tiene barra lateral: cabecera superior fija y contenido centrado a 1200 px.
- **Márgenes laterales:** 32 px en escritorio, 20 px por debajo de 1024 px, 16 px por debajo de 720 px (`--gutter`).
- **Página:** cabecera de página (título + subtítulo apagado a la izquierda, acciones a la derecha, alineadas por abajo) con 1.5rem de aire inferior; luego tarjetas apiladas con 1.25rem entre ellas.
- **Panel «Hoy»:** fila de cuatro indicadores (el primero, protagonista, 1.35 fr) con 1rem de hueco; debajo una rejilla de 3 columnas con 1.25rem de hueco donde las tarjetas anchas ocupan 2. A 1280 px: 2+2 indicadores y rejilla de 2 columnas con `grid-auto-flow: dense`. A 720 px: una columna; el indicador protagonista y el cuarto ocupan el ancho completo.
- **Rejillas fluidas:** `repeat(auto-fill, minmax(...))` para plano de mesas (118 px, 96 px en móvil), comandas (240 px), indicadores de Ventas (190 px; 2 columnas en móvil) y tarjetas del plan.
- **Puntos de corte:** 1280 (panel), 1100 (`two-col` a una columna), 1024 (barra lateral → cajón), 900 (vista previa del ticket), 720 (teléfono: formularios a una columna, acciones a ancho completo).
- **Móvil:** barra superior fija y translúcida (blanco al 92 % con desenfoque) con botón de menú, nombre del restaurante y avatar; la barra lateral pasa a cajón que se desliza desde la izquierda sobre un velo del 30 %. Las tablas anchas hacen scroll horizontal dentro de su tarjeta; la página nunca.

**The One Card Deep Rule.** Una tarjeta nunca contiene otra tarjeta. Dentro de un panel, las agrupaciones se separan con un filete superior (`border-top` de 1 px) o con un `fieldset` de borde fino, no con otra superficie con sombra.

## Elevation & Depth

Sistema híbrido de profundidad mínima: tarjetas apenas levantadas del lienzo por una sombra doble muy suave más el filete, y una sombra más profunda reservada a lo que flota (modal, tooltip, aviso emergente, cajón abierto). Las tarjetas no cambian de elevación al pasar el ratón; solo las baldosas de mesa se levantan 1 px.

### Shadow Vocabulary
- **Tarjeta** (`box-shadow: 0 1px 2px rgba(16,24,40,.04), 0 2px 6px rgba(16,24,40,.04)`): todas las tarjetas e indicadores en reposo.
- **Flotante** (`box-shadow: 0 12px 32px rgba(16,24,40,.14), 0 2px 6px rgba(16,24,40,.06)`): modal, tooltip del gráfico, aviso emergente, cajón móvil abierto, tarjeta de acceso.
- **Control** (`box-shadow: 0 1px 2px rgba(16,24,40,.05)`): botones con borde en reposo; desaparece al pulsar.
- **Segmento activo** (`box-shadow: 0 1px 2px rgba(16,24,40,.08), 0 1px 4px rgba(16,24,40,.05)`): la opción elegida del selector de zona, que se ve como una pastilla blanca sobre el fondo hundido.
- **Mesa con estado** (`box-shadow: 0 2px 6px color-mix(in srgb, <estado> 30–35%, transparent)`): halo teñido bajo las baldosas ocupada y cuenta; al señalar, `0 6px 16px rgba(16,24,40,.1)` y `translateY(-1px)`.
- **Anillo de foco de campo** (`box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent)`): campos de texto enfocados.

### Named Rules
**The Soft Offset Rule.** Las sombras son siempre difusas, desplazadas hacia abajo y teñidas del gris azulado de la tinta (`rgba(16,24,40,…)`); nunca negras, nunca duras.

## Shapes

Esquinas amables y consistentes por tamaño: cuanto mayor la pieza, mayor el radio. Tarjetas e indicadores a 14 px (12 px en móvil), baldosas de mesa también a 14 px, controles (botones, campos, elementos de navegación) a 10 px, piezas pequeñas (rango, cabecera de tabla, cajas de error) a 8 px, `code` y esqueletos a 6 px, modales a 16 px. Insignias, chips, pastillas y barras de ocupación son píldoras completas. Las columnas del gráfico tienen la punta redondeada a 4 px y la base recta; las barras de «Lo más pedido» igual, redondeadas solo en el extremo. Los bordes son filetes de 1 px; los 2 px se reservan a la pestaña activa y a alertas fuertes.

## Components

### Buttons
Botones sólidos, cómodos al dedo y sin aspavientos.
- **Shape:** esquinas suaves (`rounded.control`), alto mínimo 40 px (32 px en la variante pequeña), icono y texto con 0.45rem de separación, peso 600.
- **Primary:** fondo azul, texto blanco. Uno por vista para la acción principal.
- **Secondary (por defecto):** blanco con borde `hairline-strong` y sombra de control; hover a `surface-hover`.
- **Ghost:** sin fondo ni borde; para menú, cerrar y salir.
- **Danger:** blanco con texto rojo y borde rojo al 40 %; hover con tinte rojo del 7 %.
- **Danger quiet:** borrar en cada fila de tabla; en reposo es un botón fantasma gris apagado y solo se vuelve rojo al señalarlo o enfocarlo. Así una tabla larga no es una columna de rojo.
- **Hover / Focus:** transición de 150 ms en fondo, borde y sombra; foco con contorno azul de 2 px separado 2 px. Desactivado al 50 % de opacidad.

### Chips
- **Style:** píldora blanca con borde `hairline-strong`, texto `ink-2` a 0.88rem/500 (selector de periodo en Ventas).
- **State:** el seleccionado se rellena de azul con texto blanco; hover a `surface-hover`.

### Selector de zona (segmentado)
Fondo hundido con borde fino y 4 px de relleno; cada zona es un botón transparente con su recuento en una pastilla gris tabular. La zona activa es una pastilla blanca con la sombra de segmento activo. Lleva `role="tablist"`.

### Cards / Containers
- **Corner Style:** `rounded.card`.
- **Background:** blanco sobre el lienzo.
- **Shadow Strategy:** sombra de tarjeta (ver Elevation & Depth).
- **Border:** filete `hairline` de 1 px.
- **Internal Padding:** 20 px × 24 px (16 px en móvil). Cabecera de tarjeta con título 1.05rem/650 y subtítulo apagado pequeño, acciones a la derecha.

### Indicadores (stat tile)
Etiqueta apagada arriba, cifra grande en tinta, y debajo el cambio frente al mismo día de la semana pasada: icono lucide de tendencia (15 px) y porcentaje en negrita, verde si sube, rojo si baja, gris con un guion si no cambia. El indicador protagonista lleva un degradado vertical de `accent-soft` a blanco y borde ligeramente azulado, y la cifra en tamaño display.

### Inputs / Fields
- **Style:** blanco, borde `hairline-strong`, `rounded.control`, 10 × 12 px de relleno; etiqueta encima en `label` (`ink-2`).
- **Focus:** borde azul más anillo azul del 18 % de 3 px; sin contorno del navegador.
- **Error / Disabled:** `fieldset` inválido con borde rojo y anillo rojo de 1 px; mensaje en rojo debajo. Casillas y radios toman el azul con `accent-color`.

### Navigation
- **Barra lateral:** cabecera con avatar de iniciales (cuadrado redondeado `accent-soft`/`accent-ink`) y el nombre del restaurante como protagonista; debajo «Portal del restaurante» en apagado. Elementos con icono lucide de 19 px a trazo 1.9 y texto 500 en `ink-2`; hover a `surface-hover`; el activo en `accent-soft` con texto `accent-ink` a 600 y el icono en azul. Pie con «Salir».
- **Móvil:** barra superior translúcida con el nombre del restaurante; el cajón se desliza en 250 ms y se cierra con Escape, con el velo o al navegar.
- **Pestañas:** texto apagado a 600 con subrayado de 2 px; la activa en tinta con subrayado azul.
- **Operador:** cabecera superior pegajosa y translúcida con navegación de pestañas subrayadas (misma gramática que las pestañas).

### Insignias
Píldora pequeña (caption) neutra; las de estado usan tinte derivado sin borde: azul para información y «Enviada», ocre sobre ámbar claro para pendiente, verde para servido/correcto, rojo para rechazado.

### Plano de mesas (componente firma)
Una baldosa de 14 px por mesa con número grande (1.6rem/750), tiempo abierta y total de la cuenta en cifras tabulares. Libre: tinte verde suave con «Libre · N pax». Ocupada: bloque coral con texto blanco. Pide la cuenta: bloque ámbar con tinta oscura y el rótulo «Pide la cuenta». Los cambios de estado se funden en 200 ms con `cubic-bezier(0.16,1,0.3,1)`. Siempre acompañado de la leyenda de puntos Libre / Ocupada / Pide la cuenta, y cada baldosa con su `aria-label` completo.

### Gráfico de ventas por mes
Columnas agrupadas: año actual en azul, año anterior en gris de comparación; leyenda con muestras encima, eje en euros redondos con rejilla de filete, mes actual en negrita. Cada mes es enfocable; al señalarlo aparece un fondo azul del 6 % y un tooltip flotante con los dos importes. Debajo, «Ver como tabla» abre la misma información en una tabla de datos (chevron lucide que gira 90°). Las series únicas (como «Lo más pedido») van solo en azul, con las unidades rotuladas «uds».

### En directo
Pastilla verde clara junto al título con un punto que late (2 s, anillo que se expande); si no hay conexión, pastilla gris y punto tenue sin latido.

### Tablas de datos
Cabecera hundida en apagado 0.8rem/600 con esquinas superiores de 8 px, filas con filete inferior, números alineados a la derecha y tabulares, filas clicables con hover y foco visibles. Detalles desplegables con chevron lucide de 16 px a trazo 1.9.

## Do's and Don'ts

### Do:
- **Do** poner las cifras del día primero: la vista «Hoy» abre con los indicadores y la comparación con hace 7 días.
- **Do** usar el azul (`accent`) para todo lo seleccionado, pulsable o «de este año», y solo para eso.
- **Do** reservar coral, ámbar y verde de mesa a los estados de mesa y su leyenda; acompañar siempre el color con texto («Pide la cuenta», «Libre · 4 pax»).
- **Do** derivar los fondos de estado con `color-mix` al 7–20 % sobre `surface` en lugar de inventar tokens nuevos.
- **Do** usar iconos lucide (19 px a trazo 1.9 en navegación y chevrons; 15–20 px en botones e indicadores) con `aria-hidden`.
- **Do** dar a todo gráfico de dos series su leyenda, su tooltip al señalar o enfocar y su vista «Ver como tabla».
- **Do** animar solo cambios de estado (150–250 ms, salida `cubic-bezier(0.16,1,0.3,1)` en lo que se mueve) y dejar que `prefers-reduced-motion` lo anule.
- **Do** mostrar el nombre del restaurante como protagonista; el producto usa un nombre provisional neutro.

### Don't:
- **Don't** anidar tarjetas: una tarjeta dentro de otra se separa con un filete, no con otra superficie.
- **Don't** usar el ámbar lleno para avisos genéricos: significa solo «pide la cuenta».
- **Don't** usar glifos tipográficos (›, ▶, ⚠, ✕) como iconos; van iconos lucide.
- **Don't** pintar de rojo los botones de borrar en cada fila; van en la variante discreta y se encienden al señalarlos.
- **Don't** animar nada al cargar ni añadir movimiento decorativo; el esqueleto de carga es la única animación en reposo junto al punto en directo.
- **Don't** usar sombras negras o duras; las sombras son difusas y teñidas de `rgba(16,24,40,…)`.
- **Don't** añadir antetítulos o etiquetas en mayúsculas sobre los títulos.
- **Don't** mostrar cifras sin `tabular-nums` cuando se comparan en columna o en barra.
