import { Inject, Injectable } from '@nestjs/common';
import type { AmbienteArca } from '@codelabs-pos/shared';
import { z } from 'zod';
import { SecretBox } from '../common/secret-box';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { ArcaError } from './arca/arca-error';
import { ARCA_ENDPOINTS, type ArcaEndpoints } from './arca/endpoints';
import { requestTicket } from './arca/wsaa';
import type { WsfeAuth } from './arca/wsfe';

const TicketSchema = z.object({ token: z.string(), sign: z.string() });
/** Para no usar un ticket que vence a mitad del pedido. */
const EXPIRY_MARGIN_MS = 30_000;

/** Permisos de acceso a ARCA: cada ticket se guarda cifrado y se usa hasta que vence. */
@Injectable()
export class AccesosService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
    @Inject(ARCA_ENDPOINTS) private readonly endpoints: ArcaEndpoints,
  ) {}

  async getAuth(comercioId: string, environment: AmbienteArca, cuit: string): Promise<WsfeAuth> {
    const saved = await this.findTicket(comercioId, environment);
    const ticket = saved ?? (await this.renewTicket(comercioId, environment));
    return { url: this.endpoints[environment].wsfe, cuit, ...ticket };
  }

  /** ARCA rechazó el ticket: los permisos que lleva adentro ya no sirven. */
  async discardTicket(environment: AmbienteArca): Promise<void> {
    await this.tenant.db.credencialArca.updateMany({
      where: { environment },
      data: { accessTicket: null, ticketExpiresAt: null },
    });
  }

  private async findTicket(comercioId: string, environment: AmbienteArca) {
    const row = await this.tenant.db.credencialArca.findFirst({
      where: { environment, ticketExpiresAt: { gt: new Date(Date.now() + EXPIRY_MARGIN_MS) } },
    });
    if (!row?.accessTicket) return null;
    return TicketSchema.parse(JSON.parse(this.secrets.open(row.accessTicket, comercioId)));
  }

  private async renewTicket(comercioId: string, environment: AmbienteArca) {
    const row = await this.tenant.db.credencialArca.findFirst({ where: { environment } });
    if (!row?.certificate || !row.privateKey) {
      throw new ArcaError('CONFIG', 'Falta cargar el certificado de ARCA.');
    }
    if (row.certificateExpiresAt && row.certificateExpiresAt <= new Date()) {
      throw new ArcaError('CONFIG', 'El certificado está vencido. Generá un pedido nuevo.');
    }
    try {
      const { token, sign, expiresAt } = await requestTicket(
        this.endpoints[environment].wsaa,
        this.secrets.open(row.certificate, comercioId),
        this.secrets.open(row.privateKey, comercioId),
      );
      await this.tenant.db.credencialArca.update({
        where: { id: row.id },
        data: {
          accessTicket: this.secrets.seal(JSON.stringify({ token, sign }), comercioId),
          ticketExpiresAt: expiresAt,
        },
      });
      return { token, sign };
    } catch (error) {
      // Otro pedido pudo haberlo renovado al mismo tiempo.
      const renewed =
        error instanceof ArcaError && error.detail.code === 'coe.alreadyAuthenticated'
          ? await this.findTicket(comercioId, environment)
          : null;
      if (renewed) return renewed;
      throw error;
    }
  }
}
