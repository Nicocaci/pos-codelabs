import { loadEnv } from './env';

describe('loadEnv', () => {
  it('valida y aplica valores por defecto', () => {
    const env = loadEnv({ DATABASE_URL: 'postgresql://pos:pos@localhost:5432/pos_dev' });
    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: 'postgresql://pos:pos@localhost:5432/pos_dev',
    });
  });

  it('convierte el puerto a número', () => {
    const env = loadEnv({ DATABASE_URL: 'postgres://localhost/db', PORT: '8080' });
    expect(env.PORT).toBe(8080);
  });

  it('falla con un mensaje claro si falta DATABASE_URL', () => {
    expect(() => loadEnv({})).toThrow(/Variables de entorno inválidas[\s\S]*DATABASE_URL/);
  });

  it('rechaza una URL que no es de PostgreSQL', () => {
    expect(() => loadEnv({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
  });
});
