import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { scopeArgs } from './scope-args';
import { TenantContext } from './tenant-context';

function createTenantClient(prisma: PrismaService, context: TenantContext) {
  return prisma.$extends({
    name: 'tenant',
    query: {
      $allOperations({ model, operation, args, query }) {
        if (!model) {
          if (context.isRawSqlAllowed) return query(args);
          throw new Error('SQL directo no permitido en el cliente del comercio');
        }
        return query(scopeArgs(model, operation, args, context.getComercioId()) as typeof args);
      },
    },
  });
}

type TenantDb = ReturnType<typeof createTenantClient>;
/** Cliente dentro de una transacción: también filtra por comercio. */
export type TenantTx = Omit<
  TenantDb,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

/**
 * Cliente de Prisma para los módulos de negocio: toda consulta queda limitada
 * al comercio del usuario autenticado.
 */
@Injectable()
export class TenantPrismaService {
  readonly db: TenantDb;

  constructor(
    prisma: PrismaService,
    private readonly context: TenantContext,
  ) {
    this.db = createTenantClient(prisma, context);
  }

  /**
   * SQL directo para lo que Prisma no resuelve bien: escrituras masivas y reportes. No pasa por
   * el filtro automático: `build` tiene que usar el `comercioId` que recibe en cada tabla.
   */
  rawSql<T>(tx: TenantTx, build: (comercioId: string) => Prisma.Sql): Promise<T[]> {
    const sql = build(this.context.getComercioId());
    return this.context.runRawSql(() => tx.$queryRaw<T[]>(sql));
  }
}
