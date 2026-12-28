import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  MpLocationSchema,
  PROVINCIAS,
  type AuthorizeMp,
  type ConexionMp,
  type MpLocation,
  type Provincia,
} from '@codelabs-pos/shared';
import { z } from 'zod';
import type { ActiveSession } from '../auth/sessions.service';
import { SecretBox } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { CuentasService } from './cuentas.service';
import { MP_API_URL, MpApi } from './mercado-pago/mp-api';
import { describeMpError, MpError } from './mercado-pago/mp-error';
import { buildAuthorizationUrl, exchangeCode, randomToken } from './mercado-pago/mp-oauth';

/** Token de inyección: lista pública de ciudades, con los nombres que acepta Mercado Pago. */
export const ML_API_URL = Symbol('ML_API_URL');
export const mlApiUrl = 'https://api.mercadolibre.com';

/** El dueño tiene que iniciar sesión en Mercado Pago y autorizar. El código dura 10 minutos. */
const REQUEST_MS = 15 * 60_000;
const PENDING_MS = 5 * 60_000;
const START_AGAIN = 'La autorización venció o no es de este comercio. Empezá de nuevo.';

const CitiesSchema = z.object({ cities: z.array(z.object({ name: z.string() })) });

/** Conexión del comercio con Mercado Pago, desde el panel del dueño. */
@Injectable()
export class ConexionService {
  private readonly logger = new Logger(ConexionService.name);
  private readonly cities = new Map<Provincia, string[]>();

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly secrets: SecretBox,
    private readonly cuentas: CuentasService,
    @Inject(ENV) private readonly env: Env,
    @Inject(MP_API_URL) private readonly apiUrl: string,
    @Inject(ML_API_URL) private readonly mlUrl: string,
  ) {}

  async get(): Promise<ConexionMp> {
    const cuenta = await this.tenant.db.cuentaMercadoPago.findFirst();
    const sucursales = await this.tenant.db.sucursal.findMany({
      where: { isActive: true },
      include: { cajas: { where: { isActive: true }, orderBy: { name: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    return {
      isAvailable: this.cuentas.app !== null,
      account: cuenta?.accessToken
        ? { mpUserId: cuenta.mpUserId, isTest: cuenta.isTest, problem: cuenta.problem }
        : null,
      sucursales: sucursales.map(({ id, name, address, mpStoreId, mpLocation, cajas }) => ({
        id,
        name,
        address,
        location: MpLocationSchema.safeParse(mpLocation).data ?? null,
        isReady: mpStoreId !== null,
        cajas: cajas.map((caja) => ({
          id: caja.id,
          name: caja.name,
          isReady: caja.mpPosId !== null,
        })),
      })),
    };
  }

  /** Dirección de Mercado Pago a la que tiene que ir el dueño. */
  async start({ comercioId }: ActiveSession): Promise<{ url: string }> {
    const { app } = this.cuentas;
    if (!app) throw new ConflictException('Falta configurar Mercado Pago. Avisale a Codelabs.');
    await this.checkNothingPending();
    const state = randomToken();
    const codeVerifier = randomToken();
    const data = {
      state,
      codeVerifier: this.secrets.seal(codeVerifier, comercioId),
      expiresAt: new Date(Date.now() + REQUEST_MS),
    };
    await this.tenant.db.pedidoConexionMp.upsert({
      where: { comercioId },
      create: { ...data, comercioId },
      update: data,
    });
    return { url: buildAuthorizationUrl(app, state, codeVerifier) };
  }

  /** El dueño volvió de Mercado Pago con el código. */
  async authorize({ comercioId }: ActiveSession, input: AuthorizeMp): Promise<ConexionMp> {
    const { app } = this.cuentas;
    // El pedido se busca en este comercio: el código que consiguió otro no sirve acá.
    const pedido = await this.tenant.db.pedidoConexionMp.findFirst({
      where: { state: input.state, expiresAt: { gt: new Date() } },
    });
    if (!app || !pedido) throw new ConflictException(START_AGAIN);
    await this.checkNothingPending();
    // Sirve una sola vez.
    const { count } = await this.tenant.db.pedidoConexionMp.updateMany({
      where: { id: pedido.id, state: input.state, expiresAt: { gt: new Date() } },
      data: { expiresAt: new Date(0) },
    });
    if (count === 0) throw new ConflictException(START_AGAIN);
    const token = await this.callMp('Autorizar', () =>
      exchangeCode(this.apiUrl, app, {
        code: input.code,
        codeVerifier: this.secrets.open(pedido.codeVerifier, comercioId),
      }),
    );
    const isTest = await this.callMp('Consultar la cuenta', () =>
      new MpApi(this.apiUrl, token.access_token).isTestUser(),
    );
    // Fuera de producción nunca se cobra de verdad.
    if (!isTest && this.env.NODE_ENV !== 'production') {
      throw new ConflictException(
        'Esa cuenta es real, y este sistema es de prueba. Entrá con la cuenta vendedora de prueba.',
      );
    }
    await this.cuentas.save(comercioId, token, isTest);
    // Al reconectar, las direcciones ya están. Si falla, la cuenta queda conectada igual.
    await this.callMp('Crear las sucursales', () => this.cuentas.createMissing()).catch(
      (error: unknown) => {
        if (!(error instanceof HttpException)) throw error;
      },
    );
    return this.get();
  }

  async disconnect(): Promise<ConexionMp> {
    await this.checkNothingPending();
    await this.tenant.db.cuentaMercadoPago.updateMany({
      data: {
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        renewAt: null,
        problem: null,
      },
    });
    return this.get();
  }

  /** Guarda la dirección y crea la sucursal y sus cajas en Mercado Pago. */
  async setLocation(id: string, mpLocation: MpLocation): Promise<ConexionMp> {
    const sucursal = await this.tenant.db.sucursal.findFirst({ where: { id, isActive: true } });
    if (!sucursal) throw new NotFoundException('No encontramos esa sucursal.');
    if (!(await this.cuentas.getApi())) {
      throw new ConflictException('Conectá primero la cuenta de Mercado Pago.');
    }
    if (sucursal.mpStoreId) {
      throw new ConflictException('Esa sucursal ya está en Mercado Pago. Editala desde su sitio.');
    }
    await this.tenant.db.sucursal.update({ where: { id }, data: { mpLocation } });
    try {
      await this.callMp('Crear la sucursal', () => this.cuentas.createMissing());
    } catch (error) {
      // Una dirección rechazada no se guarda: si no, volvería a fallar en cada intento.
      await this.tenant.db.sucursal.updateMany({
        where: { id, mpStoreId: null },
        data: { mpLocation: sucursal.mpLocation ?? Prisma.DbNull },
      });
      throw error;
    }
    return this.get();
  }

  /** Para elegir la ciudad sin errores. Si la lista no está disponible, se escribe a mano. */
  async listCities(provincia: Provincia): Promise<string[]> {
    const cached = this.cities.get(provincia);
    if (cached) return cached;
    try {
      const response = await fetch(
        `${this.mlUrl}/classified_locations/states/${PROVINCIAS[provincia]}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { cities } = CitiesSchema.parse(await response.json());
      const names = [...new Set(cities.map(({ name }) => name))];
      this.cities.set(provincia, names);
      return names;
    } catch (error) {
      this.logger.warn(`No se pudo leer la lista de ciudades: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * Con otra cuenta no se podrían confirmar los pagos en curso. Los que vencieron hace rato no
   * cuentan: si el token dejó de servir, reconectar es la única forma de resolverlos.
   */
  private async checkNothingPending(): Promise<void> {
    const pending = await this.tenant.db.cobroQr.findFirst({
      where: { status: 'PENDIENTE', expiresAt: { gt: new Date(Date.now() - PENDING_MS) } },
    });
    if (pending) {
      throw new ConflictException(
        'Hay un cobro con QR en curso. Esperá unos minutos y probá de nuevo.',
      );
    }
  }

  private async callMp<T>(action: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`${action}: ${describeMpError(error)}`);
      const { reason = '' } = error.detail;
      if (reason.includes('city_name')) {
        throw new BadRequestException(
          'Mercado Pago no reconoce esa ciudad. Elegí una de la lista.',
        );
      }
      if (error.detail.status === 423) {
        throw new ConflictException('Mercado Pago está creando la sucursal. Probá en un minuto.');
      }
      throw new ConflictException(`${error.message} Probá de nuevo.`);
    }
  }
}
