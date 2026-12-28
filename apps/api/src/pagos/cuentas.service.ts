import { Inject, Injectable } from '@nestjs/common';
import { SecretBox } from '../common/secret-box';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { MP_API_URL, MpApi } from './mercado-pago/mp-api';

/** Cuenta de Mercado Pago del comercio en curso. */
@Injectable()
export class CuentasService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
    @Inject(MP_API_URL) private readonly apiUrl: string,
  ) {}

  /** Cliente listo para operar en nombre del comercio, o null si no conectó su cuenta. */
  async getApi(): Promise<MpApi | null> {
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst();
    if (!cuenta) return null;
    return new MpApi(this.apiUrl, this.secrets.open(cuenta.accessToken, cuenta.comercioId));
  }

  async isTest(): Promise<boolean> {
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst({ select: { isTest: true } });
    return cuenta?.isTest ?? false;
  }
}
