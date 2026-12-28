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
const RefundSchema = OrderSchema.pick({ id: true, status: true });

const ErrorSchema = z.object({
  errors: z.array(z.object({ code: z.string().optional() })).optional(),
  error: z.string().optional(),
  code: z.union([z.string(), z.number()]).optional(),
  message: z.string().optional(),
});

export interface MpStoreLocation {
  street_name: string;
  street_number: string;
  city_name: string;
  state_name: string;
  latitude: number;
  longitude: number;
}

export interface MpRequest<T> {
  method: 'GET' | 'POST';
  path: string;
  schema: z.ZodType<T>;
  body?: object;
  idempotencyKey?: string;
  accessToken?: string;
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

  /** Devuelve todo lo que se pagó. */
  async refundOrder(orderId: string): Promise<string> {
    const { status } = await this.request({
      method: 'POST',
      path: `${orderPath(orderId)}/refund`,
      schema: RefundSchema,
      // Clave nueva: repetir la anterior devolvería la misma respuesta. Una order ya devuelta
      // no se puede devolver de nuevo.
      idempotencyKey: randomUUID(),
    });
    return status;
  }

  /** Usuario de prueba: opera con credenciales normales, pero con dinero ficticio. */
  async isTestUser(): Promise<boolean> {
    const { tags } = await this.request({
      method: 'GET',
      path: '/users/me',
      schema: z.object({ tags: z.array(z.string()) }),
    });
    return tags.includes('test_user');
  }

  /** Si la sucursal ya estaba creada, devuelve la que hay. */
  async createStore(
    userId: string,
    input: { externalId: string; name: string; location: MpStoreLocation },
  ): Promise<string> {
    const path = `/users/${encodeURIComponent(userId)}/stores`;
    try {
      const { id } = await this.request({
        method: 'POST',
        path,
        schema: z.object({ id: NumericIdSchema }),
        body: { name: input.name, external_id: input.externalId, location: input.location },
      });
      return id;
    } catch (error) {
      if (!(error instanceof MpError) || error.kind === 'AUTH') throw error;
      // Puede que un intento anterior la haya creado y se perdiera la respuesta.
      const found = await this.request({
        method: 'GET',
        path: `${path}/search?external_id=${encodeURIComponent(input.externalId)}`,
        schema: z.object({ results: z.array(z.object({ id: NumericIdSchema })) }),
      }).catch(() => null);
      const id = found?.results[0]?.id;
      if (!id) throw error;
      return id;
    }
  }

  /** Si la caja ya estaba creada, no hace nada. */
  async createPos(input: { externalId: string; storeId: string; name: string }): Promise<void> {
    try {
      await this.request({
        method: 'POST',
        path: '/v2/pos',
        schema: z.object({ id: NumericIdSchema }),
        idempotencyKey: randomUUID(),
        body: {
          name: toPosName(input.name),
          external_id: input.externalId,
          store_id: input.storeId,
          config: { qr: { operating_mode: 'pdv' } },
        },
      });
    } catch (error) {
      if (!(error instanceof MpError) || error.detail.code !== 'pos_already_exists') throw error;
    }
  }

  private request<T>(input: MpRequest<T>): Promise<T> {
    return requestMp(this.baseUrl, { ...input, accessToken: this.accessToken });
  }
}

export async function requestMp<T>(baseUrl: string, input: MpRequest<T>): Promise<T> {
  const { method, path, schema, body, idempotencyKey, accessToken } = input;
  let status: number;
  let text: string;
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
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
  const reason = readReason(data);
  const detail = { status, ...(code ? { code } : {}), ...(reason ? { reason } : {}) };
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

/** Los identificadores que elegimos nosotros solo admiten letras y números. */
export const toExternalId = (id: string) => id.replaceAll('-', '');

/** El nombre de la caja, con los caracteres que admite Mercado Pago. */
const toPosName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 45)
    .trim() || 'Caja';

const orderPath = (orderId: string) => `/v1/orders/${encodeURIComponent(orderId)}`;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Explicación para el log, recortada: a veces trae listas enormes. */
function readReason(data: unknown): string | undefined {
  return ErrorSchema.safeParse(data).data?.message?.slice(0, 200);
}

function readCode(data: unknown): string | undefined {
  const result = ErrorSchema.safeParse(data);
  if (!result.success) return undefined;
  const { errors, code, error } = result.data;
  return (errors?.[0]?.code ?? code?.toString() ?? error)?.slice(0, 80);
}
