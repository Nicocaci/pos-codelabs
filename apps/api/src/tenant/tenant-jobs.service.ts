import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Para las tareas en segundo plano: dice qué comercios tienen trabajo, sin devolver sus datos. */
@Injectable()
export class TenantJobsService {
  constructor(private readonly prisma: PrismaService) {}

  async findComercioIds(where: Prisma.ComercioWhereInput): Promise<string[]> {
    const rows = await this.prisma.comercio.findMany({ where, select: { id: true } });
    return rows.map(({ id }) => id);
  }
}
