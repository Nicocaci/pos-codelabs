import type { INestApplication } from '@nestjs/common';
import { FacturacionSchema, PedidoCertificadoSchema } from '@codelabs-pos/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { readCsrSubject, signCsr } from './arca-ca';
import { resetDb } from './db';

const DATOS = {
  cuit: '20-12345678-6',
  legalName: 'Kiosco Ñandú S.A.',
  ivaCondition: 'RESPONSABLE_INSCRIPTO',
  grossIncome: '901-123456-7',
  activityStart: '2020-03-01',
  environment: 'HOMOLOGACION',
};

describe('Configuración de facturación', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Awaited<ReturnType<typeof createScenario>>;
  let owner: string;
  let other: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(prisma);
    a = await createScenario(prisma, 'a');
    const b = await createScenario(prisma, 'b');
    owner = (await login(app, a.dueno.email)).bearer;
    other = (await login(app, b.dueno.email)).bearer;
  });
  afterAll(() => app.close());

  const get = async (bearer = owner) => {
    const { body } = await http(app).get('/facturacion').set('Authorization', bearer).expect(200);
    return FacturacionSchema.parse(body);
  };
  const saveDatos = (change: object = {}, bearer = owner) =>
    http(app)
      .put('/facturacion/datos')
      .set('Authorization', bearer)
      .send({ ...DATOS, ...change });
  const requestCsr = async (bearer = owner) => {
    const { body } = await http(app)
      .post('/facturacion/certificado/pedido')
      .set('Authorization', bearer)
      .expect(200);
    return PedidoCertificadoSchema.parse(body);
  };
  const upload = (certificate: string, bearer = owner) =>
    http(app).post('/facturacion/certificado').set('Authorization', bearer).send({ certificate });

  it('guarda los datos fiscales solo en el comercio propio', async () => {
    expect((await get()).datos).toBeNull();
    await saveDatos().expect(200);
    expect(await get()).toEqual({
      datos: { ...DATOS, cuit: '20123456786' },
      certificate: null,
      hasPendingRequest: false,
      isEnabled: false,
    });
    expect((await get(other)).datos).toBeNull();
    await saveDatos({ legalName: 'Otro nombre' }).expect(200);
    expect((await get()).datos?.legalName).toBe('Otro nombre');
  });

  it('rechaza un CUIT mal escrito', async () => {
    const { body } = await saveDatos({ cuit: '20-12345678-5' }).expect(400);
    expect(body.message).toContain('CUIT');
  });

  it('solo el dueño, con contraseña, entra a la configuración', async () => {
    for (const { email } of [a.encargado, a.cajero]) {
      const { bearer } = await login(app, email);
      await http(app).get('/facturacion').set('Authorization', bearer).expect(403);
      await saveDatos({}, bearer).expect(403);
      await upload('x', bearer).expect(403);
      await http(app)
        .post('/facturacion/certificado/pedido')
        .set('Authorization', bearer)
        .expect(403);
    }
    await prisma.usuario.update({
      where: { id: a.dueno.id },
      data: { pinHash: a.cajero.pinHash },
    });
    await http(app)
      .post('/auth/pin')
      .set('Authorization', owner)
      .send({ usuarioId: a.dueno.id, pin: PIN })
      .expect(200);
    await http(app).get('/facturacion').set('Authorization', owner).expect(403);
    await http(app).get('/facturacion').expect(401);
  });

  it('genera el pedido con los datos que exige ARCA y acepta su certificado', async () => {
    await http(app).post('/facturacion/certificado/pedido').set('Authorization', owner).expect(409);
    await saveDatos().expect(200);
    const pedido = await requestCsr();
    expect(pedido.fileName).toBe('pedido-20123456786-homologacion.csr');
    expect(readCsrSubject(pedido.csr)).toEqual({
      C: 'AR',
      O: 'Kiosco Nandu S.A.',
      CN: 'codelabs-pos',
      '2.5.4.5': 'CUIT 20123456786',
    });
    expect((await get()).hasPendingRequest).toBe(true);

    // Descargarlo otra vez no cambia la clave: el certificado del primero sigue sirviendo.
    await requestCsr();
    const { body } = await upload(signCsr(pedido.csr)).expect(200);
    const state = FacturacionSchema.parse(body);
    expect(state.hasPendingRequest).toBe(false);
    expect(Date.parse(state.certificate?.expiresAt ?? '')).toBeGreaterThan(Date.now());

    // El ambiente de producción necesita su propio certificado.
    await saveDatos({ environment: 'PRODUCCION' }).expect(200);
    expect((await get()).certificate).toBeNull();
  });

  it('el certificado anterior sigue vigente hasta que se carga el nuevo', async () => {
    await saveDatos().expect(200);
    await upload(signCsr((await requestCsr()).csr, { daysValid: 5 })).expect(200);
    const renewal = await requestCsr();
    const pending = await get();
    expect(pending.hasPendingRequest).toBe(true);
    expect(pending.certificate).not.toBeNull();
    await upload(signCsr(renewal.csr, { daysValid: 300 })).expect(200);
    const left = Date.parse((await get()).certificate?.expiresAt ?? '') - Date.now();
    expect(left).toBeGreaterThan(200 * 86_400_000);
  });

  it('rechaza un texto cualquiera, uno vencido y el de otro comercio', async () => {
    await saveDatos().expect(200);
    await saveDatos({}, other).expect(200);
    const own = await requestCsr();
    const foreign = await requestCsr(other);
    await upload('hola').expect(400);
    await upload(signCsr(own.csr, { daysValid: -1 })).expect(400);
    const { body } = await upload(signCsr(foreign.csr)).expect(400);
    expect(body.message).toContain('no corresponde');
    expect((await get()).certificate).toBeNull();
  });

  it('guarda la clave y el certificado cifrados, y nunca los devuelve', async () => {
    await saveDatos().expect(200);
    const { csr } = await requestCsr();
    await upload(signCsr(csr)).expect(200);
    const stored = JSON.stringify(await prisma.credencialArca.findMany());
    expect(stored).not.toMatch(/PRIVATE|CERTIFICATE|MII/);
    const { text } = await http(app).get('/facturacion').set('Authorization', owner);
    expect(text).not.toMatch(/privateKey|PRIVATE|BEGIN/);
  });

  it('el punto de venta no se repite dentro del comercio, pero sí en otro', async () => {
    const save = (bearer: string, id: string, salesPoint: number | null) =>
      http(app).patch(`/sucursales/${id}`).set('Authorization', bearer).send({ salesPoint });
    await save(owner, a.sucursal.id, 3).expect(200);
    const { body: second } = await http(app)
      .post('/sucursales')
      .set('Authorization', owner)
      .send({ name: 'Centro' })
      .expect(201);
    expect(second.salesPoint).toBeNull();
    await save(owner, second.id, 3).expect(409);
    await save(owner, second.id, 0).expect(400);
    await save(other, a.sucursal.id, 4).expect(404);
    const { body: theirs } = await http(app).get('/sucursales').set('Authorization', other);
    await save(other, theirs[0].id, 3).expect(200);
  });
});
