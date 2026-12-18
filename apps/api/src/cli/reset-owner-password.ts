import { parseArgs } from 'node:util';
import { hashSecret } from '../common/hash';
import { generatePassword, runCommand } from './cli-prisma';

runCommand(async (prisma) => {
  const { values } = parseArgs({ options: { email: { type: 'string' } } });
  if (!values.email) throw new Error('Uso: pnpm dueno:resetear --email ana@mail.com');

  const email = values.email.trim().toLowerCase();
  const dueno = await prisma.usuario.findFirst({ where: { email, role: 'DUENO' } });
  if (!dueno) throw new Error(`No hay un dueño con el email ${email}`);

  const password = generatePassword();
  const passwordHash = await hashSecret(password);
  await prisma.$transaction([
    prisma.usuario.update({
      where: { id: dueno.id },
      data: { passwordHash, loginFailedAttempts: 0, loginLockedUntil: null },
    }),
    prisma.sesion.updateMany({
      where: { openedById: dueno.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  console.log(`Contraseña nueva de ${email} (se muestra una sola vez): ${password}`);
  console.log('Se cerraron las sesiones que había abierto.');
});
