import { Module } from '@nestjs/common';
import { AumentosService } from './aumentos.service';
import { CatalogWriter } from './catalog-writer';
import { ClasificacionController } from './clasificacion.controller';
import { ClasificacionService } from './clasificacion.service';
import { ImportacionService } from './importacion.service';
import { ProductosController } from './productos.controller';
import { ProductosService } from './productos.service';
import { StockService } from './stock.service';

@Module({
  controllers: [ClasificacionController, ProductosController],
  providers: [
    AumentosService,
    CatalogWriter,
    ClasificacionService,
    ImportacionService,
    ProductosService,
    StockService,
  ],
  exports: [ProductosService, StockService],
})
export class CatalogoModule {}
