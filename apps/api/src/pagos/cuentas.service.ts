import { Inject, Injectable, Logger } from '@nestjs/common';
import { MpLocationSchema } from '@codelabs-pos/shared';
import { SecretBox } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { MP_API_URL, MpApi, toExternalId } from './mercado-pago/mp-api';
import { describeMpError, MpError } from './mercado-pago/mp-error';
import { refreshToken, type MpApp, type MpToken } from './mercado-pago/mp-oauth';

const DAY_MS = 86_400_000;
/** El token dura 180 días. Se renueva con margen para reintentar o avisarle al dueño. */
const RENEW_BEFORE_MS = 30 * DAY_MS;
const RENEW_RETRY_MS = DAY_MS / 4;

/** Cuenta de Mercado Pago del comercio en curso: su token, sus sucursales y sus cajas. */
@Injectable()
export class CuentasService {
  private readonly logger = new Logger(CuentasService.name);

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
    @Inject(MP_API_URL) private readonly apiUrl: string,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Aplicación de Codelabs, o null si falta configurarla en este servidor. */
  get app(): MpApp | null {
    const { MP_CLIENT_ID, MP_CLIENT_SECRET, MP_REDIRECT_URI } = this.env;
    if (!MP_CLIENT_ID || !MP_CLIENT_SECRET || !MP_REDIRECT_URI) return null;
    return {
      clientId: MP_CLIENT_ID,
      clientSecret: MP_CLIENT_SECRET,
      redirectUri: MP_REDIRECT_URI,
    };
  }

  /** Cliente listo para operar en nombre del comercio, o null si no conectó su cuenta. */
  async getApi(): Promise<MpApi | null> {
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst();
    if (!cuenta?.accessToken) return null;
    return new MpApi(this.apiUrl, this.secrets.open(cuenta.accessToken, cuenta.comercioId));
  }

  async isTest(): Promise<boolean> {
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst({ select: { isTest: true } });
    return cuenta?.isTest ?? false;
  }

  /** Guarda la cuenta que autorizó el dueño. */
  async save(comercioId: string, token: MpToken): Promise<void> {
    const mpUserId = token.user_id;
    const data = { mpUserId, isTest: token.live_mode === false, ...this.seal(comercioId, token) };
    await this.tenant.db.$transaction(async (tx) => {
      const current = await tx.cuentaMercadoPago.findFirst();
      if (current && current.mpUserId !== mpUserId) {
        // Las sucursales y cajas creadas son de la cuenta anterior.
        await tx.caja.updateMany({ data: { mpPosId: null } });
        await tx.sucursal.updateMany({ data: { mpStoreId: null } });
      }
      await tx.cuentaMercadoPago.upsert({
        where: { comercioId },
        create: { ...data, comercioId },
        update: data,
      });
    });
  }

  private seal(comercioId: string, token: MpToken) {
    const expiresAt = new Date(Date.now() + token.expires_in * 1000);
    const { refresh_token: refresh } = token;
    return {
      accessToken: this.secrets.seal(token.access_token, comercioId),
      refreshToken: refresh ? this.secrets.seal(refresh, comercioId) : null,
      expiresAt,
      renewAt: refresh ? new Date(expiresAt.getTime() - RENEW_BEFORE_MS) : null,
      problem: null,
    };
  }

  /** Renueva el token si le queda poco. Cada renovación reemplaza también el de renovar. */
  async renew(comercioId: string): Promise<void> {
    const { app } = this;
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst({
      where: { renewAt: { lte: new Date() }, refreshToken: { not: null } },
    });
    if (!app || !cuenta?.refreshToken) return;
    // Reserva el intento: el token de renovar sirve una sola vez.
    const { count } = await this.tenant.db.cuentaMercadoPago.updateMany({
      where: { refreshToken: cuenta.refreshToken, renewAt: cuenta.renewAt },
      data: { renewAt: new Date(Date.now() + RENEW_RETRY_MS) },
    });
    if (count === 0) return;
    try {
      const old = this.secrets.open(cuenta.refreshToken, comercioId);
      const token = await refreshToken(this.apiUrl, app, old);
      await this.tenant.db.cuentaMercadoPago.updateMany({
        // Si mientras tanto el dueño conectó de nuevo, vale lo que hizo.
        where: { refreshToken: cuenta.refreshToken },
        data: this.seal(comercioId, { ...token, refresh_token: token.refresh_token ?? old }),
      });
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Renovar la cuenta de ${comercioId}: ${describeMpError(error)}`);
      if (error.kind === 'UNAVAILABLE') return;
      await this.tenant.db.cuentaMercadoPago.updateMany({
        where: { refreshToken: cuenta.refreshToken },
        data: { problem: 'Mercado Pago no renovó la conexión. Volvé a conectar la cuenta.' },
      });
    }
  }

  /** Crea en Mercado Pago las sucursales con dirección y las cajas que falten. */
  async createMissing(): Promise<void> {
    const api = await this.getApi();
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst();
    if (!api || !cuenta) return;
    const sucursales = await this.tenant.db.sucursal.findMany({
      where: { isActive: true },
      include: { cajas: { where: { isActive: true, mpPosId: null } } },
      orderBy: { name: 'asc' },
    });
    for (const { id, name, mpStoreId, mpLocation, cajas } of sucursales) {
      let storeId = mpStoreId;
      const location = MpLocationSchema.safeParse(mpLocation).data;
      if (!storeId && location) {
        storeId = await api.createStore(cuenta.mpUserId, {
          externalId: toExternalId(id),
          name,
          location: {
            street_name: location.street,
            street_number: location.number,
            city_name: location.city,
            state_name: location.state,
            latitude: location.latitude,
            longitude: location.longitude,
          },
        });
        await this.tenant.db.sucursal.update({ where: { id }, data: { mpStoreId: storeId } });
      }
      if (!storeId) continue;
      for (const caja of cajas) {
        const mpPosId = toExternalId(caja.id);
        await api.createPos({ externalId: mpPosId, storeId, name: caja.name });
        await this.tenant.db.caja.update({ where: { id: caja.id }, data: { mpPosId } });
      }
    }
  }
}
