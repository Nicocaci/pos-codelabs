import { PrismaService } from '../src/prisma/prisma.service';

/** Vacía la base de test. load-test-env ya garantiza que no es la de desarrollo. */
export async function resetDb(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`TRUNCATE TABLE comercios CASCADE`;
}
