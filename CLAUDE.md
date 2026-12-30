# Codelabs POS

Sistema de punto de venta (POS) en la nube para kioscos, almacenes y cafeterías de Argentina (venta de mostrador). Es un producto SaaS de Codelabs (agencia digital, Buenos Aires) que se cobra con un abono mensual por comercio o por caja.

Nombre comercial: **pendiente**. Hasta definirlo se usa "Codelabs POS".

## Objetivo actual: MVP

El MVP es la versión mínima que un comercio puede usar todos los días: cargar productos, vender, cobrar, cerrar caja y facturar. **No agregues funcionalidades fuera del MVP** sin que se pida explícitamente. Si algo parece necesario, proponelo y esperá confirmación.

### Módulos del MVP (en este orden)

- [x] 1. **Base multi-cliente**: comercio, sucursal, usuarios, roles (dueño, encargado, cajero), login y PIN por empleado
- [x] 2. **Catálogo**: productos, códigos de barra, rubros, proveedores, stock por sucursal, importación por Excel y aumentos masivos (por %, rubro o proveedor)
- [x] 3. **Punto de venta**: escaneo o búsqueda, carrito, descuentos, medios de pago (efectivo, QR, débito/crédito como registro manual, transferencia) y ticket
- [x] 4. **Caja**: arqueo detallado, ingresos y retiros de efectivo (la apertura y el cierre mínimos están en el 3)
- [x] 5. **Facturación ARCA**: factura B y C, nota de crédito. Primero en homologación
- [x] 6. **Mercado Pago**: QR dinámico con confirmación automática por webhook, conexión por OAuth, alta de sucursales y cajas, devoluciones y pagos para resolver. Probado con cuentas de prueba
- [x] 7. **Reportes básicos**: ventas por día, producto, medio de pago y cajero, estado de las facturas y stock negativo

### Fuera del MVP (no construir todavía)

Venta por peso con balanza, modo sin internet, multi-sucursal con transferencias de stock, bot para el dueño, cobro automático de suscripciones, mesas y comandas para cafeterías, app nativa Android y agente local de impresión ESC/POS.

**Primeras mejoras después del MVP**: mostrar la ganancia en los reportes (cada venta ya guarda el costo cargado en ese momento; falta decidir qué mostrar con los productos sin costo) y exportar los reportes a Excel.

Dejá el diseño preparado para que se puedan sumar sin reescribir. Por ejemplo, la cantidad de cada ítem admite decimales para la futura venta por peso, y toda tabla tiene `sucursalId` cuando corresponde.

## Stack

| Capa | Tecnología |
|---|---|
| Monorepo | pnpm workspaces |
| Lenguaje | TypeScript estricto en todo el repo |
| API | NestJS (`apps/api`) |
| Base de datos | PostgreSQL + Prisma |
| Front | React + Vite (`apps/web`): POS y panel de administración en la misma app, con rutas `/pos` y `/admin` |
| Estado del servidor | TanStack Query |
| Ruteo | React Router |
| Estilos | Tailwind CSS |
| PWA | vite-plugin-pwa (el POS se instala como app en PC y Android) |
| Validación | Zod, con esquemas compartidos en `packages/shared` |
| Tests | Vitest (web y shared), Jest + Supertest (api, e2e contra una base de test) |
| Deploy | Railway (api + PostgreSQL). Front estático en Railway |

### Estructura

```
apps/
  api/        NestJS: un módulo por dominio (auth, comercios, usuarios, catalogo, ventas, caja, facturacion, pagos, reportes)
  web/        React: /pos (pantalla de venta) y /admin (panel del dueño)
packages/
  shared/     Esquemas Zod, tipos y utilidades de dinero compartidas por api y web
```

## Reglas de dominio (no negociables)

1. **Multi-cliente**: toda tabla de negocio lleva `comercioId`. Ninguna consulta puede leer o escribir datos de otro comercio. El `comercioId` sale siempre del usuario autenticado, nunca del body o la URL. Aplicalo de forma centralizada (guard + extensión de Prisma) y cubrilo con tests.
2. **Dinero**: los importes se guardan como **enteros en centavos** (`Int`/`BigInt`), nunca como `float`. Los cálculos de dinero se hacen con las utilidades de `packages/shared`. Moneda: ARS.
3. **Cantidades**: `Decimal` con 3 decimales (para soportar kilos más adelante).
4. **Transacciones**: una venta (cabecera + ítems + descuento de stock + movimiento de caja) se guarda en una única transacción. Si algo falla, no queda nada a medias.
5. **Precios históricos**: cada ítem de venta guarda el precio y la descripción del momento de la venta. Cambiar un producto no modifica ventas pasadas.
6. **Nada se borra físicamente** en ventas, caja ni facturas: se anula, con motivo, usuario y fecha. Los productos se desactivan.
7. **Una venta requiere una caja abierta** del usuario o de la terminal.
8. **Zona horaria**: `America/Argentina/Buenos_Aires` para los cierres de caja y los reportes por día. En la base, timestamps en UTC.
9. **Stock**: puede quedar negativo (el comercio vende igual), pero se marca y se muestra en reportes.

## Catálogo (decisiones)

- **Stock**: cantidad por producto y sucursal, con ajuste manual (motivo obligatorio) y columna opcional en el Excel. Cada cambio deja un movimiento.
- **IVA**: alícuota por producto, 21 % por defecto.
- **Costo**: opcional en el producto y en el Excel, para mostrar márgenes más adelante. El cajero nunca lo recibe.
- **Aumentos masivos**: se calculan sobre el precio de venta, no sobre el costo.
- El precio es el mismo en todas las sucursales. Todo cambio de precio queda en el historial.

## Ventas y caja (decisiones)

- **Turno por caja física**, no por persona: al cambiar de cajero con PIN sigue el mismo turno, y cada venta registra quién la hizo. Una caja tiene un solo turno abierto.
- **Descuentos del cajero**: con tope por comercio, que define el dueño (10 % al inicio). Dueño y encargado, sin tope.
- **Anular una venta**: solo dueño o encargado, también con su PIN en la caja, con motivo y mientras el turno siga abierto. Devuelve el stock y resta de la caja.
- **Ingresos y retiros**: siempre en efectivo y con motivo. Cualquiera registra ingresos; retirar y anular es del dueño o el encargado, también con su PIN. No se retira más de lo que debería haber. Anular crea el movimiento inverso.
- **Arqueo a ciegas**: con el turno abierto, la api no le manda al cajero el efectivo esperado ni el vendido en efectivo. Ve la diferencia al cerrar; en un arqueo parcial, no.
- **Historial de cierres**: un turno cuenta en el día en que cerró. El encargado con sucursal asignada ve solo la suya.
- **Cobro sin duplicados**: cada cobro lleva un `requestId`; repetirlo devuelve la venta ya guardada.
- El total lo calcula la api con las mismas funciones de `packages/shared` que usa la pantalla. Si un precio cambió, no cobra.

## Facturación ARCA (ex AFIP)

- Web services oficiales de facturación electrónica (autenticación WSAA + WSFEv1). Comprobantes: Factura B, Factura C, Nota de crédito B y C.
- Desarrollo siempre contra **homologación**. Producción solo con configuración explícita por comercio.
- Certificado y clave privada **por comercio**, guardados cifrados (nunca en el repo ni en logs).
- La numeración la da ARCA: consultar el último comprobante autorizado antes de emitir.
- Si ARCA no responde, la venta se guarda igual y la factura queda **pendiente** para reintentar. Nunca se pierde una venta por un error de facturación.
- Guardar CAE, vencimiento del CAE y la respuesta completa de ARCA.
- Antes de implementar, verificar la documentación oficial vigente de ARCA: no asumir campos ni versiones de memoria.

### Decisiones

- **Se factura toda venta**, sin preguntar, mientras el dueño tenga la facturación activa y la sucursal tenga punto de venta. Factura A queda afuera por ahora.
- **Emisión en segundo plano**: el comprobante se guarda `PENDIENTE` en la misma transacción que la venta y `EmisionService` lo emite después del commit, de a uno por comercio. Si la respuesta del CAE se pierde, a los segundos se consulta si salió igual. La caja espera el CAE hasta 5 segundos para imprimir; si no llega, el ticket sale como no válido como factura y se reimprime después desde la caja o desde Facturación.
- **Estados**: `PENDIENTE`, `AUTORIZADO`, `RECHAZADO` (se corrige y reintenta a mano) y `CANCELADO` (la venta se anuló antes de salir). Un error de configuración frena todo el comercio hasta corregirlo; si ARCA no responde, se reintenta solo.
- **Sin duplicados**: el número se guarda antes de pedir el CAE. Si la respuesta se pierde, primero se consulta ese número en ARCA.
- **Anular una venta facturada** genera su nota de crédito por el total.
- **Fecha**: la de la venta hasta 5 días; después, la de emisión.
- **Documento del cliente**: solo desde $ 10.000.000 (RG 5866/2026). El límite está en `packages/shared`.
- **Ambiente**: cambiarlo apaga la facturación. Lo de homologación se imprime como prueba, sin valor fiscal.
- El certificado y la clave se cifran con `ENCRYPTION_KEY`: si se pierde, cada comercio tiene que generar otro certificado.
- **A confirmar con un contador**: los productos con IVA 0 % se informan como alícuota 0 %, no como exentos, y la leyenda de la Ley 27.743 se imprime solo en la B.

## Mercado Pago

- QR dinámico por venta. La confirmación del pago llega por webhook y se valida la firma.
- Las credenciales son por comercio y se guardan cifradas.
- Verificar la documentación oficial vigente antes de implementar.

### Decisiones

- **API de Orders** (`/v1/orders`, `type: "qr"`, modo dinámico), sin SDK. Cada caja necesita su sucursal y su caja creadas en Mercado Pago (`Sucursal.mpStoreId`, `Caja.mpPosId`).
- **La venta se guarda cuando el pago se confirma**, no al mostrar el QR. Mientras tanto hay un `CobroQr` con la venta ya calculada: un cambio de precio en el medio no la modifica.
- **El webhook solo avisa**: con cada aviso firmado se consulta la order, y vale lo que diga Mercado Pago (estado, referencia e importe exacto). Si el aviso no llega, lo confirman la consulta de la caja o una tarea cada 30 segundos. Con credenciales de prueba se configura en la cuenta vendedora de prueba; con OAuth, en la aplicación de Codelabs.
- **El QR vence a los 5 minutos.** En un pago combinado lleva solo su parte.
- **QR manual**: se mantiene como respaldo, sin confirmación, y se distingue en la lista de ventas (`qr: CONFIRMADO | MANUAL`).
- **Cierre de caja**: no se cierra con un cobro sin terminar. Si ya venció y no se pudo confirmar, solo dueño o encargado.
- **Para resolver**: si entra un pago y la venta no se puede guardar (caja cerrada, importe distinto), el cobro queda `PARA_RESOLVER`. Nunca se descarta un pago. El dueño o el encargado (de esa sucursal) decide desde el panel: guardar la venta en el turno abierto de la misma caja, devolver el dinero o marcarlo como resuelto a mano, con nota.
- **QR en curso**: si se cierra la ventana con un QR a la vista, al reabrir la caja aparece para seguir esperándolo o cancelarlo.
- **Conexión**: OAuth (con PKCE) y una sola aplicación de Codelabs. El dueño autoriza desde el panel; no se copian tokens a mano. El token dura 180 días y se renueva solo 30 días antes; si no se puede, el panel pide reconectar. Fuera de producción solo se aceptan usuarios de prueba (con credenciales normales: las orders con QR rechazan las de tipo `TEST`). Para probar, la aplicación tiene que ser de una cuenta de prueba **Integrador**: con la de la cuenta real, crear el QR falla con `merchant_order_creation_error`.
- **Sucursales y cajas**: el dueño carga la dirección real de cada sucursal. Mercado Pago exige coordenadas y una ciudad de su lista. Las cajas nuevas se crean solas.
- **Devolución**: anular una venta con QR confirmado devuelve el pago completo, solo dueño o encargado. El pedido se guarda con la anulación y se reintenta solo; si Mercado Pago lo rechaza, queda para resolver.

## Reportes (decisiones)

- **Día de una venta**: el día en que se cobró, no el del cierre. Un turno que pasa la medianoche no coincide con el reporte de ese día, y la pantalla lo aclara.
- **Anuladas**: no suman en ningún total. Se cuentan aparte, a nombre de quien hizo la venta.
- **Descuentos**: cada producto lleva los suyos; los hechos sobre toda la venta van en una línea aparte, así la suma coincide con el total.
- **Productos**: se agrupan por producto y con el nombre actual, aunque se haya renombrado.
- **Facturas**: se cuenta el estado de la factura de cada venta vigente. Las de homologación se distinguen como de prueba.
- **Acceso**: dueño y encargado (con sucursal asignada, solo la suya). El cajero no, porque le revelaría el arqueo.
- **Período**: hasta un año. Los índices `*_reporte_idx` tienen todas las columnas que usan las consultas: si una pasa a leer otra columna, hay que sumarla al índice.

## Impresión de tickets (MVP)

- Ticket en HTML/CSS para papel de 58 mm y 80 mm (configurable por comercio), impreso con `window.print()`.
- En PC se recomienda el modo de impresión silenciosa de Chrome. Todavía no hay agente local ni ESC/POS.
- El lector de código de barras funciona como teclado (escribe el código y envía Enter): el input de búsqueda del POS siempre tiene el foco y procesa el Enter.

## Seguridad

- Auth: access token de vida corta + refresh token en cookie httpOnly. Contraseñas con argon2 o bcrypt.
- PIN de empleado: solo para cambiar de cajero dentro de una sesión de terminal ya autenticada. Se hashea y tiene límite de intentos.
- Roles: `DUENO`, `ENCARGADO`, `CAJERO`. Permisos chequeados en la API, no solo en el front.
- Alta de comercios: la hace Codelabs con un comando interno o seed. Sin registro público por ahora.
- Recuperación de contraseña: manual, sin email por ahora. El dueño resetea la contraseña y el PIN de sus empleados desde el panel; la contraseña del dueño la resetea Codelabs con un comando.
- Secretos solo en variables de entorno. Nunca commitear `.env`. Mantener `.env.example` actualizado.
- Datos personales de clientes (Ley 25.326): pedir solo lo necesario para facturar.

## UX del POS

- Pensado para mostrador: velocidad ante todo. Vender un producto escaneado tiene que tomar un escaneo + un botón de cobrar.
- Atajos de teclado para las acciones frecuentes (cobrar, cancelar, buscar, cambiar cantidad).
- Botones grandes, aptos para pantalla táctil. Debe funcionar bien en 1366×768 y en tablets Android.
- Textos de la interfaz en español rioplatense, claros y cortos.

### Marca

- Colores: Tinta `#0C1618` (fondos, texto), Probeta `#2A4B4A` (superficies), Reactivo `#3EE6A0` (acento principal), Alerta `#FFB84D` (detalles), Bata `#EEF3F0` (texto principal). Proporción 60 / 30 / 10.
- Tonos intermedios, siempre como variables de `@theme` en `apps/web/src/index.css` y nunca sueltos en un componente: `menu` `#101D1F`, `panel` `#142425` (bloques), `panel-alto` `#1C3435` (dato principal, fila activa), `linea` `#1F3536` (separadores), `bata-suave` `#A9B8B4` (texto secundario). Los de avisos, estados y gráficos están en el mismo archivo.
- Una sola acción principal en Reactivo por pantalla, además de "Ir a la caja". Alerta es para avisos, rechazos, stock negativo y vuelto. Solo tema oscuro.
- Contraste mínimo de 4,5:1 y nada por debajo de 13 px. Zona táctil de 44 px en el panel y 48 px en la caja. Bloques con radio de 16 px y controles de 10 px.
- Íconos de línea propios en `components/icons.tsx`. Sin emojis.
- Tipografías: Space Grotesk (títulos y texto) y JetBrains Mono (números, códigos, montos).

### Menú del panel

- Las secciones están en una sola lista (`routes/admin/menu.ts`), que usan el menú lateral y la barra inferior. Una pantalla nueva se suma ahí.
- **El usuario y "Salir" van siempre al pie de la ventana**, aunque la página sea larga. El menú mide `h-dvh` y es `sticky`; si no entra, se desplaza solo la lista del medio.
- Abierto mide 248 px y achicado 72 px (solo íconos, con su nombre). Se recuerda en `localStorage` con try/catch, porque puede estar bloqueado.
- Por debajo de 768 px lo reemplaza la barra inferior, y "Más" abre el resto.
- Cada pantalla usa `PageHeader` (título `h1`, enlace para volver y acciones a la derecha). El contenido ocupa hasta 1440 px.

## Convenciones de código

- Identificadores en inglés. Textos visibles para el usuario en español. Comentarios en español, solo cuando explican el porqué.
- Módulos de NestJS por dominio: controller, service, DTOs (Zod), sin lógica de negocio en controllers.
- Nada de `any`. Errores con excepciones de NestJS y mensajes claros en español para el usuario.
- Migraciones de Prisma con nombre descriptivo. Nunca editar una migración ya aplicada.
- Commits chicos, en español, con prefijo: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.

## Forma de trabajo con Claude Code

1. Antes de un módulo nuevo: proponé el plan (modelos, endpoints, pantallas, tests) y esperá aprobación.
2. Implementá en pasos chicos que compilen y pasen los tests.
3. Todo endpoint nuevo lleva un test e2e, incluido uno que verifique que no se accede a datos de otro comercio.
4. Al terminar: corré typecheck, lint y tests, y marcá el módulo en la lista de arriba.
5. No instales dependencias nuevas sin explicar para qué y si hay una alternativa ya instalada.
6. Si una decisión de este archivo te parece mala, decilo y proponé alternativa, pero no la cambies sin confirmación.

## Comandos

Requisitos: Node 24+, pnpm (vía Corepack) y Docker Desktop.

```
pnpm install          # instala todo y genera el cliente de Prisma (postinstall)
pnpm db:up            # levanta PostgreSQL 17 en Docker (bases pos_dev y pos_test)
pnpm db:down          # baja el contenedor (los datos quedan en el volumen)
pnpm db:migrate       # prisma migrate dev (crear/aplicar migraciones en pos_dev)
pnpm db:seed          # dos comercios de prueba (dueno@kiosco.test y dueno@almacen.test, clave Demo1234)
pnpm db:studio        # Prisma Studio
pnpm comercio:crear --nombre "Kiosco" --dueno "Ana Pérez" --email ana@mail.com   # alta de un comercio
pnpm dueno:resetear --email ana@mail.com   # contraseña nueva para un dueño
pnpm mp:conectar-prueba --email dueno@kiosco.test   # conecta un comercio a Mercado Pago con MP_TEST_ACCESS_TOKEN (solo desarrollo)
pnpm dev              # compila shared y levanta api (:3000) + web (:5173) en paralelo
pnpm build            # build de producción de shared, api y web
pnpm test             # Vitest (shared, web) + Jest unit y e2e (api, contra pos_test; requiere db:up)
pnpm typecheck
pnpm lint             # ESLint (lint:fix para corregir)
pnpm format           # Prettier (format:check para verificar)
```

Por paquete: `pnpm --filter @codelabs-pos/api <script>` (también `test:unit`, `test:e2e`, `db:generate`, `db:deploy`).

### Aislamiento y acceso (cómo usarlos en cada módulo nuevo)

- Los módulos de negocio usan `TenantPrismaService.db`, que filtra por el comercio de la sesión. `PrismaService` no filtra: solo se usa en auth, health y comandos internos (lo controla ESLint).
- Ese cliente rechaza SQL directo y escrituras anidadas (`connect`, `create` dentro de otra entidad): cada escritura va por separado, dentro de `db.$transaction` si hace falta.
- Las tareas en segundo plano (sin sesión) usan `TenantJobsService` para saber qué comercios tienen trabajo y `TenantContext.run` para entrar en cada uno.
- Para escrituras masivas y reportes existe `TenantPrismaService.rawSql`, que no filtra solo: cada tabla de la consulta tiene que llevar el `comercioId` que recibe.
- Los productos se escriben siempre con `CatalogWriter.write` (bloquea el catálogo del comercio y sube `catalogVersion`, que invalida las vistas previas) y el stock con `StockService.change` (deja el movimiento). Las ventas también lo usan.
- Toda tabla de negocio lleva `comercioId`, `@@unique([comercioId, id])` y relaciones por `(comercioId, xId)`.
- Toda ruta declara su acceso con `@Roles(...)` (sesión con contraseña), `@AnySession()` (también con PIN) o `@Public()`. Sin decorador, se rechaza.
- En producción, web y api tienen que compartir dominio (por ejemplo `app.` y `api.` del mismo): la cookie de refresh es `SameSite=Lax` y no viaja entre dos subdominios de `up.railway.app`.
- Lo que toca un turno de caja (vender, anular, ingresos, retiros, arqueos y cierre) empieza su transacción con `TurnosService.lock`: así nada queda fuera del cierre.

### Notas técnicas del monorepo

- Versiones fijadas a propósito: **TypeScript 6.0** (typescript-eslint y ts-jest todavía no soportan TS 7), **NestJS 11** (la 12 es solo ESM y Jest con ESM es frágil), **Prisma 7.10** estable (no la 8 RC), **jsdom 29** (la 30+ pide Node 24.15).
- `packages/shared` es ESM y se compila a `dist/` con `tsc`. La api (CommonJS) lo carga en runtime con `require(esm)` de Node 24. La web, Vitest y Jest usan directamente `src/` (condición de export `source` o `moduleNameMapper`).
- Prisma 7: la URL de la base va en `apps/api/prisma.config.ts` (no en el schema). El cliente se genera en `apps/api/src/generated/prisma` (ignorado por git) y se conecta con `@prisma/adapter-pg`.
- ARCA en producción usa claves que OpenSSL rechaza por defecto: la conexión baja a `SECLEVEL=1` solo para esos servidores y sigue verificando el certificado.
- Los tests nunca llegan al ARCA ni al Mercado Pago reales: usan `apps/api/test/fake-arca.ts` y `fake-mp.ts`.
- Tests e2e: `apps/api/.env.test` tiene que apuntar a una base cuyo nombre contenga "test". Las migraciones se aplican solas antes de correrlos.
- pnpm 12 solo ejecuta scripts de instalación de los paquetes listados en `allowBuilds` (`pnpm-workspace.yaml`).
