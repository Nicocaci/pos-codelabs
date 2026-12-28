-- CreateEnum
CREATE TYPE "estado_devolucion" AS ENUM ('PENDIENTE', 'HECHA', 'FALLIDA');

-- AlterTable
ALTER TABLE "cobros_qr" ADD COLUMN     "refund_error" TEXT,
ADD COLUMN     "refund_status" "estado_devolucion",
ADD COLUMN     "refund_tried_at" TIMESTAMPTZ(3),
ADD COLUMN     "resolution" TEXT,
ADD COLUMN     "resolved_at" TIMESTAMPTZ(3),
ADD COLUMN     "resolved_by_id" UUID;

-- AlterTable
ALTER TABLE "cuentas_mercado_pago" ADD COLUMN     "expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "problem" TEXT,
ADD COLUMN     "refresh_token" TEXT,
ADD COLUMN     "renew_at" TIMESTAMPTZ(3),
ALTER COLUMN "access_token" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "mp_location" JSONB;

-- CreateTable
CREATE TABLE "pedidos_conexion_mp" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "state" TEXT NOT NULL,
    "code_verifier" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pedidos_conexion_mp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_conexion_mp_comercio_id_key" ON "pedidos_conexion_mp"("comercio_id");

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_conexion_mp_comercio_id_id_key" ON "pedidos_conexion_mp"("comercio_id", "id");

-- CreateIndex
CREATE INDEX "cobros_qr_comercio_id_refund_status_idx" ON "cobros_qr"("comercio_id", "refund_status");

-- AddForeignKey
ALTER TABLE "pedidos_conexion_mp" ADD CONSTRAINT "pedidos_conexion_mp_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobros_qr" ADD CONSTRAINT "cobros_qr_comercio_id_resolved_by_id_fkey" FOREIGN KEY ("comercio_id", "resolved_by_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
