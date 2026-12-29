import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ReporteProductosService } from './reporte-productos.service';
import { ReporteVentasService } from './reporte-ventas.service';
import { ReportesController } from './reportes.controller';

@Module({
  imports: [AuthModule],
  controllers: [ReportesController],
  providers: [ReporteProductosService, ReporteVentasService],
})
export class ReportesModule {}
