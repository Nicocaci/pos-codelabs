import { Controller, Get, Query } from '@nestjs/common';
import {
  ReporteProductosQuerySchema,
  ReporteQuerySchema,
  StockNegativoQuerySchema,
  type ReporteProductos,
  type ReporteProductosQuery,
  type ReporteQuery,
  type ReporteVentas,
  type StockNegativo,
  type StockNegativoQuery,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { ZodPipe } from '../common/zod.pipe';
import { ReporteProductosService } from './reporte-productos.service';
import { ReporteVentasService } from './reporte-ventas.service';

/** El cajero no entra: lo vendido en efectivo le revelaría el arqueo. */
@Controller('reportes')
export class ReportesController {
  constructor(
    private readonly ventas: ReporteVentasService,
    private readonly productos: ReporteProductosService,
  ) {}

  @Roles('DUENO', 'ENCARGADO')
  @Get('ventas')
  getVentas(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(ReporteQuerySchema)) query: ReporteQuery,
  ): Promise<ReporteVentas> {
    return this.ventas.get(session, query);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('productos')
  getProductos(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(ReporteProductosQuerySchema)) query: ReporteProductosQuery,
  ): Promise<ReporteProductos> {
    return this.productos.get(session, query);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('stock-negativo')
  getStockNegativo(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(StockNegativoQuerySchema)) query: StockNegativoQuery,
  ): Promise<StockNegativo> {
    return this.productos.negativeStock(session, query);
  }
}
