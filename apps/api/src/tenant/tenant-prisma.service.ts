import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { scopeArgs } from './scope-args';
import { TenantContext } from './tenant-context';

function createTenantClient(prisma: PrismaService, context: TenantContext) {
  return prisma.$extends({
    name: 'tenant',
    query: {
      $allOperations({ model, operation, args, query }) {
        if (!model) throw new Error('SQL directo no permitido en el cliente del comercio');
        return query(scopeArgs(model, operation, args, context.getComercioId()) as typeof args);
      },
    },
  });
}

/**
 * Cliente de Prisma para los módulos de negocio: toda consulta queda limitada
 * al comercio del usuario autenticado.
 */
@Injectable()
export class TenantPrismaService {
  readonly db: ReturnType<typeof createTenantClient>;

  constructor(prisma: PrismaService, context: TenantContext) {
    this.db = createTenantClient(prisma, context);
  }
}
