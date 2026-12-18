-- CreateEnum
CREATE TYPE "tipo_arqueo" AS ENUM ('PARCIAL', 'CIERRE');

-- AlterEnum


ALTER TYPE "tipo_movimiento_caja" ADD VALUE 'INGRESO';
ALTER TYPE "tipo_movimiento_caja" ADD VALUE 'RETIRO';

-- AlterTable
ALTER TABLE "movimientos_caja" ADD COLUMN     "reason" TEXT,
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "voids_id" UUID;

-- AlterTable
ALTER TABLE "turnos_caja" ADD COLUMN     "closing_note" TEXT;

-- CreateTable
CREATE TABLE "arqueos" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "turno_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "type" "tipo_arqueo" NOT NULL,
    "counted_cash_cents" BIGINT NOT NULL,
    "expected_cash_cents" BIGINT NOT NULL,
    "bills" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "arqueos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "arqueos_comercio_id_turno_id_idx" ON "arqueos"("comercio_id", "turno_id");

-- CreateIndex
CREATE UNIQUE INDEX "arqueos_comercio_id_id_key" ON "arqueos"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_caja_comercio_id_id_key" ON "movimientos_caja"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_caja_comercio_id_request_id_key" ON "movimientos_caja"("comercio_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_caja_comercio_id_voids_id_key" ON "movimientos_caja"("comercio_id", "voids_id");

-- CreateIndex
CREATE INDEX "turnos_caja_comercio_id_closed_at_idx" ON "turnos_caja"("comercio_id", "closed_at");

-- AddForeignKey
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_comercio_id_voids_id_fkey" FOREIGN KEY ("comercio_id", "voids_id") REFERENCES "movimientos_caja"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "arqueos" ADD CONSTRAINT "arqueos_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "arqueos" ADD CONSTRAINT "arqueos_comercio_id_turno_id_fkey" FOREIGN KEY ("comercio_id", "turno_id") REFERENCES "turnos_caja"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "arqueos" ADD CONSTRAINT "arqueos_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

