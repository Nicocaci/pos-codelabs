-- CreateEnum
CREATE TYPE "clase_comprobante" AS ENUM ('FACTURA', 'NOTA_CREDITO');

-- CreateEnum
CREATE TYPE "letra_comprobante" AS ENUM ('B', 'C');

-- CreateEnum
CREATE TYPE "estado_comprobante" AS ENUM ('PENDIENTE', 'AUTORIZADO', 'RECHAZADO', 'CANCELADO');

-- AlterTable
ALTER TABLE "datos_fiscales" ADD COLUMN     "failures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_blocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "locked_until" TIMESTAMPTZ(3),
ADD COLUMN     "problem" TEXT,
ADD COLUMN     "retry_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "comprobantes" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "venta_id" UUID NOT NULL,
    "kind" "clase_comprobante" NOT NULL,
    "status" "estado_comprobante" NOT NULL DEFAULT 'PENDIENTE',
    "environment" "ambiente_arca" NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "doc_type" INTEGER NOT NULL DEFAULT 99,
    "doc_number" TEXT NOT NULL DEFAULT '0',
    "letter" "letra_comprobante",
    "cuit" TEXT,
    "sales_point" INTEGER,
    "number" INTEGER,
    "issue_date" DATE,
    "net_cents" INTEGER,
    "iva_cents" INTEGER,
    "iva_lines" JSONB,
    "issuer" JSONB,
    "cae" TEXT,
    "cae_expires_at" DATE,
    "response" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorized_at" TIMESTAMPTZ(3),

    CONSTRAINT "comprobantes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comprobantes_comercio_id_status_created_at_idx" ON "comprobantes"("comercio_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "comprobantes_comercio_id_id_key" ON "comprobantes"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "comprobantes_comercio_id_venta_id_kind_key" ON "comprobantes"("comercio_id", "venta_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "comprobantes_comercio_id_environment_cuit_sales_point_kind__key" ON "comprobantes"("comercio_id", "environment", "cuit", "sales_point", "kind", "letter", "number");

-- AddForeignKey
ALTER TABLE "comprobantes" ADD CONSTRAINT "comprobantes_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes" ADD CONSTRAINT "comprobantes_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comprobantes" ADD CONSTRAINT "comprobantes_comercio_id_venta_id_fkey" FOREIGN KEY ("comercio_id", "venta_id") REFERENCES "ventas"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

