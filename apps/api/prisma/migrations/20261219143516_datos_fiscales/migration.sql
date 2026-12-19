-- CreateEnum
CREATE TYPE "condicion_iva" AS ENUM ('RESPONSABLE_INSCRIPTO', 'MONOTRIBUTO', 'EXENTO');

-- CreateEnum
CREATE TYPE "ambiente_arca" AS ENUM ('HOMOLOGACION', 'PRODUCCION');

-- AlterTable
ALTER TABLE "sucursales" ADD COLUMN     "sales_point" INTEGER;

-- CreateTable
CREATE TABLE "datos_fiscales" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "cuit" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "iva_condition" "condicion_iva" NOT NULL,
    "gross_income" TEXT NOT NULL,
    "activity_start" DATE NOT NULL,
    "environment" "ambiente_arca" NOT NULL DEFAULT 'HOMOLOGACION',

    CONSTRAINT "datos_fiscales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credenciales_arca" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "environment" "ambiente_arca" NOT NULL,
    "pending_private_key" TEXT,
    "private_key" TEXT,
    "certificate" TEXT,
    "certificate_expires_at" TIMESTAMPTZ(3),
    "access_ticket" TEXT,
    "ticket_expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "credenciales_arca_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "datos_fiscales_comercio_id_key" ON "datos_fiscales"("comercio_id");

-- CreateIndex
CREATE UNIQUE INDEX "datos_fiscales_comercio_id_id_key" ON "datos_fiscales"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credenciales_arca_comercio_id_id_key" ON "credenciales_arca"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credenciales_arca_comercio_id_environment_key" ON "credenciales_arca"("comercio_id", "environment");

-- CreateIndex
CREATE UNIQUE INDEX "sucursales_comercio_id_sales_point_key" ON "sucursales"("comercio_id", "sales_point");

-- AddForeignKey
ALTER TABLE "datos_fiscales" ADD CONSTRAINT "datos_fiscales_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credenciales_arca" ADD CONSTRAINT "credenciales_arca_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

