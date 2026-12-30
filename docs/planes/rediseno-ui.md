# Rediseño de la interfaz

Diseño aprobado por Nico el 30/12/2026. Es un cambio **visual y de navegación**: no cambia reglas de negocio, permisos ni cálculos.

## Referencia visual

Los archivos `docs/diseno/*.dc.html` son la fuente exacta de medidas, colores y textos. No son código para copiar: usan un formato propio (`<sc-for>`, `<sc-if>`, `<dc-import>`, `{{variable}}`) y estilos en línea. Leelos como especificación y construí todo con React, Tailwind y los componentes del repo.

| Archivo | Pantalla | Ruta |
|---|---|---|
| `Menu.dc.html` | Menú lateral, abierto y achicado | todo `/admin` |
| `Main.dc.html` | Inicio (pantalla nueva) | `/admin` |
| `Productos.dc.html` | Modelo de pantalla de **lista** | `/admin/productos` |
| `Producto.dc.html` | Modelo de pantalla de **formulario** | `/admin/productos/:id` |
| `Reportes.dc.html` | Modelo de pantalla de **datos** | `/admin/reportes` |
| `Caja.dc.html` | Venta en pantalla completa | `/pos` |
| `Celular.dc.html` | Panel en el celular | `/admin` en pantallas angostas |

Los importes, fechas y nombres del diseño son de ejemplo: nunca van fijos en el código.

## Colores

Se mantiene la paleta de marca. Se suman tonos intermedios, como variables en `@theme` de `index.css`. No uses colores sueltos en los componentes.

| Variable | Valor | Uso |
|---|---|---|
| `tinta` | `#0C1618` | Fondo general y campos |
| `menu` | `#101D1F` | Menú lateral y barra superior de la caja |
| `panel` | `#142425` | Bloques de contenido |
| `panel-alto` | `#1C3435` | Dato principal, opción activa, fila seleccionada |
| `linea` | `#1F3536` | Separadores |
| `probeta` | `#2A4B4A` | Bordes de campos y botones secundarios |
| `reactivo` | `#3EE6A0` | Acción principal y opción activa del menú |
| `alerta` | `#FFB84D` | Avisos, rechazos, stock negativo, vuelto |
| `bata` | `#EEF3F0` | Texto principal |
| `bata-suave` | `#A9B8B4` | Texto secundario |

- Una sola acción principal en `reactivo` por pantalla, además de "Ir a la caja" en el menú.
- Contraste mínimo de 4,5:1 en todo el texto.

## Tipografía y medidas

- Títulos y texto: Space Grotesk. Importes, cantidades y códigos: JetBrains Mono.
- Título de pantalla 28 px, título de bloque 18 px, texto 15 px en el panel y 16 px en la caja. Nada por debajo de 13 px.
- Bloques con radio de 16 px, controles con 10 px.
- Zona táctil mínima de 44 px en el panel y 48 px en la caja.
- Íconos de línea en SVG propios, en un solo archivo. Sin emojis: reemplazan a los `⚠` y `✕` actuales.

## Menú lateral

1. Arriba: logo, nombre del comercio, sucursal y botón para achicar.
2. Botón "Ir a la caja".
3. Inicio, Reportes, Cierres de caja, **Catálogo** (Productos, Aumentos, Importar, Rubros, Proveedores), Facturación, Mercado Pago, **Configuración** (Comercio, Sucursales, Cajas, Empleados).
4. **Usuario y "Salir" siempre al pie de la pantalla.** El menú mide el alto de la ventana (`h-dvh`) y queda fijo (`sticky`) mientras el contenido se desplaza. Si no entra, se desplaza solo la lista del medio: el usuario nunca queda flotando ni se va de la vista.

Comportamiento:
- Abierto mide 248 px y achicado 72 px. La preferencia se guarda en `localStorage`, con try/catch.
- Achicado muestra solo íconos, con su nombre al pasar el mouse y para lectores de pantalla. Tocar un grupo abre el menú con ese grupo desplegado.
- El grupo de la pantalla actual aparece desplegado al entrar.
- Avisos: Facturación mantiene su lógica actual (`useResumenFacturas`) y Mercado Pago la suya (`usePagosParaResolver`). Con el menú achicado se ven como un punto.
- "Comercio" sigue visible solo para `DUENO`.
- En pantallas angostas el menú se reemplaza por una barra inferior: Inicio, Reportes, Productos y Más. "Más" abre el resto.

El contenido usa todo el ancho disponible (máximo 1440 px). Se elimina el `max-w-5xl` actual.

## Inicio

Pantalla nueva en `/admin`, que hoy redirige a Productos. La ven dueño y encargado, con los mismos límites por sucursal que Reportes. Usa lo que ya existe:

| Dato | Origen |
|---|---|
| Vendido, ventas, ticket promedio, facturadas, medios de pago | `GET /reportes/ventas` de hoy |
| Vendido ayer y últimos 7 días | `GET /reportes/ventas` de los últimos 7 días |
| Lo más vendido (4 productos) | `GET /reportes/productos` de hoy |
| Aviso de stock negativo | `GET /reportes/stock-negativo` |
| Aviso de facturas y de pagos | Los mismos hooks del menú |
| Estado de cada caja | Revisar si `GET /cajas` o `GET /cierres` alcanzan. Si falta algo, proponer el cambio mínimo antes de hacerlo |

- La franja de avisos aparece solo si hay algo para revisar, y cada aviso enlaza a donde se resuelve.
- Un comercio sin ventas hoy ve los bloques en cero con un texto claro. Un comercio sin productos ve cómo cargarlos o importarlos.
- Un día sin ventas se muestra como "$ 0" ("Cerrado" en el diseño es solo un ejemplo).

## Modelos para el resto del panel

- **Lista** (Productos, Rubros, Proveedores, Empleados, Sucursales, Cajas, Cierres, Comprobantes): título con cantidad, acciones a la derecha, filtros en una línea, tabla a todo el ancho y paginador.
- **Formulario** (Producto, Comercio, configuración de Facturación, Mercado Pago): enlace para volver, título, "Guardar" arriba a la derecha y bloques por tema en dos columnas.
- **Datos** (Reportes, detalle de un cierre): el total destacado primero y el detalle abajo. Reportes se divide en tres pestañas: Ventas, Productos y Stock negativo.

## Caja

- Pantalla completa, sin menú lateral. Entra sin desplazarse en 1366×768 con 4 productos.
- El total, el medio de pago y "Cobrar" están siempre a la vista. Con muchos productos se desplaza solo la lista.
- **No se toca la lógica de venta.** Se mantienen F2, F4, F8, F9, Esc y las flechas, el foco en el buscador, el lector de códigos, el pago combinado, el QR automático y manual, el QR recuperado, los datos del cliente, la venta sin confirmar, el vuelto, el estado de la factura y la impresión del ticket.
- "Ir al panel" aparece solo para quien puede usarlo.
- El ticket impreso no cambia.

## Reglas

- No cambiar la API, salvo el dato de las cajas si hace falta y con aprobación.
- Sin dependencias nuevas.
- Los nombres accesibles que usan los tests se conservan. Si un texto cambia por el diseño, se actualiza el test en el mismo commit. No se borran tests para que pasen.
- Solo tema oscuro. El tema claro queda para después del primer piloto.

## Etapas

Una rama (`feat/rediseno-ui`), al menos un commit por etapa. Al terminar cada una: typecheck, lint, tests, recorrido en Chrome en 1366×768, tablet y 390 px, y frenar para que Nico la pruebe.

- [ ] 1. Base: colores, íconos, componentes comunes y menú lateral
- [ ] 2. Inicio
- [ ] 3. Productos, Editar producto y Reportes
- [ ] 4. Resto del panel y pantalla de ingreso
- [ ] 5. Caja
- [ ] 6. Celular, estados vacíos, de carga y de error, y revisión final
