import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

type Action = 'create' | 'get' | 'cancel' | 'store' | 'pos';
type Fault =
  /** No llega a procesar el pedido. */
  | 'NO_ANSWER'
  /** Lo procesa, pero la respuesta se pierde. */
  | 'LOST_ANSWER'
  | { status: number; code: string };

interface FakeOrder {
  id: string;
  status: string;
  external_reference: string;
  total_amount: string;
  /** El cliente ya empezó a pagar: no se puede cancelar. */
  isLocked: boolean;
  body: Record<string, unknown>;
}

interface Answer {
  status: number;
  body: unknown;
}

const error = (status: number, code: string): Answer => ({
  status,
  body: { errors: [{ code, message: code }] },
});

/** Mercado Pago simulado: orders con QR, sucursales y cajas, según la referencia oficial. */
export class FakeMp {
  static readonly TOKEN = 'APP_USR-1-010203-abc-777';
  orders: FakeOrder[] = [];
  stores: { externalId: string; userId: string }[] = [];
  pos: string[] = [];
  calls: Action[] = [];
  private idempotent = new Map<string, FakeOrder>();
  private faults: { action: Action; fault: Fault }[] = [];
  private readonly server: Server;

  constructor() {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const answer = this.handle(
          `${request.method} ${request.url}`,
          request.headers as Record<string, string | undefined>,
          text ? (JSON.parse(text) as Record<string, unknown>) : {},
        );
        if (!answer) return void request.socket.destroy();
        response.statusCode = answer.status;
        response.end(JSON.stringify(answer.body));
      });
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.orders = [];
    this.stores = [];
    this.pos = [];
    this.calls = [];
    this.idempotent.clear();
    this.faults = [];
  }

  fail(action: Action, fault: Fault, times = 1): void {
    for (let i = 0; i < times; i += 1) this.faults.push({ action, fault });
  }

  count(action: Action): number {
    return this.calls.filter((item) => item === action).length;
  }

  /** La última order creada. */
  get last(): FakeOrder {
    const order = this.orders.at(-1);
    if (!order) throw new Error('No se creó ninguna order');
    return order;
  }

  private handle(
    route: string,
    headers: Record<string, string | undefined>,
    body: Record<string, unknown>,
  ): Answer | null {
    const [, orderId, cancel] = /\/v1\/orders\/([^/]+)(\/cancel)?$/.exec(route) ?? [];
    const [, userId] = /\/users\/(\d+)\/stores$/.exec(route) ?? [];
    const action: Action = orderId
      ? cancel
        ? 'cancel'
        : 'get'
      : userId
        ? 'store'
        : route === 'POST /v2/pos'
          ? 'pos'
          : 'create';
    this.calls.push(action);
    const index = this.faults.findIndex((item) => item.action === action);
    const fault = index < 0 ? undefined : this.faults.splice(index, 1)[0]?.fault;
    if (fault === 'NO_ANSWER') return null;
    if (typeof fault === 'object') return error(fault.status, fault.code);
    const answer =
      headers['authorization'] === `Bearer ${FakeMp.TOKEN}`
        ? this.answer(action, { orderId, userId, key: headers['x-idempotency-key'], body })
        : error(401, 'unauthorized');
    return fault === 'LOST_ANSWER' ? null : answer;
  }

  private answer(
    action: Action,
    input: { orderId?: string; userId?: string; key?: string; body: Record<string, unknown> },
  ): Answer {
    const { orderId, userId, key, body } = input;
    if (action === 'store') {
      this.stores.push({ externalId: String(body['external_id']), userId: userId ?? '' });
      return { status: 201, body: { id: 1000 + this.stores.length } };
    }
    if (!key && action !== 'get') return error(400, 'empty_required_header');
    if (action === 'pos') {
      const externalId = String(body['external_id']);
      if (!/^[a-z0-9]{1,40}$/i.test(externalId)) return error(400, 'bad_request');
      if (this.pos.includes(externalId)) return error(409, 'pos_already_exists');
      this.pos.push(externalId);
      return { status: 201, body: { id: 1 } };
    }
    if (action === 'create') return this.create(key ?? '', body);
    const order = this.orders.find(({ id }) => id === orderId);
    if (!order) return error(404, 'order_not_found');
    if (action === 'cancel') {
      if (order.isLocked) return error(409, 'instore_order_locked_error');
      if (order.status !== 'created') return error(409, 'order_already_canceled');
      order.status = 'canceled';
    }
    return { status: 200, body: toBody(order) };
  }

  private create(key: string, body: Record<string, unknown>): Answer {
    const repeated = this.idempotent.get(key);
    if (repeated) return { status: 201, body: toBody(repeated) };
    const { config, external_reference, total_amount, transactions, items } = body as {
      config: { qr: { external_pos_id: string; mode: string } };
      external_reference: string;
      total_amount: string;
      transactions: { payments: { amount: string }[] };
      items: { unit_price: string; quantity: number }[];
    };
    if (!this.pos.includes(config.qr.external_pos_id)) return error(404, 'pos_not_found');
    const isValid =
      /^[\w-]{1,64}$/.test(external_reference) &&
      /^\d+\.\d{2}$/.test(total_amount) &&
      transactions.payments.length === 1 &&
      transactions.payments[0]?.amount === total_amount &&
      items.length === 1 &&
      items[0]?.unit_price === total_amount;
    if (!isValid || config.qr.mode !== 'dynamic') return error(400, 'property_value');
    const order: FakeOrder = {
      id: `ORD${randomUUID().replaceAll('-', '').slice(0, 26).toUpperCase()}`,
      status: 'created',
      external_reference,
      total_amount,
      isLocked: false,
      body,
    };
    this.orders.push(order);
    this.idempotent.set(key, order);
    return { status: 201, body: toBody(order) };
  }
}

const toBody = ({ id, status, external_reference, total_amount }: FakeOrder) => ({
  id,
  status,
  external_reference,
  total_amount,
  type_response: { qr_data: `QR-${id}` },
});

/** Encabezados y consulta de un aviso firmado, como los manda Mercado Pago. */
export function signNotification(orderId: string, secret: string) {
  const requestId = randomUUID();
  const ts = Date.now();
  const manifest = `id:${orderId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac('sha256', secret).update(manifest).digest('hex');
  return {
    path: `/pagos/mercado-pago/webhook?data.id=${orderId}&type=order`,
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
  };
}
