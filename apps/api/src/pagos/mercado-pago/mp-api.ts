import { randomUUID } from 'node:crypto';
import { centsToDecimal } from '@codelabs-pos/shared';
import { z } from 'zod';
import { MpError } from './mp-error';

/** Token de inyección: los tests lo reemplazan por un Mercado Pago simulado. */
export const MP_API_URL = Symbol('MP_API_URL');
export const mpApiUrl = 'https://api.mercadopago.com';

const TIMEOUT_MS = 8000;

/** La guía muestra los importes a veces como texto y a veces como número. */
const AmountSchema = z.union([z.string(), z.number()]).transform(String);
const NumericIdSchema = z.union([z.string(), z.number()]).transform(String);

const OrderSchema = z.object({
  id: z.string().min(1),
  /** created, processed, refunded, canceled o expired. */
  status: z.string(),
  external_reference: z.string().nullish(),
  total_amount: AmountSchema.nullish(),
  type_response: z.object({ qr_data: z.string().nullish() }).nullish(),
});
export type MpOrder = z.infer<typeof OrderSchema>;

/** Los errores de orders vienen en `errors`; los de sucursales y cajas, sueltos. */
const ErrorSchema = z.object({
  errors: z.array(z.object({ code: z.string().optional() })).optional(),
  error: z.string().optional(),
  code: z.union([z.string(), z.number()]).optional(),
});

export interface MpLocation {
  street_name: string;
  street_number: string;
  city_name: string;
  state_name: string;
  latitude: number;
  longitude: number;
}

interface MpRequest<T> {
  method: 'GET' | 'POST';
  path: string;
  schema: z.ZodType<T>;
  body?: object;
  idempotencyKey?: string;
}

/** Pedidos a la API de Mercado Pago en nombre de un comercio. */
export class MpApi {
  constructor(
    private readonly baseUrl: string,
    private readonly accessToken: string,
  ) {}

  /** Repetirlo con la misma `reference` devuelve la misma order. */
  createOrder(input: {
    reference: string;
    posId: string;
    amountCents: number;
    title: string;
    expiration: string;
  }): Promise<MpOrder> {
    const amount = centsToDecimal(input.amountCents);
    return this.request({
      method: 'POST',
      path: '/v1/orders',
      schema: OrderSchema,
      idempotencyKey: input.reference,
      body: {
        type: 'qr',
        total_amount: amount,
        description: input.title,
        external_reference: input.reference,
        expiration_time: input.expiration,
        config: { qr: { external_pos_id: input.posId, mode: 'dynamic' } },
        transactions: { payments: [{ amount }] },
        // Un solo ítem: admiten hasta 100, con cantidades enteras, y el QR puede ser una parte.
        items: [{ title: input.title, unit_price: amount, quantity: 1, unit_measure: 'unit' }],
      },
    });
  }

  getOrder(orderId: string): Promise<MpOrder> {
    return this.request({ method: 'GET', path: orderPath(orderId), schema: OrderSchema });
  }

  cancelOrder(orderId: string): Promise<MpOrder> {
    return this.request({
      method: 'POST',
      path: `${orderPath(orderId)}/cancel`,
      schema: OrderSchema,
      // Clave nueva en cada intento: con la anterior repetiría la respuesta anterior.
      idempotencyKey: randomUUID(),
    });
  }

  async createStore(
    userId: string,
    input: { externalId: string; name: string; location: MpLocation },
  ): Promise<string> {
    const { id } = await this.request({
      method: 'POST',
      path: `/users/${encodeURIComponent(userId)}/stores`,
      schema: z.object({ id: NumericIdSchema }),
      body: { name: input.name, external_id: input.externalId, location: input.location },
    });
    return id;
  }

  /** Si la caja ya estaba creada, no hace nada. */
  async createPos(input: { externalId: string; storeId: string }): Promise<void> {
    try {
      await this.request({
        method: 'POST',
        path: '/v2/pos',
        schema: z.object({ id: NumericIdSchema }),
        idempotencyKey: randomUUID(),
        body: {
          external_id: input.externalId,
          store_id: input.storeId,
          config: { qr: { operating_mode: 'pdv' } },
        },
      });
    } catch (error) {
      if (!(error instanceof MpError) || error.detail.code !== 'pos_already_exists') throw error;
    }
  }

  private async request<T>(input: MpRequest<T>): Promise<T> {
    const { method, path, schema, body, idempotencyKey } = input;
    let status: number;
    let text: string;
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      text = await response.text();
    } catch (cause) {
      throw new MpError('UNAVAILABLE', 'Mercado Pago no responde.', { cause });
    }

    const data = parseJson(text);
    if (status >= 200 && status < 300) {
      const result = schema.safeParse(data);
      if (result.success) return result.data;
      throw new MpError('UNAVAILABLE', 'Mercado Pago respondió algo inesperado.', { status });
    }
    const code = readCode(data);
    const detail = { status, ...(code ? { code } : {}) };
    if (status === 401 || status === 403) {
      throw new MpError(
        'AUTH',
        'Mercado Pago no acepta la cuenta conectada. Hay que volver a conectarla.',
        detail,
      );
    }
    if (status >= 500 || status === 408 || status === 429) {
      throw new MpError('UNAVAILABLE', 'Mercado Pago no responde.', detail);
    }
    throw new MpError(
      'REJECTED',
      `Mercado Pago rechazó el pedido${code ? ` (${code})` : ''}.`,
      detail,
    );
  }
}

const orderPath = (orderId: string) => `/v1/orders/${encodeURIComponent(orderId)}`;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readCode(data: unknown): string | undefined {
  const result = ErrorSchema.safeParse(data);
  if (!result.success) return undefined;
  const { errors, code, error } = result.data;
  return (errors?.[0]?.code ?? code?.toString() ?? error)?.slice(0, 80);
}
