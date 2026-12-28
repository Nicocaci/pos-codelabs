import { createHmac } from 'node:crypto';
import { isValidSignature } from './webhook-signature';

const secret = 'secreto';
const sign = (manifest: string) => createHmac('sha256', secret).update(manifest).digest('hex');

describe('isValidSignature', () => {
  const dataId = 'ORD01JQ4S4KY8';
  const requestId = '2066ca19';
  const v1 = sign('id:ord01jq4s4ky8;request-id:2066ca19;ts:1742505638683;');

  it('acepta la firma de Mercado Pago, con el id en minúsculas', () => {
    const signature = `ts=1742505638683,v1=${v1}`;
    expect(isValidSignature({ signature, requestId, dataId }, secret)).toBe(true);
    expect(
      isValidSignature({ signature: `ts=1742505638683, v1=${v1}`, requestId, dataId }, secret),
    ).toBe(true);
  });

  it('omite del texto firmado lo que no vino', () => {
    const signature = `ts=5,v1=${sign('id:ord01jq4s4ky8;ts:5;')}`;
    expect(isValidSignature({ signature, dataId }, secret)).toBe(true);
  });

  it('rechaza otro id, otra clave y firmas incompletas', () => {
    const signature = `ts=1742505638683,v1=${v1}`;
    expect(isValidSignature({ signature, requestId, dataId: 'ORD2' }, secret)).toBe(false);
    expect(isValidSignature({ signature, requestId, dataId }, 'otra')).toBe(false);
    expect(isValidSignature({ signature: `v1=${v1}`, requestId, dataId }, secret)).toBe(false);
    expect(isValidSignature({ signature: 'ts=1742505638683,v1=', requestId, dataId }, secret)).toBe(
      false,
    );
    expect(isValidSignature({ requestId, dataId }, secret)).toBe(false);
  });
});
