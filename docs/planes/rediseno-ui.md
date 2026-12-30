# Rediseño de la interfaz

Diseño aprobado por Nico el 30/12/2026. Es un cambio **visual y de navegación**: no cambia reglas de negocio, permisos ni cálculos.

## Referencia visual

Los archivos `docs/diseno/*.dc.html` son la fuente exacta de medidas, colores y textos. No son código para copiar: usan un formato propio (`<sc-for>`, `<sc-if>`, `<dc-import>`, `{{variable}}`) y estilos en línea. Leelos como especificación y construí todo con React, Tailwind y los componentes del repo.

| Archivo             | Pantalla                             | Ruta                           |
| ------------------- | ------------------------------------ | ------------------------------ |
| `Menu.dc.html`      | Menú lateral, abierto y achicado     | todo `/admin`                  |
| `Main.dc.html`      | Inicio (pantalla nueva)              | `/admin`                       |
| `Productos.dc.html` | Modelo de pantalla de **lista**      | `/admin/productos`             |
| `Producto.dc.html`  | Modelo de pantalla de **formulario** | `/admin/productos/:id`         |
| `Reportes.dc.html`  | Modelo de pantalla de **datos**      | `/admin/reportes`              |
| `Caja.dc.html`      | Venta en pantalla completa           | `/pos`                         |
| `Celular.dc.html`   | Panel en el celular                  | `/admin` en pantallas angostas |

Los importes, fechas y nombres del diseño son de ejemplo: nunca van fijos en el código.

## Colores

Se mantiene la paleta de marca. Se suman tonos intermedios, como variables en `@theme` de `index.css`. No uses colores sueltos en los componentes.

| Variable     | Valor     | Uso                                              |
| ------------ | --------- | ------------------------------------------------ |
| `tinta`      | `#0C1618` | Fondo general y campos                           |
| `menu`       | `#101D1F` | Menú lateral y barra superior de la caja         |
| `panel`      | `#142425` | Bloques de contenido                             |
| `panel-alto` | `#1C3435` | Dato principal, opción activa, fila seleccionada |
| `linea`      | `#1F3536` | Separadores                                      |
| `probeta`    | `#2A4B4A` | Bordes de campos y botones secundarios           |
| `reactivo`   | `#3EE6A0` | Acción principal y opción activa del menú        |
| `alerta`     | `#FFB84D` | Avisos, rechazos, stock negativo, vuelto         |
| `bata`       | `#EEF3F0` | Texto principal                                  |
| `bata-suave` | `#A9B8B4` | Texto secundario                                 |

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

| Dato                                                         | Origen                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Vendido, ventas, ticket promedio, facturadas, medios de pago | `GET /reportes/ventas` de hoy                                                                                |
| Vendido ayer y últimos 7 días                                | `GET /reportes/ventas` de los últimos 7 días                                                                 |
| Lo más vendido (4 productos)                                 | `GET /reportes/productos` de hoy                                                                             |
| Aviso de stock negativo                                      | `GET /reportes/stock-negativo`                                                                               |
| Aviso de facturas y de pagos                                 | Los mismos hooks del menú                                                                                    |
| Estado de cada caja                                          | Revisar si `GET /cajas` o `GET /cierres` alcanzan. Si falta algo, proponer el cambio mínimo antes de hacerlo |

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

## Decisiones aprobadas

Aprobadas por Nico el 30/12/2026, junto con el plan de la etapa 1.

### Menú

- **"Salir"** está siempre, también con el menú achicado (ícono debajo de la inicial), y pide confirmación.
- **Avisos:** Facturación muestra la cantidad de rechazadas; si hay un problema sin rechazadas, un punto. Mercado Pago, la cantidad de pagos para resolver.
- **Roles:** "Dueño", "Encargado" y "Cajero", como en Empleados. No se guarda el género.
- **Subítems** de 44 px, no los 40 del diseño, por el mínimo táctil.
- **Tablet (768 a 1023 px):** arranca achicado si no hay preferencia guardada. Por debajo de 768 px va la barra inferior, que se adelantó a la etapa 1.
- Achicado, el grupo de la pantalla actual queda marcado: si no, no se sabría dónde se está.
- **"Inicio"** se suma al menú y a la barra inferior en la etapa 2.

### Inicio (etapa 2)

- **Cambio en la API aprobado:** `GET /cajas` suma `openTurno: { openedAt, openedByName } | null`, con test e2e y sin migración. Quién cerró y cuándo sale de `GET /cierres`.
- El título es "Hoy en" y el nombre del comercio: no todos son kioscos.
- El QR confirmado y el manual van separados, como en Reportes.
- `openTurno` le llega al encargado con sucursal asignada solo para las cajas de la suya. Lo controla la API.
- Los centavos se ocultan en Inicio solo cuando son ",00".
- La sucursal arranca en "Todas", como en Reportes. Los avisos de facturas y pagos no cambian con el selector, para coincidir con los del menú; el de stock negativo sí.
- El aviso de stock negativo lleva a Reportes, que ya tiene esa lista. Abre directo su pestaña (`/admin/reportes?ver=stock-negativo`).
- El aviso dice "comprobante" y no "factura": la cantidad incluye notas de crédito.
- En el gráfico de 7 días, desde el millón el importe va abreviado ("$ 1,23 M"). Si no entran las columnas, va una fila por día con el importe completo.

### Productos y Reportes (etapa 3)

- **Productos:** "40 activos", sin la sucursal, que va en la columna Stock. El paginador sigue de a 50, como la API.
- **Producto:** se mantienen la sucursal del ajuste, el stock de cada sucursal, los movimientos, y quién cambió el precio y cuánto valía antes.
- **Reportes:** se mantienen las facturas de prueba, las ventas sin factura, el enlace a Facturación, el buscador de productos y la aclaración sobre los cierres.
- En Reportes los importes van con centavos, para que las columnas queden alineadas y se puedan sumar.
- En "Por día" va el nombre del día hasta una semana; en períodos más largos, la fecha, porque los nombres se repiten.
- En pantallas angostas, la lista de productos muestra nombre, stock y precio. El rubro aparece desde 768 px y el proveedor desde 1024.
- Los tests de Reportes cambian por las pestañas y los botones de período, sin quitar comprobaciones.

### Resto del panel (etapa 4)

- Los títulos de bloque pasan de `h3` a `h2`, porque el de la pantalla ahora es `h1`. Un test de Mercado Pago busca "Sucursales" con `selector: 'h3'` para comprobar que **no** está: hay que cambiarlo junto con la pantalla, o pasaría siempre.
- **Listas**: `ListTable`. Si el bloque mide menos de 40rem, cada fila pasa a ser una ficha con el nombre de cada dato. Se edita en el lugar de la fila.
- **Cierres y Comprobantes** siguen con "Ver más": su consulta no trae el total, así que no hay cantidad en el título ni "1 a 50 de 130" sin tocar la API.
- **Cierres**: al detalle se entra por el nombre de la caja, no por toda la fila.
- **Configuración de facturación** conserva los pasos numerados. "Guardar", arriba, guarda solo los datos fiscales; el certificado y la activación tienen su propio botón.
- **Mercado Pago** no tiene "Guardar" arriba: cada sucursal se activa por separado.
- Los estilos que comparten botones, enlaces y selectores de archivo están en `lib/styles.ts`.

### Caja (etapa 5)

- **Con PIN**, en lugar de "Ir al panel" se muestra "Entrar con contraseña": así un dueño que atiende con PIN no tiene que cerrar la sesión.
- Se mantienen "Cambiar caja", "Salir", escribir la cantidad (F4 y decimales), escribir con cuánto paga y registrar el QR a mano.
- Los atajos van en 13 px, no en 12.
- Los tests de textos ("Cobrar $ X", "Ventas del turno") se actualizan en el mismo commit.
- Desde tablet la caja mide lo mismo que la ventana. Se desplaza solo la lista, que deja a la vista lo último que se tocó; "Cobrar" queda fijo al pie de su columna.
- La cantidad se escribe o se cambia con − y +, que no bajan de la última unidad: para sacar un producto está el tacho.
- Los importes de la venta van sin ",00", como en Inicio. Los listados del turno y el cierre siguen con centavos.
- "¿Con cuánto paga?" suma "Justo", y mantiene hasta cuatro importes sugeridos.
- Con PIN no aparece "Ir al panel". Un cajero que entró con contraseña no ve ninguno de los dos enlaces.
- Cuántas unidades hay se cuenta sumando cantidades; si alguna tiene decimales, se cuentan los productos.

### Celular (etapa 6)

- Arriba de cada pantalla del panel se ve el comercio, la sucursal y la inicial de quien entró.
- La tabla "Por cajero" muestra cada cajero como una ficha, con todos sus datos y sin desplazarse hacia el costado.
- En la caja, las acciones del encabezado se abren con un botón. "Volver a vender" queda siempre a la vista.
- El cobro sigue debajo de la lista, pero una barra fija muestra el total y "Ir al cobro". No cobra directo, para que siempre se vea antes el medio de pago.
- Los atajos de teclado no se muestran en pantallas angostas. Siguen andando.

### Estados vacíos, de carga y de error (etapa 6)

- Están en `components/States.tsx`: `Pending` (carga y error) y `Empty` (sin datos).
- Si algo no se pudo cargar, "Reintentar" repite todos los pedidos que fallaron en esa pantalla, sin recargar la página.
- Productos ofrece "Quitar los filtros" si la búsqueda no encuentra nada.
- Si una pantalla falla al dibujarse, aparece un aviso en español con "Volver a cargar" (`routes/ErrorPage.tsx`).

### Técnicas

- Los tonos que el diseño usa y la tabla de colores no nombra también son variables de `index.css`.
- En Tailwind, un tamaño `--text-x` y un color `--color-x` con el mismo nombre chocan en `text-x`: por eso el tamaño del panel se llama `text-cuerpo`.
- Los `.dc.html` necesitan un `support.js` que no está: para compararlos se arma un intérprete fuera del repo.

## Etapas

Una rama (`feat/rediseno-ui`), al menos un commit por etapa. Al terminar cada una: typecheck, lint, tests, recorrido en Chrome en 1366×768, tablet y 390 px, y frenar para que Nico la pruebe.

- [x] 1. Base: colores, íconos, componentes comunes y menú lateral
- [x] 2. Inicio
- [x] 3. Productos, Editar producto y Reportes
- [x] 4. Resto del panel y pantalla de ingreso
- [x] 5. Caja
- [x] 6. Celular, estados vacíos, de carga y de error, y revisión final
