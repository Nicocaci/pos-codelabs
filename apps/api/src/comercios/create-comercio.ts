import { CreateComercioSchema, type CreateComercio } from '@codelabs-pos/shared';
import { hashSecret } from '../common/hash';
import type { PrismaClient } from '../generated/prisma/client';

/** Toda sucursal nueva arranca con una caja. */
export const FIRST_CAJA_NAME = 'Caja 1';

/** Alta de un comercio con su primera sucursal y su dueño. Uso interno (comando, seed, tests). */
export async function createComercio(prisma: PrismaClient, input: CreateComercio) {
  const { name, sucursalName, owner } = CreateComercioSchema.parse(input);
  const passwordHash = await hashSecret(owner.password);

  return prisma.$transaction(async (tx) => {
    const comercio = await tx.comercio.create({ data: { name } });
    const sucursal = await tx.sucursal.create({
      data: { comercioId: comercio.id, name: sucursalName },
    });
    await tx.caja.create({
      data: { comercioId: comercio.id, sucursalId: sucursal.id, name: FIRST_CAJA_NAME },
    });
    const dueno = await tx.usuario.create({
      data: {
        comercioId: comercio.id,
        name: owner.name,
        role: 'DUENO',
        email: owner.email,
        passwordHash,
      },
    });
    return { comercio, sucursal, dueno };
  });
}
