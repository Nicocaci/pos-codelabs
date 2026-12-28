import type { SecretBox } from '../common/secret-box';
import type { PrismaClient } from '../generated/prisma/client';
import { MpApi, toExternalId, type MpStoreLocation } from './mercado-pago/mp-api';

/** Mercado Pago exige una ubicación real. En las pruebas todas las sucursales usan esta. */
const TEST_LOCATION: MpStoreLocation = {
  street_name: 'Avenida Corrientes',
  street_number: '1000',
  city_name: 'San Nicolás',
  state_name: 'Capital Federal',
  latitude: -34.603738,
  longitude: -58.38157,
};

/**
 * Conecta un comercio con una cuenta de prueba y crea allá sus sucursales y cajas. Se puede
 * repetir: por ejemplo, después de agregar una caja.
 */
export async function connectTestAccount(
  prisma: PrismaClient,
  secrets: SecretBox,
  input: { comercioId: string; accessToken: string; mpUserId: string; apiUrl: string },
): Promise<{ cajas: string[] }> {
  const { comercioId, accessToken, mpUserId, apiUrl } = input;
  const api = new MpApi(apiUrl, accessToken);

  const current = await prisma.cuentaMercadoPago.findUnique({ where: { comercioId } });
  if (current && current.mpUserId !== mpUserId) {
    // Las sucursales y cajas creadas son de la cuenta anterior.
    await prisma.caja.updateMany({ where: { comercioId }, data: { mpPosId: null } });
    await prisma.sucursal.updateMany({ where: { comercioId }, data: { mpStoreId: null } });
  }

  const names: string[] = [];
  const sucursales = await prisma.sucursal.findMany({
    where: { comercioId, isActive: true },
    include: { cajas: { where: { isActive: true } } },
  });
  for (const sucursal of sucursales) {
    let storeId = sucursal.mpStoreId;
    if (!storeId) {
      storeId = await api.createStore(mpUserId, {
        externalId: toExternalId(sucursal.id),
        name: sucursal.name,
        location: TEST_LOCATION,
      });
      await prisma.sucursal.update({ where: { id: sucursal.id }, data: { mpStoreId: storeId } });
    }
    for (const caja of sucursal.cajas) {
      const mpPosId = toExternalId(caja.id);
      if (!caja.mpPosId) {
        await api.createPos({ externalId: mpPosId, storeId, name: caja.name });
        await prisma.caja.update({ where: { id: caja.id }, data: { mpPosId } });
      }
      names.push(`${sucursal.name} · ${caja.name}`);
    }
  }

  const data = {
    mpUserId,
    isTest: true,
    accessToken: secrets.seal(accessToken, comercioId),
    // El token cargado a mano no se renueva.
    refreshToken: null,
    expiresAt: null,
    renewAt: null,
    problem: null,
  };
  await prisma.cuentaMercadoPago.upsert({
    where: { comercioId },
    create: { ...data, comercioId },
    update: data,
  });
  return { cajas: names };
}
