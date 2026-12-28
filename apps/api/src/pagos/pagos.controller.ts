import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CreateVentaSchema,
  type CobroEnCurso,
  type CobroQr,
  type CreateVenta,
} from '@codelabs-pos/shared';
import { AnySession, CurrentSession, Public } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { ENV, type Env } from '../config/env';
import { CobrosQrService } from './cobros-qr.service';
import { isValidSignature } from './mercado-pago/webhook-signature';

@Controller('pagos')
export class PagosController {
  private readonly logger = new Logger(PagosController.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly cobros: CobrosQrService,
  ) {}

  @AnySession()
  @Post('qr')
  start(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateVentaSchema)) body: CreateVenta,
  ): Promise<CobroQr> {
    return this.cobros.start(session, body);
  }

  @AnySession()
  @Get('qr')
  async inProgress(@CurrentSession() session: ActiveSession): Promise<CobroEnCurso> {
    return { cobro: await this.cobros.findInProgress(session) };
  }

  @AnySession()
  @Get('qr/:id')
  get(@CurrentSession() session: ActiveSession, @Param('id', IdPipe) id: string): Promise<CobroQr> {
    return this.cobros.get(session, id);
  }

  @AnySession()
  @Post('qr/:id/cancelar')
  @HttpCode(200)
  cancel(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<CobroQr> {
    return this.cobros.cancel(session, id);
  }

  /** Mercado Pago avisa que cambió una order. Con otra respuesta que no sea 200, insiste. */
  @Public()
  @Post('mercado-pago/webhook')
  @HttpCode(200)
  async webhook(
    @Query() query: Record<string, unknown>,
    @Headers('x-signature') signature?: string,
    @Headers('x-request-id') requestId?: string,
  ): Promise<void> {
    const dataId = typeof query['data.id'] === 'string' ? query['data.id'] : '';
    const secret = this.env.MP_WEBHOOK_SECRET;
    if (!secret || !isValidSignature({ signature, requestId, dataId }, secret)) {
      this.logger.warn(
        secret
          ? 'Llegó un aviso de Mercado Pago con firma inválida'
          : 'Llegó un aviso de Mercado Pago y falta MP_WEBHOOK_SECRET',
      );
      throw new UnauthorizedException('Firma inválida.');
    }
    if (query['type'] !== 'order' || !dataId) return;
    this.logger.log(`Aviso de Mercado Pago por la order ${dataId}`);
    try {
      await this.cobros.syncOrder(dataId.toUpperCase());
    } catch (error) {
      // El cobro sigue pendiente y lo retoma la tarea en segundo plano.
      this.logger.error('Falló un aviso de Mercado Pago', error);
    }
  }
}
