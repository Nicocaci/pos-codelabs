-- CreateEnum
CREATE TYPE "medio_pago" AS ENUM ('EFECTIVO', 'QR', 'DEBITO', 'CREDITO', 'TRANSFERENCIA');

-- CreateEnum
CREATE TYPE "estado_venta" AS ENUM ('CONFIRMADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "tipo_movimiento_caja" AS ENUM ('VENTA', 'ANULACION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "tipo_movimiento_stock" ADD VALUE 'VENTA';
ALTER TYPE "tipo_movimiento_stock" ADD VALUE 'ANULACION';

-- AlterTable
ALTER TABLE "comercios" ADD COLUMN     "cashier_discount_rate" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN     "ticket_width_mm" INTEGER NOT NULL DEFAULT 80;

-- AlterTable
ALTER TABLE "sesiones" ADD COLUMN     "caja_id" UUID;

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "last_sale_number" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "cajas" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "cajas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turnos_caja" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "caja_id" UUID NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "initial_cash_cents" BIGINT NOT NULL,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(3),
    "expected_cash_cents" BIGINT,
    "counted_cash_cents" BIGINT,

    CONSTRAINT "turnos_caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ventas" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "turno_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "estado_venta" NOT NULL DEFAULT 'CONFIRMADA',
    "subtotal_cents" INTEGER NOT NULL,
    "discount_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_id" UUID,
    "void_reason" TEXT,

    CONSTRAINT "ventas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venta_items" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "venta_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "cost_cents" INTEGER,
    "iva_rate" INTEGER NOT NULL,
    "discount_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,

    CONSTRAINT "venta_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venta_pagos" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "venta_id" UUID NOT NULL,
    "method" "medio_pago" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "received_cents" INTEGER NOT NULL,

    CONSTRAINT "venta_pagos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_caja" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "turno_id" UUID NOT NULL,
    "venta_id" UUID,
    "usuario_id" UUID NOT NULL,
    "type" "tipo_movimiento_caja" NOT NULL,
    "method" "medio_pago" NOT NULL,
    "amount_cents" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_caja_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cajas_comercio_id_id_key" ON "cajas"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cajas_comercio_id_sucursal_id_name_key" ON "cajas"("comercio_id", "sucursal_id", "name");

-- CreateIndex
CREATE INDEX "turnos_caja_comercio_id_caja_id_opened_at_idx" ON "turnos_caja"("comercio_id", "caja_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "turnos_caja_comercio_id_id_key" ON "turnos_caja"("comercio_id", "id");

-- CreateIndex
CREATE INDEX "ventas_comercio_id_turno_id_number_idx" ON "ventas"("comercio_id", "turno_id", "number");

-- CreateIndex
CREATE INDEX "ventas_comercio_id_created_at_idx" ON "ventas"("comercio_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ventas_comercio_id_id_key" ON "ventas"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ventas_comercio_id_request_id_key" ON "ventas"("comercio_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "ventas_comercio_id_sucursal_id_number_key" ON "ventas"("comercio_id", "sucursal_id", "number");

-- CreateIndex
CREATE INDEX "venta_items_comercio_id_producto_id_idx" ON "venta_items"("comercio_id", "producto_id");

-- CreateIndex
CREATE UNIQUE INDEX "venta_items_comercio_id_venta_id_position_key" ON "venta_items"("comercio_id", "venta_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "venta_pagos_comercio_id_venta_id_method_key" ON "venta_pagos"("comercio_id", "venta_id", "method");

-- CreateIndex
CREATE INDEX "movimientos_caja_comercio_id_turno_id_method_idx" ON "movimientos_caja"("comercio_id", "turno_id", "method");

-- AddForeignKey
ALTER TABLE "sesiones" ADD CONSTRAINT "sesiones_comercio_id_caja_id_fkey" FOREIGN KEY ("comercio_id", "caja_id") REFERENCES "cajas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cajas" ADD CONSTRAINT "cajas_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cajas" ADD CONSTRAINT "cajas_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_comercio_id_caja_id_fkey" FOREIGN KEY ("comercio_id", "caja_id") REFERENCES "cajas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_comercio_id_opened_by_id_fkey" FOREIGN KEY ("comercio_id", "opened_by_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turnos_caja" ADD CONSTRAINT "turnos_caja_comercio_id_closed_by_id_fkey" FOREIGN KEY ("comercio_id", "closed_by_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_comercio_id_turno_id_fkey" FOREIGN KEY ("comercio_id", "turno_id") REFERENCES "turnos_caja"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_comercio_id_voided_by_id_fkey" FOREIGN KEY ("comercio_id", "voided_by_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta_items" ADD CONSTRAINT "venta_items_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta_items" ADD CONSTRAINT "venta_items_comercio_id_venta_id_fkey" FOREIGN KEY ("comercio_id", "venta_id") REFERENCES "ventas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta_items" ADD CONSTRAINT "venta_items_comercio_id_producto_id_fkey" FOREIGN KEY ("comercio_id", "producto_id") REFERENCES "productos"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta_pagos" ADD CONSTRAINT "venta_pagos_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venta_pagos" ADD CONSTRAINT "venta_pagos_comercio_id_venta_id_fkey" FOREIGN KEY ("comercio_id", "venta_id") REFERENCES "ventas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_comercio_id_turno_id_fkey" FOREIGN KEY ("comercio_id", "turno_id") REFERENCES "turnos_caja"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_comercio_id_venta_id_fkey" FOREIGN KEY ("comercio_id", "venta_id") REFERENCES "ventas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un solo turno abierto por caja.
CREATE UNIQUE INDEX "turnos_caja_abierto_key" ON "turnos_caja"("caja_id") WHERE "closed_at" IS NULL;

-- Las sucursales que ya existían arrancan con una caja, igual que las nuevas.
INSERT INTO "cajas" ("id", "comercio_id", "sucursal_id", "name")
SELECT gen_random_uuid(), "comercio_id", "id", 'Caja 1' FROM "sucursales";
