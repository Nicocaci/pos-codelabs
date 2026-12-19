import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { DatosFiscales, Facturacion, PedidoCertificado } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { SecretBox } from '../common/secret-box';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { createCsr, createPrivateKey, parseCertificate } from './certificates';

const NO_DATA = 'Primero cargá los datos fiscales.';

@Injectable()
export class ConfiguracionService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
  ) {}

  async get(): Promise<Facturacion> {
    const datos = await this.tenant.db.datosFiscales.findFirst();
    const credential =
      datos &&
      (await this.tenant.db.credencialArca.findFirst({
        where: { environment: datos.environment },
        select: { pendingPrivateKey: true, certificateExpiresAt: true },
      }));
    return {
      datos: datos && {
        cuit: datos.cuit,
        legalName: datos.legalName,
        ivaCondition: datos.ivaCondition,
        grossIncome: datos.grossIncome,
        activityStart: datos.activityStart.toISOString().slice(0, 10),
        environment: datos.environment,
      },
      certificate: credential?.certificateExpiresAt
        ? { expiresAt: credential.certificateExpiresAt.toISOString() }
        : null,
      hasPendingRequest: Boolean(credential?.pendingPrivateKey),
    };
  }

  async saveDatos({ comercioId }: ActiveSession, input: DatosFiscales): Promise<Facturacion> {
    const data = { ...input, activityStart: new Date(`${input.activityStart}T00:00:00Z`) };
    await this.tenant.db.datosFiscales.upsert({
      where: { comercioId },
      create: { ...data, comercioId },
      update: data,
    });
    return this.get();
  }

  /**
   * Pedido de certificado para subir a ARCA. Mientras haya uno en curso se reutiliza su clave:
   * descargarlo de nuevo no invalida el que ya se subió.
   */
  async requestCertificate({ comercioId }: ActiveSession): Promise<PedidoCertificado> {
    const { cuit, legalName, environment } = await this.findDatos();
    const where = { comercioId_environment: { comercioId, environment } };
    await this.tenant.db.credencialArca.upsert({
      where,
      create: { comercioId, environment },
      update: {},
    });
    const current = await this.tenant.db.credencialArca.findUniqueOrThrow({ where });
    if (!current.pendingPrivateKey) {
      const pendingPrivateKey = this.secrets.seal(await createPrivateKey(), comercioId);
      // Si dos pedidos llegan juntos, vale la primera clave.
      await this.tenant.db.credencialArca.updateMany({
        where: { environment, pendingPrivateKey: null },
        data: { pendingPrivateKey },
      });
    }
    const { pendingPrivateKey } = await this.tenant.db.credencialArca.findUniqueOrThrow({ where });
    if (!pendingPrivateKey) throw new ConflictException('Volvé a generar el pedido.');
    return {
      fileName: `pedido-${cuit}-${environment.toLowerCase()}.csr`,
      csr: createCsr(this.secrets.open(pendingPrivateKey, comercioId), cuit, legalName),
    };
  }

  async uploadCertificate({ comercioId }: ActiveSession, text: string): Promise<Facturacion> {
    const { environment } = await this.findDatos();
    const credential = await this.tenant.db.credencialArca.findFirst({ where: { environment } });
    const certificate = parseCertificate(text);
    if (certificate.expiresAt <= new Date()) {
      throw new BadRequestException('Ese certificado está vencido.');
    }
    const privateKey = [credential?.pendingPrivateKey, credential?.privateKey].find(
      (sealed) => sealed && certificate.matches(this.secrets.open(sealed, comercioId)),
    );
    if (!privateKey) {
      throw new BadRequestException(
        'Ese certificado no corresponde al pedido que generaste acá. Subí a ARCA el último pedido descargado.',
      );
    }
    await this.tenant.db.credencialArca.update({
      where: { comercioId_environment: { comercioId, environment } },
      data: {
        privateKey,
        pendingPrivateKey: null,
        certificate: this.secrets.seal(certificate.pem, comercioId),
        certificateExpiresAt: certificate.expiresAt,
        accessTicket: null,
        ticketExpiresAt: null,
      },
    });
    return this.get();
  }

  private async findDatos() {
    const datos = await this.tenant.db.datosFiscales.findFirst();
    if (!datos) throw new ConflictException(NO_DATA);
    return datos;
  }
}
