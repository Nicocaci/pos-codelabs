import { parseArgs } from 'node:util';
import { createComercio } from '../comercios/create-comercio';
import { generatePassword, runCommand } from './cli-prisma';

runCommand(async (prisma) => {
  const { values } = parseArgs({
    options: {
      nombre: { type: 'string' },
      dueno: { type: 'string' },
      email: { type: 'string' },
      sucursal: { type: 'string' },
    },
  });
  if (!values.nombre || !values.dueno || !values.email) {
    throw new Error(
      'Uso: pnpm comercio:crear --nombre "Kiosco" --dueno "Ana Pérez" --email ana@mail.com [--sucursal "Centro"]',
    );
  }

  const email = values.email.trim().toLowerCase();
  if (await prisma.usuario.findUnique({ where: { email } })) {
    throw new Error(`Ya existe un usuario con el email ${email}`);
  }

  const password = generatePassword();
  const { comercio, dueno } = await createComercio(prisma, {
    name: values.nombre,
    sucursalName: values.sucursal,
    owner: { name: values.dueno, email, password },
  });
  console.log(`Comercio creado: ${comercio.name} (${comercio.id})`);
  console.log(`Dueño: ${dueno.email}`);
  console.log(`Contraseña (se muestra una sola vez): ${password}`);
});
