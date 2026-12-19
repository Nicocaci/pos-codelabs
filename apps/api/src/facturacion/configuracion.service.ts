import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  VOUCHER_TYPES,
  type DatosFiscales,
  type Facturacion,
  type PedidoCertificado,
  type PruebaArca,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { SecretBox } from '../common/secret-box';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { AccesosService } from './accesos.service';
import { ArcaError } from './arca/arca-error';
import { getLastNumber, isTicketError } from './arca/wsfe';
import { createCsr, createPrivateKey, parseCertificate } from './certificates';

const NO_DATA = 'Primero cargá los datos fiscales.';
/** Al corregir la configuración se vuelve a intentar enseguida. */
const UNBLOCK = { isBlocked: false, problem: null, failures: 0, retryAt: null };

@Injectable()
export class ConfiguracionService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
    private readonly accesos: AccesosService,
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
      isEnabled: datos?.isEnabled ?? false,
    };
  }

  async saveDatos({ comercioId }: ActiveSession, input: DatosFiscales): Promise<Facturacion> {
    const data = { ...input, activityStart: new Date(`${input.activityStart}T00:00:00Z`) };
    await this.tenant.db.$transaction(async (tx) => {
      const current = await tx.datosFiscales.findFirst();
      if (!current) {
        await tx.datosFiscales.create({ data: { ...data, comercioId } });
        return;
      }
      const changesEnvironment = current.environment !== input.environment;
      if (changesEnvironment && input.environment === 'HOMOLOGACION') {
        const pending = await tx.comprobante.findFirst({
          where: { environment: 'PRODUCCION', status: { in: ['PENDIENTE', 'RECHAZADO'] } },
        });
        if (pending) {
          throw new ConflictException(
            'Hay facturas reales sin emitir. Resolvelas antes de cambiar.',
          );
        }
      }
      if (current.cuit !== input.cuit) {
        const unconfirmed = await tx.comprobante.findFirst({
          where: { status: 'PENDIENTE', number: { not: null } },
        });
        if (unconfirmed) {
          throw new ConflictException(
            'Hay una factura sin confirmar. Esperá para cambiar el CUIT.',
          );
        }
        // El permiso guardado es del CUIT anterior.
        await tx.credencialArca.updateMany({ data: { accessTicket: null, ticketExpiresAt: null } });
      }
      if (changesEnvironment) {
        // Las facturas de prueba no pasan a ser reales.
        await tx.comprobante.updateMany({
          where: { environment: 'HOMOLOGACION', status: { in: ['PENDIENTE', 'RECHAZADO'] } },
          data: { status: 'CANCELADO' },
        });
      }
      await tx.datosFiscales.update({
        where: { comercioId },
        // Cambiar de ambiente apaga la facturación: hay que activarla a propósito.
        data: { ...data, ...UNBLOCK, ...(changesEnvironment ? { isEnabled: false } : {}) },
      });
    });
    return this.get();
  }

  async setEnabled({ comercioId }: ActiveSession, isEnabled: boolean): Promise<Facturacion> {
    const { certificate } = await this.get();
    await this.findDatos();
    if (isEnabled) {
      if (!certificate) throw new ConflictException('Falta cargar el certificado de ARCA.');
      const sucursales = await this.findInvoicingSucursales();
      const incomplete = sucursales.find(({ address }) => !address);
      if (incomplete) {
        throw new ConflictException(
          `Cargá la dirección de la sucursal "${incomplete.name}": va impresa en la factura.`,
        );
      }
    }
    await this.tenant.db.datosFiscales.update({ where: { comercioId }, data: { isEnabled } });
    return this.get();
  }

  /** Pide acceso a ARCA y la numeración de cada punto de venta, sin emitir nada. */
  async test({ comercioId }: ActiveSession): Promise<PruebaArca> {
    const { environment, cuit, ivaCondition } = await this.findDatos();
    const sucursales = await this.findInvoicingSucursales();
    const letter = ivaCondition === 'RESPONSABLE_INSCRIPTO' ? 'B' : 'C';
    const result: PruebaArca = [];
    try {
      const auth = await this.accesos.getAuth(comercioId, environment, cuit);
      for (const { name, salesPoint } of sucursales) {
        const voucherType = VOUCHER_TYPES.FACTURA[letter];
        const lastNumber = await getLastNumber(auth, { salesPoint, voucherType });
        result.push({ sucursalName: name, salesPoint, lastNumber });
      }
    } catch (error) {
      if (!(error instanceof ArcaError)) throw error;
      if (isTicketError(error)) await this.accesos.discardTicket(environment);
      throw error.kind === 'CONFIG'
        ? new ConflictException(error.message)
        : new ServiceUnavailableException(`${error.message} Probá de nuevo en unos minutos.`);
    }
    await this.unblock();
    return result;
  }

  async unblock(): Promise<void> {
    await this.tenant.db.datosFiscales.updateMany({ data: UNBLOCK });
  }

  private async findInvoicingSucursales() {
    const rows = await this.tenant.db.sucursal.findMany({
      where: { isActive: true, salesPoint: { not: null } },
      orderBy: { name: 'asc' },
    });
    const sucursales = rows.flatMap(({ name, address, salesPoint }) =>
      salesPoint === null ? [] : [{ name, address, salesPoint }],
    );
    if (sucursales.length === 0) {
      throw new ConflictException('Cargá el punto de venta de ARCA en al menos una sucursal.');
    }
    return sucursales;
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
    await this.unblock();
    return this.get();
  }

  private async findDatos() {
    const datos = await this.tenant.db.datosFiscales.findFirst();
    if (!datos) throw new ConflictException(NO_DATA);
    return datos;
  }
}
