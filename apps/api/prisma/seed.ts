// Datos de prueba para desarrollo: dos comercios, para poder verificar el aislamiento.
import { runCommand } from '../src/cli/cli-prisma';
import { createComercio } from '../src/comercios/create-comercio';
import { hashSecret } from '../src/common/hash';

const PASSWORD = 'Demo1234';

const COMERCIOS = [
  {
    name: 'Kiosco Demo',
    owner: { name: 'Ana Dueña', email: 'dueno@kiosco.test' },
    encargado: { name: 'Bruno Encargado', email: 'encargado@kiosco.test' },
    cajeros: [
      { name: 'Carla', pin: '1234' },
      { name: 'Diego', pin: '5678' },
    ],
  },
  {
    name: 'Almacén Demo',
    owner: { name: 'Elsa Dueña', email: 'dueno@almacen.test' },
    encargado: { name: 'Fede Encargado', email: 'encargado@almacen.test' },
    cajeros: [{ name: 'Gabi', pin: '1234' }],
  },
];

runCommand(async (prisma) => {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('El seed usa contraseñas conocidas: no se puede correr en producción.');
  }

  for (const demo of COMERCIOS) {
    if (await prisma.usuario.findUnique({ where: { email: demo.owner.email } })) {
      console.log(`${demo.name}: ya existe, no se toca.`);
      continue;
    }
    const { comercio } = await createComercio(prisma, {
      name: demo.name,
      owner: { ...demo.owner, password: PASSWORD },
    });
    await prisma.usuario.create({
      data: {
        ...demo.encargado,
        comercioId: comercio.id,
        role: 'ENCARGADO',
        passwordHash: await hashSecret(PASSWORD),
      },
    });
    for (const { name, pin } of demo.cajeros) {
      await prisma.usuario.create({
        data: { comercioId: comercio.id, name, role: 'CAJERO', pinHash: await hashSecret(pin) },
      });
    }
    console.log(`${demo.name}: ${demo.owner.email} / ${PASSWORD}`);
  }
});
