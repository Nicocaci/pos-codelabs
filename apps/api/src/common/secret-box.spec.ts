import { randomBytes } from 'node:crypto';
import type { Env } from '../config/env';
import { SecretBox } from './secret-box';

const newBox = () =>
  new SecretBox({ ENCRYPTION_KEY: randomBytes(32).toString('base64url') } as Env);

describe('SecretBox', () => {
  it('recupera lo cifrado y nunca repite el texto cifrado', () => {
    const box = newBox();
    const sealed = box.seal('clave ñandú', 'comercio-1');
    expect(box.open(sealed, 'comercio-1')).toBe('clave ñandú');
    expect(sealed).not.toContain('clave');
    expect(box.seal('clave ñandú', 'comercio-1')).not.toBe(sealed);
  });

  it('falla con otro comercio, con otra clave o si el texto cambió', () => {
    const box = newBox();
    const sealed = box.seal('secreto', 'comercio-1');
    expect(() => box.open(sealed, 'comercio-2')).toThrow();
    expect(() => newBox().open(sealed, 'comercio-1')).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('otracos').toString('base64url');
    expect(() => box.open(parts.join('.'), 'comercio-1')).toThrow();
  });
});
