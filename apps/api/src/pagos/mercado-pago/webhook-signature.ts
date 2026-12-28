import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Controla que un aviso lo haya mandado Mercado Pago. No se mira la antigüedad: repetir un
 * aviso solo provoca otra consulta, y los reintentos llegan con mucha demora.
 */
export function isValidSignature(
  input: { signature?: string; requestId?: string; dataId?: string },
  secret: string,
): boolean {
  const parts = new Map(
    (input.signature ?? '').split(',').map((part) => {
      const [key = '', value = ''] = part.split('=', 2);
      return [key.trim(), value.trim()];
    }),
  );
  const ts = parts.get('ts');
  const received = parts.get('v1');
  if (!ts || !received) return false;
  // Lo que no vino en el aviso tampoco va en el texto firmado. El id va en minúsculas.
  const manifest = [
    input.dataId && `id:${input.dataId.toLowerCase()};`,
    input.requestId && `request-id:${input.requestId};`,
    `ts:${ts};`,
  ]
    .filter(Boolean)
    .join('');
  const expected = Buffer.from(createHmac('sha256', secret).update(manifest).digest('hex'));
  const actual = Buffer.from(received);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
