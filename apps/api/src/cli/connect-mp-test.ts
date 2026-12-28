import { parseArgs } from 'node:util';
import { SecretBox } from '../common/secret-box';
import { loadEnv } from '../config/env';
import { connectTestAccount } from '../pagos/connect-test-account';
import { mpApiUrl } from '../pagos/mercado-pago/mp-api';
import { describeMpError, MpError } from '../pagos/mercado-pago/mp-error';
import { runCommand } from './cli-prisma';

runCommand(async (prisma) => {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') throw new Error('Este comando es solo para desarrollo.');
  const { values } = parseArgs({
    options: { email: { type: 'string' }, usuario: { type: 'string' } },
  });
  if (!values.email) {
    throw new Error('Uso: pnpm mp:conectar-prueba --email dueno@kiosco.test [--usuario 123456]');
  }
  // Por variable de entorno: como argumento quedaría en el historial de la terminal.
  const accessToken = process.env['MP_TEST_ACCESS_TOKEN']?.trim();
  if (!accessToken) throw new Error('Falta MP_TEST_ACCESS_TOKEN en apps/api/.env');
  // El token termina con el User ID de la cuenta vendedora.
  const mpUserId = values.usuario ?? accessToken.split('-').at(-1) ?? '';
  if (!/^\d+$/.test(mpUserId)) {
    throw new Error('No se pudo leer el User ID del token. Pasalo con --usuario 123456');
  }

  const email = values.email.trim().toLowerCase();
  const dueno = await prisma.usuario.findFirst({
    where: { email, role: 'DUENO' },
    include: { comercio: true },
  });
  if (!dueno) throw new Error(`No hay un dueño con el email ${email}`);

  try {
    const { cajas } = await connectTestAccount(prisma, new SecretBox(env), {
      comercioId: dueno.comercioId,
      accessToken,
      mpUserId,
      apiUrl: mpApiUrl,
    });
    console.log(`${dueno.comercio.name} quedó conectado a la cuenta de prueba ${mpUserId}.`);
    console.log(`Cajas con QR automático: ${cajas.join(', ')}`);
  } catch (error) {
    throw error instanceof MpError ? new Error(describeMpError(error)) : error;
  }
});
