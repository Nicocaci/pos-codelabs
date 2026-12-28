-- CreateEnum
CREATE TYPE "estado_cobro_qr" AS ENUM ('PENDIENTE', 'PAGADO', 'CANCELADO', 'VENCIDO', 'PARA_RESOLVER');

-- AlterTable
ALTER TABLE "cajas" ADD COLUMN     "mp_pos_id" TEXT;

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "mp_store_id" TEXT;

-- CreateTable
CREATE TABLE "cuentas_mercado_pago" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "mp_user_id" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "is_test" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cuentas_mercado_pago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cobros_qr" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "turno_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "status" "estado_cobro_qr" NOT NULL DEFAULT 'PENDIENTE',
    "amount_cents" INTEGER NOT NULL,
    "sale" JSONB NOT NULL,
    "order_id" TEXT,
    "qr_data" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "venta_id" UUID,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cobros_qr_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_mercado_pago_comercio_id_key" ON "cuentas_mercado_pago"("comercio_id");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_mercado_pago_comercio_id_id_key" ON "cuentas_mercado_pago"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cobros_qr_order_id_key" ON "cobros_qr"("order_id");

-- CreateIndex
CREATE INDEX "cobros_qr_comercio_id_status_checked_at_idx" ON "cobros_qr"("comercio_id", "status", "checked_at");

-- CreateIndex
CREATE INDEX "cobros_qr_comercio_id_turno_id_status_idx" ON "cobros_qr"("comercio_id", "turno_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cobros_qr_comercio_id_id_key" ON "cobros_qr"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cobros_qr_comercio_id_request_id_key" ON "cobros_qr"("comercio_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "cobros_qr_comercio_id_venta_id_key" ON "cobros_qr"("comercio_id", "venta_id");

-- AddForeignKey
ALTER TABLE "cuentas_mercado_pago" ADD CONSTRAINT "cuentas_mercado_pago_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_turno_id_fkey" FOREIGN KEY ("comercio_id", "turno_id") REFERENCES "turnos_caja"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_venta_id_fkey" FOREIGN KEY ("comercio_id", "venta_id") REFERENCES "ventas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
