import { loadEnv } from './env';

const JWT_SECRET = 'x'.repeat(32);
const ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64url');
const DATABASE_URL = 'postgresql://pos:pos@localhost:5432/pos_dev';

describe('loadEnv', () => {
  it('valida y aplica valores por defecto', () => {
    expect(loadEnv({ DATABASE_URL, ENCRYPTION_KEY, JWT_SECRET })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
      ENCRYPTION_KEY,
      JWT_SECRET,
    });
  });

  it('convierte el puerto a número', () => {
    expect(loadEnv({ DATABASE_URL, ENCRYPTION_KEY, JWT_SECRET, PORT: '8080' }).PORT).toBe(8080);
  });

  it('falla con un mensaje claro si falta DATABASE_URL', () => {
    expect(() => loadEnv({ JWT_SECRET })).toThrow(
      /Variables de entorno inválidas[\s\S]*DATABASE_URL/,
    );
  });

  it('rechaza una URL que no es de PostgreSQL', () => {
    expect(() => loadEnv({ JWT_SECRET, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('exige un JWT_SECRET largo', () => {
    expect(() => loadEnv({ DATABASE_URL, ENCRYPTION_KEY, JWT_SECRET: 'corto' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('exige una clave de cifrado de 32 bytes', () => {
    const source = { DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY: 'corta' };
    expect(() => loadEnv(source)).toThrow(/ENCRYPTION_KEY/);
  });
});
