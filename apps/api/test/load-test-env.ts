import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Carga apps/api/.env.test y verifica que los tests apunten a una base de test,
 * para no borrar nunca datos de desarrollo.
 */
export function loadTestEnv(): void {
  const file = resolve(__dirname, '../.env.test');
  if (existsSync(file)) process.loadEnvFile(file);
  process.env['NODE_ENV'] = 'test';
  process.env['MP_WEBHOOK_SECRET'] = 'secreto-del-webhook';
  process.env['MP_CLIENT_ID'] = '1234';
  process.env['MP_CLIENT_SECRET'] = 'secreto-de-la-app';
  process.env['MP_REDIRECT_URI'] = 'https://pos.test/admin/mercado-pago/autorizar';

  const url = process.env['DATABASE_URL'];
  if (!url || !/\/[\w-]*test[\w-]*(\?|$)/.test(url)) {
    throw new Error(
      'Los tests e2e deben usar una base de test: DATABASE_URL tiene que apuntar a una base ' +
        'cuyo nombre contenga "test" (por ejemplo pos_test). Revisá apps/api/.env.test.',
    );
  }
}

loadTestEnv();
