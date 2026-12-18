-- CreateEnum
CREATE TYPE "origen_precio" AS ENUM ('MANUAL', 'IMPORTACION', 'AUMENTO');

-- CreateEnum
CREATE TYPE "tipo_movimiento_stock" AS ENUM ('AJUSTE', 'IMPORTACION');

-- AlterTable
ALTER TABLE "comercios" ADD COLUMN     "catalog_version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "rubros" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "search_name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "rubros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proveedores" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "search_name" TEXT NOT NULL,
    "phone" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "proveedores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productos" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "rubro_id" UUID,
    "proveedor_id" UUID,
    "name" TEXT NOT NULL,
    "search_name" TEXT NOT NULL,
    "cost_cents" INTEGER,
    "price_cents" INTEGER NOT NULL,
    "iva_rate" INTEGER NOT NULL DEFAULT 2100,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "productos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "codigos_barra" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "code" TEXT NOT NULL,

    CONSTRAINT "codigos_barra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cambios_precio" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "origin" "origen_precio" NOT NULL,
    "old_price_cents" INTEGER NOT NULL,
    "new_price_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cambios_precio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stocks" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,

    CONSTRAINT "stocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_stock" (
    "id" UUID NOT NULL,
    "comercio_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "type" "tipo_movimiento_stock" NOT NULL,
    "reason" TEXT NOT NULL,
    "delta" DECIMAL(12,3) NOT NULL,
    "balance" DECIMAL(12,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_stock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rubros_comercio_id_id_key" ON "rubros"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rubros_comercio_id_search_name_key" ON "rubros"("comercio_id", "search_name");

-- CreateIndex
CREATE UNIQUE INDEX "proveedores_comercio_id_id_key" ON "proveedores"("comercio_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "proveedores_comercio_id_search_name_key" ON "proveedores"("comercio_id", "search_name");

-- CreateIndex
CREATE INDEX "productos_comercio_id_is_active_search_name_idx" ON "productos"("comercio_id", "is_active", "search_name");

-- CreateIndex
CREATE INDEX "productos_comercio_id_rubro_id_idx" ON "productos"("comercio_id", "rubro_id");

-- CreateIndex
CREATE INDEX "productos_comercio_id_proveedor_id_idx" ON "productos"("comercio_id", "proveedor_id");

-- CreateIndex
CREATE UNIQUE INDEX "productos_comercio_id_id_key" ON "productos"("comercio_id", "id");

-- CreateIndex
CREATE INDEX "codigos_barra_comercio_id_producto_id_idx" ON "codigos_barra"("comercio_id", "producto_id");

-- CreateIndex
CREATE UNIQUE INDEX "codigos_barra_comercio_id_code_key" ON "codigos_barra"("comercio_id", "code");

-- CreateIndex
CREATE INDEX "cambios_precio_comercio_id_producto_id_created_at_idx" ON "cambios_precio"("comercio_id", "producto_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stocks_comercio_id_producto_id_sucursal_id_key" ON "stocks"("comercio_id", "producto_id", "sucursal_id");

-- CreateIndex
CREATE INDEX "movimientos_stock_comercio_id_producto_id_created_at_idx" ON "movimientos_stock"("comercio_id", "producto_id", "created_at");

-- AddForeignKey
ALTER TABLE "rubros" ADD CONSTRAINT "rubros_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proveedores" ADD CONSTRAINT "proveedores_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_comercio_id_rubro_id_fkey" FOREIGN KEY ("comercio_id", "rubro_id") REFERENCES "rubros"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productos" ADD CONSTRAINT "productos_comercio_id_proveedor_id_fkey" FOREIGN KEY ("comercio_id", "proveedor_id") REFERENCES "proveedores"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "codigos_barra" ADD CONSTRAINT "codigos_barra_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "codigos_barra" ADD CONSTRAINT "codigos_barra_comercio_id_producto_id_fkey" FOREIGN KEY ("comercio_id", "producto_id") REFERENCES "productos"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_precio" ADD CONSTRAINT "cambios_precio_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_precio" ADD CONSTRAINT "cambios_precio_comercio_id_producto_id_fkey" FOREIGN KEY ("comercio_id", "producto_id") REFERENCES "productos"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_precio" ADD CONSTRAINT "cambios_precio_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_comercio_id_producto_id_fkey" FOREIGN KEY ("comercio_id", "producto_id") REFERENCES "productos"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_comercio_id_fkey" FOREIGN KEY ("comercio_id") REFERENCES "comercios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_comercio_id_sucursal_id_fkey" FOREIGN KEY ("comercio_id", "sucursal_id") REFERENCES "sucursales"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_comercio_id_producto_id_fkey" FOREIGN KEY ("comercio_id", "producto_id") REFERENCES "productos"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_comercio_id_usuario_id_fkey" FOREIGN KEY ("comercio_id", "usuario_id") REFERENCES "usuarios"("comercio_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
