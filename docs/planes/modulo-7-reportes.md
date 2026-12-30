# Plan del módulo 7: Reportes básicos

## Qué se va a ver

Una pestaña nueva, **Reportes**, con filtros por período (hoy, ayer, últimos 7 días, este mes o fechas a elección, hasta un año) y por sucursal.

| Sección               | Contenido                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Resumen**           | Total vendido, cantidad de ventas, ticket promedio, descuentos y ventas anuladas                             |
| **Por día**           | Total y cantidad de ventas de cada día, con barras simples; los días sin ventas figuran en cero              |
| **Por producto**      | Unidades e importe, de mayor a menor, con buscador                                                           |
| **Por medio de pago** | Total de cada uno, con el QR separado en confirmado y manual                                                 |
| **Por cajero**        | Total, cantidad de ventas, ticket promedio y anulaciones                                                     |
| **Stock negativo**    | Productos en negativo por sucursal (regla 9 del `CLAUDE.md`), con el stock de ahora, sin importar el período |

## Cómo se construye

- **Modelos:** no hace falta ninguna tabla ni migración. Todo sale de las ventas ya guardadas, que conservan precio y nombre históricos.
- **Endpoints** (módulo `reportes`, solo lectura):
  - `GET /reportes/ventas`: resumen, días, medios de pago y cajeros
  - `GET /reportes/productos`: paginado y con búsqueda
  - `GET /reportes/stock-negativo`: paginado
- **Permisos:** dueño y encargado. El encargado con sucursal asignada ve solo la suya. El cajero no entra, porque el vendido en efectivo le revelaría el arqueo.
- **Dependencias:** ninguna nueva. Las barras se hacen con CSS.

## Tests

- **Cálculos:** los totales por día, medio de pago y cajero coinciden con el resumen, y las anuladas no suman.
- **Horario:** una venta a las 23:59 y otra a las 00:01 de Argentina caen en días distintos.
- **Seguridad:** aislamiento entre comercios, límite por sucursal del encargado y rechazo al cajero.
- **Pantalla:** filtros, períodos sin ventas y errores.

## Pasos, un commit cada uno

1. Reporte de ventas en la api
2. Productos y stock negativo en la api
3. Pantalla de Reportes
4. Chequeos completos, `CLAUDE.md` y prueba tuya

## Decisiones para confirmar

1. **¿Qué día cuenta una venta?** Propongo el día en que se cobró. Los cierres cuentan por el día en que cerró la caja, así que un turno que pasa la medianoche no va a coincidir con el reporte de ese día. La pantalla lo aclara.
2. **¿Cómo se muestran los descuentos sobre el total?** Propongo que cada producto muestre su importe con sus propios descuentos, y que los hechos sobre toda la venta vayan en una línea aparte. Así la suma coincide con el total.
3. **¿Se muestra la ganancia?** Propongo dejarla afuera: el costo es opcional, y con productos sin costo el número engañaría. Cada venta ya guarda el costo cargado en ese momento, así que se puede sumar después.
4. **¿Exportar a Excel?** Propongo dejarlo afuera, porque no está en el MVP.
