-- Índices con todas las columnas que usan los reportes: un período de un año se resuelve sin
-- leer las tablas. El de ventas reemplaza al anterior, que tenía las mismas primeras columnas.

-- DropIndex
DROP INDEX "ventas_comercio_id_created_at_idx";

-- CreateIndex
CREATE INDEX "ventas_reporte_idx" ON "ventas"("comercio_id", "created_at", "sucursal_id", "status", "usuario_id", "id", "subtotal_cents", "discount_cents", "total_cents");

-- CreateIndex
CREATE INDEX "venta_items_reporte_idx" ON "venta_items"("comercio_id", "venta_id", "producto_id", "quantity", "total_cents");

-- CreateIndex
CREATE INDEX "venta_pagos_reporte_idx" ON "venta_pagos"("comercio_id", "venta_id", "method", "amount_cents");

-- CreateIndex
CREATE INDEX "comprobantes_reporte_idx" ON "comprobantes"("comercio_id", "venta_id", "kind", "status", "environment");

-- Pocos ítems tienen descuento propio.
CREATE INDEX "venta_items_descuento_idx" ON "venta_items"("comercio_id", "venta_id", "discount_cents") WHERE "discount_cents" > 0;

-- Pocos productos están en negativo.
CREATE INDEX "stocks_negativo_idx" ON "stocks"("comercio_id", "quantity", "id") WHERE "quantity" < 0;
