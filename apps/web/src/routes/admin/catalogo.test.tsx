import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Producto } from '@codelabs-pos/shared';
import { describe, expect, it } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp } from '../../test-utils';

const coca: Producto = {
  id: id(5),
  name: 'Coca',
  priceCents: 100000,
  codes: ['111'],
  stock: '-2.5',
  rubro: null,
  proveedor: null,
  costCents: null,
  ivaRate: 2100,
  isActive: true,
};
const base = {
  'POST /auth/refresh': () => auth(owner),
  'GET /rubros': () => json([{ id: id(6), name: 'Bebidas', isActive: true }]),
  'GET /proveedores': () => json([]),
};
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as unknown;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Catálogo en el panel', () => {
  it('busca productos y muestra precio y stock', async () => {
    mockApi({
      ...base,
      'GET /productos?estado=activos&page=1': () => json({ items: [], total: 0, pageSize: 50 }),
      'GET /productos?q=coca&estado=activos&page=1': () =>
        json({ items: [coca], total: 1, pageSize: 50 }),
    });
    renderApp('/admin/productos');
    expect(await screen.findByText(/^No hay productos activos\./)).toBeInTheDocument();
    expect(screen.getByText('0 activos')).toBeInTheDocument();
    type('Buscar', 'coca');
    expect(await screen.findByRole('link', { name: /Coca/ })).toBeInTheDocument();
    expect(screen.getByText('1 activo con estos filtros')).toBeInTheDocument();
    expect(screen.getByText('-2,5')).toBeInTheDocument();
  });

  it('si nada coincide con la búsqueda, deja quitar los filtros', async () => {
    mockApi({
      ...base,
      'GET /productos?estado=activos&page=1': () => json({ items: [coca], total: 1, pageSize: 50 }),
      'GET /productos?q=zzz&estado=activos&page=1': () =>
        json({ items: [], total: 0, pageSize: 50 }),
    });
    renderApp('/admin/productos');
    await screen.findByRole('link', { name: /Coca/ });
    type('Buscar', 'zzz');
    expect(await screen.findByText('No hay productos para mostrar.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar los filtros' }));
    expect(await screen.findByRole('link', { name: /Coca/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar')).toHaveValue('');
  });

  it('si no se pudo cargar la lista, deja reintentar sin recargar la página', async () => {
    let isDown = true;
    mockApi({
      ...base,
      'GET /productos?estado=activos&page=1': () =>
        isDown ? json({}, 500) : json({ items: [coca], total: 1, pageSize: 50 }),
    });
    renderApp('/admin/productos');
    expect(
      await screen.findByText('Algo salió mal. Probá de nuevo en un momento.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^No hay productos/)).toBeNull();
    isDown = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('link', { name: /Coca/ })).toBeInTheDocument();
    expect(screen.queryByText('Algo salió mal. Probá de nuevo en un momento.')).toBeNull();
  });

  it('pagina de a 50 y dice qué parte de la lista se ve', async () => {
    mockApi({
      ...base,
      'GET /productos?estado=activos&page=1': () =>
        json({ items: [coca], total: 51, pageSize: 50 }),
      'GET /productos?estado=activos&page=2': () =>
        json({ items: [{ ...coca, name: 'Zumo' }], total: 51, pageSize: 50 }),
    });
    renderApp('/admin/productos');
    expect(await screen.findByText('1 a 50 de 51')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('link', { name: /Zumo/ })).toBeInTheDocument();
    expect(screen.getByText('51 a 51 de 51')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('ajusta el stock de la sucursal elegida y muestra movimientos e historial', async () => {
    const sent: unknown[] = [];
    const norte = id(4);
    mockApi({
      ...base,
      [`GET /productos/${coca.id}`]: () => json(coca),
      [`GET /productos/${coca.id}/stock`]: () =>
        json({
          sucursales: [
            { sucursalId: owner.sucursal.id, sucursalName: 'Centro', quantity: '58' },
            { sucursalId: norte, sucursalName: 'Norte', quantity: '-3' },
          ],
          movements: [
            {
              id: id(7),
              type: 'AJUSTE',
              delta: '-2',
              balance: '58',
              reason: 'Rotura',
              userName: 'Carla',
              sucursalName: 'Centro',
              createdAt: '2026-12-28T12:00:00.000Z',
            },
          ],
        }),
      [`GET /productos/${coca.id}/precios`]: () =>
        json([
          {
            id: id(8),
            oldPriceCents: 90000,
            newPriceCents: 100000,
            origin: 'AUMENTO',
            userName: 'Ana',
            createdAt: '2026-12-22T12:00:00.000Z',
          },
        ]),
      [`POST /productos/${coca.id}/stock`]: (init) => {
        sent.push(bodyOf(init));
        return new Response(null, { status: 204 });
      },
    });
    renderApp(`/admin/productos/${coca.id}`);

    const centro = await screen.findByRole('region', { name: 'Stock en Centro' });
    expect(centro).toHaveTextContent('58');
    expect(screen.getByLabelText('Stock en otras sucursales')).toHaveTextContent('Norte-3');
    expect(centro).toHaveTextContent(/Rotura.*Carla · Centro-2Quedó en 58/);
    const history = await screen.findByRole('table', { name: 'Historial de precios' });
    expect(history).toHaveTextContent(/Aumento.*Ana\$ 1\.000,00Antes \$ 900,00/);

    type('Sucursal', norte);
    expect(screen.getByRole('region', { name: 'Stock en Norte' })).toBeInTheDocument();
    type('Ajuste', 'CONTAR');
    fireEvent.change(screen.getByLabelText(/^Cantidad/), { target: { value: '12' } });
    type('Motivo', 'Conteo');
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar el stock' }));
    await waitFor(() => expect(screen.getByLabelText('Motivo')).toHaveValue(''));
    expect(sent).toEqual([{ sucursalId: norte, mode: 'CONTAR', quantity: '12', reason: 'Conteo' }]);
    // Lo elegido sigue igual a la vista: el próximo ajuste no va a otra sucursal.
    expect(screen.getByLabelText('Sucursal')).toHaveValue(norte);
    expect(screen.getByLabelText('Ajuste')).toHaveValue('CONTAR');
  });

  it('el lector suma el código sin guardar, y al editar viaja solo lo que cambió', async () => {
    const sent: unknown[] = [];
    mockApi({
      ...base,
      [`GET /productos/${coca.id}`]: () => json(coca),
      [`GET /productos/${coca.id}/stock`]: () => json({ sucursales: [], movements: [] }),
      [`GET /productos/${coca.id}/precios`]: () => json([]),
      [`PATCH /productos/${coca.id}`]: (init) => {
        sent.push(bodyOf(init));
        return json({ ...coca, codes: ['111', '222'] });
      },
    });
    renderApp(`/admin/productos/${coca.id}`);

    const code = await screen.findByLabelText('Agregar otro código');
    fireEvent.change(code, { target: { value: '222' } });
    // fireEvent devuelve false si se evitó la acción del navegador (enviar el formulario).
    expect(fireEvent.keyDown(code, { key: 'Enter' })).toBe(false);
    expect(screen.getByRole('button', { name: 'Quitar el código 222' })).toBeInTheDocument();
    expect(sent).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Guardado')).toBeInTheDocument();
    expect(sent).toEqual([{ codes: ['111', '222'] }]);
  });

  it('un precio mal escrito se avisa sin llamar a la api', async () => {
    mockApi(base);
    renderApp('/admin/productos/nuevo');
    await screen.findByLabelText('Nombre');
    type('Nombre', 'Agua');
    type('Precio de venta', 'mil');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Precio: ingresá un importe válido');
  });

  it('cambiar el porcentaje descarta la vista previa, y se aplica la que se vio', async () => {
    const applied: unknown[] = [];
    const result = {
      catalogVersion: 7,
      total: 1,
      items: [{ id: coca.id, name: 'Coca', oldPriceCents: 100000, newPriceCents: 87500 }],
    };
    mockApi({
      ...base,
      'POST /productos/aumentos/vista-previa': () => json(result),
      'POST /productos/aumentos': (init) => {
        applied.push(bodyOf(init));
        return json(result);
      },
    });
    renderApp('/admin/aumentos');
    await screen.findByRole('option', { name: 'Bebidas' });
    const preview = screen.getByRole('button', { name: 'Ver cómo quedan los precios' });
    await waitFor(() => expect(preview).toBeEnabled());

    type('Porcentaje', '10');
    fireEvent.click(preview);
    expect(await screen.findByRole('button', { name: 'Aplicar a 1 producto' })).toBeInTheDocument();
    type('Porcentaje', '12,5');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Aplicar a 1 producto' })).toBeNull(),
    );

    type('Cambio', 'down');
    type('Rubro', id(6));
    fireEvent.click(preview);
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar a 1 producto' }));
    expect(await screen.findByRole('status')).toHaveTextContent('1 producto');
    expect(applied).toEqual([
      { percent: -12.5, rubroId: id(6), proveedorId: null, roundToCents: null, catalogVersion: 7 },
    ]);
  });
});
