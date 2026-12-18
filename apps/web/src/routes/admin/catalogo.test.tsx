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
    expect(await screen.findByText('No hay productos para mostrar.')).toBeInTheDocument();
    type('Buscar', 'coca');
    expect(await screen.findByRole('link', { name: /Coca/ })).toBeInTheDocument();
    expect(screen.getByText('-2,5')).toBeInTheDocument();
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

    const code = await screen.findByLabelText('Agregar código de barras');
    fireEvent.change(code, { target: { value: '222' } });
    // fireEvent devuelve false si se evitó la acción del navegador (enviar el formulario).
    expect(fireEvent.keyDown(code, { key: 'Enter' })).toBe(false);
    expect(screen.getByRole('button', { name: 'Quitar el código 222' })).toBeInTheDocument();
    expect(sent).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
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
