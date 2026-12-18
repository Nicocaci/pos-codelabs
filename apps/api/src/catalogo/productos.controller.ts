import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  AdjustStockSchema,
  CodeSchema,
  CreateProductoSchema,
  ImportApplySchema,
  ImportPreviewSchema,
  PosSearchSchema,
  PriceChangeApplySchema,
  PriceChangePreviewSchema,
  ProductoIdsSchema,
  ProductoQuerySchema,
  UpdateProductoSchema,
  type AdjustStock,
  type CambioPrecio,
  type CreateProducto,
  type ImportApplyRequest,
  type ImportPreviewRequest,
  type ImportResult,
  type PosProducto,
  type PriceChangeApplyRequest,
  type PriceChangePreviewRequest,
  type PriceChangeResult,
  type Producto,
  type ProductoPage,
  type ProductoQuery,
  type StockDetail,
  type UpdateProducto,
} from '@codelabs-pos/shared';
import { AnySession, CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { AumentosService } from './aumentos.service';
import { ImportacionService } from './importacion.service';
import { ProductosService } from './productos.service';
import { StockService } from './stock.service';

@Controller('productos')
@Roles('DUENO', 'ENCARGADO')
export class ProductosController {
  constructor(
    private readonly productos: ProductosService,
    private readonly stock: StockService,
    private readonly aumentos: AumentosService,
    private readonly importacion: ImportacionService,
  ) {}

  @Get()
  list(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(ProductoQuerySchema)) query: ProductoQuery,
  ): Promise<ProductoPage> {
    return this.productos.list(session, query);
  }

  // Las búsquedas del POS no devuelven el costo: las usa el cajero.
  @AnySession()
  @Get('buscar')
  search(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(PosSearchSchema)) { q }: { q: string },
  ): Promise<PosProducto[]> {
    return this.productos.searchForPos(session, q);
  }

  @AnySession()
  @Get('codigo/:code')
  findByCode(
    @CurrentSession() session: ActiveSession,
    @Param('code', new ZodPipe(CodeSchema)) code: string,
  ): Promise<PosProducto> {
    return this.productos.findByCode(session, code);
  }

  @AnySession()
  @Get('carrito')
  findByIds(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(ProductoIdsSchema)) { ids }: { ids: string[] },
  ): Promise<PosProducto[]> {
    return this.productos.findByIds(session, ids);
  }

  @Get(':id')
  get(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<Producto> {
    return this.productos.get(session, id);
  }

  @Post()
  create(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateProductoSchema)) body: CreateProducto,
  ): Promise<Producto> {
    return this.productos.create(session, body);
  }

  @Patch(':id')
  update(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateProductoSchema)) body: UpdateProducto,
  ): Promise<Producto> {
    return this.productos.update(session, id, body);
  }

  @Get(':id/precios')
  priceHistory(@Param('id', IdPipe) id: string): Promise<CambioPrecio[]> {
    return this.productos.priceHistory(id);
  }

  @Get(':id/stock')
  stockDetail(@Param('id', IdPipe) id: string): Promise<StockDetail> {
    return this.stock.detail(id);
  }

  @Post(':id/stock')
  @HttpCode(204)
  adjustStock(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(AdjustStockSchema)) body: AdjustStock,
  ): Promise<void> {
    return this.stock.adjust(session, id, body);
  }

  @Post('aumentos/vista-previa')
  @HttpCode(200)
  previewPrices(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(PriceChangePreviewSchema)) body: PriceChangePreviewRequest,
  ): Promise<PriceChangeResult> {
    return this.aumentos.preview(session, body);
  }

  @Post('aumentos')
  @HttpCode(200)
  applyPrices(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(PriceChangeApplySchema)) body: PriceChangeApplyRequest,
  ): Promise<PriceChangeResult> {
    return this.aumentos.apply(session, body);
  }

  @Post('importar/vista-previa')
  @HttpCode(200)
  previewImport(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(ImportPreviewSchema)) body: ImportPreviewRequest,
  ): Promise<ImportResult> {
    return this.importacion.preview(session, body);
  }

  @Post('importar')
  @HttpCode(200)
  applyImport(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(ImportApplySchema)) body: ImportApplyRequest,
  ): Promise<ImportResult> {
    return this.importacion.apply(session, body);
  }
}
