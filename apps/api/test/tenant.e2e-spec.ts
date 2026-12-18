import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { createComercio } from '../src/comercios/create-comercio';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/tenant/tenant-context';
import { TenantPrismaService } from '../src/tenant/tenant-prisma.service';
import { resetDb } from './db';

describe('Aislamiento entre comercios', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let context: TenantContext;
  let db: TenantPrismaService['db'];
  let a: Awaited<ReturnType<typeof createComercio>>;
  let b: Awaited<ReturnType<typeof createComercio>>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    prisma = moduleRef.get(PrismaService);
    context = moduleRef.get(TenantContext);
    db = moduleRef.get(TenantPrismaService).db;
  });

  beforeEach(async () => {
    await resetDb(prisma);
    const owner = { name: 'Dueño', password: 'Clave1234' };
    a = await createComercio(prisma, { name: 'A', owner: { ...owner, email: 'a@test.com' } });
    b = await createComercio(prisma, { name: 'B', owner: { ...owner, email: 'b@test.com' } });
  });

  afterAll(() => moduleRef.close());

  const asA = <T>(callback: () => Promise<T>) => context.run(a.comercio.id, callback);

  it('las lecturas solo devuelven datos propios', async () => {
    await asA(async () => {
      expect((await db.usuario.findMany()).map((u) => u.id)).toEqual([a.dueno.id]);
      expect(await db.comercio.findMany()).toHaveLength(1);
      expect(await db.usuario.count()).toBe(1);
      expect(await db.usuario.findUnique({ where: { id: b.dueno.id } })).toBeNull();
      expect(await db.comercio.findUnique({ where: { id: b.comercio.id } })).toBeNull();
    });
  });

  it('pedir otro comercio a propósito, incluso con OR, no devuelve nada ajeno', async () => {
    await asA(async () => {
      const comercioId = b.comercio.id;
      expect(await db.usuario.findMany({ where: { comercioId } })).toEqual([]);
      const rows = await db.usuario.findMany({ where: { OR: [{ comercioId }, {}] } });
      expect(rows.every((row) => row.comercioId === a.comercio.id)).toBe(true);
      expect(
        await db.usuario.findUnique({ where: { id: b.dueno.id, AND: { comercioId } } }),
      ).toBeNull();
    });
  });

  it('no se puede modificar ni borrar lo ajeno', async () => {
    await asA(async () => {
      const where = { id: b.dueno.id };
      await expect(db.usuario.update({ where, data: { name: 'X' } })).rejects.toThrow();
      await expect(db.usuario.delete({ where })).rejects.toThrow();
      expect(await db.usuario.updateMany({ where, data: { name: 'X' } })).toEqual({ count: 0 });
      expect(await db.usuario.deleteMany({ where })).toEqual({ count: 0 });
    });
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: b.dueno.id } })).name).toBe(
      'Dueño',
    );
  });

  it('no se puede crear en otro comercio ni mover registros', async () => {
    await asA(async () => {
      const comercioId = b.comercio.id;
      await expect(db.sucursal.create({ data: { comercioId, name: 'X' } })).rejects.toThrow(
        /otro comercio/,
      );
      await expect(
        db.usuario.update({ where: { id: a.dueno.id }, data: { comercioId } }),
      ).rejects.toThrow(/otro comercio/);
    });
  });

  it('rechaza escrituras anidadas y SQL directo', async () => {
    await asA(async () => {
      await expect(
        db.sucursal.update({
          where: { id: a.sucursal.id },
          data: { usuarios: { connect: { id: b.dueno.id } } },
        }),
      ).rejects.toThrow(/anidada/);
      await expect(
        db.sucursal.update({
          where: { id: a.sucursal.id },
          data: { usuarios: { set: [{ id: b.dueno.id }] } },
        }),
      ).rejects.toThrow(/anidada/);
      await expect((async () => db.$queryRaw`SELECT 1`)()).rejects.toThrow(/SQL directo/);
    });
  });

  it('el filtro también vale dentro de una transacción', async () => {
    const names = await asA(() =>
      db.$transaction(async (tx) => (await tx.sucursal.findMany()).map((s) => s.id)),
    );
    expect(names).toEqual([a.sucursal.id]);
  });

  it('sin comercio en contexto, la consulta falla', async () => {
    await expect((async () => db.usuario.findMany())()).rejects.toThrow(/sin un comercio/);
  });

  it('la base rechaza referencias a una sucursal de otro comercio', async () => {
    await expect(
      prisma.usuario.update({
        where: { id: a.dueno.id },
        data: { sucursalId: b.sucursal.id },
      }),
    ).rejects.toThrow();
  });
});
