import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from '../../test-utils';

const base: Record<string, Handler> = { 'POST /auth/refresh': () => auth(owner) };
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as unknown;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('Listas y formularios del panel', () => {
  it('guarda el comercio desde el botón del encabezado', async () => {
    const sent: unknown[] = [];
    const comercio = { id: id(1), name: 'Kiosco', ticketWidthMm: 80, cashierDiscountPercent: 10 };
    mockApi({
      ...base,
      'GET /comercio': () => json(comercio),
      'PATCH /comercio': (init) => {
        sent.push(bodyOf(init));
        return json({ ...comercio, cashierDiscountPercent: 7.5 });
      },
    });
    renderApp('/admin/comercio');
    const discount = await screen.findByLabelText(/^Descuento máximo de un cajero/);
    fireEvent.change(discount, { target: { value: '7,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Guardado')).toBeInTheDocument();
    expect(sent).toEqual([{ name: 'Kiosco', ticketWidthMm: 80, cashierDiscountPercent: 7.5 }]);

    fireEvent.change(discount, { target: { value: '8' } });
    await waitFor(() => expect(screen.queryByText('Guardado')).toBeNull());
  });

  it('edita un rubro en el lugar de su fila y muestra los desactivados', async () => {
    const sent: unknown[] = [];
    let rubros = [
      { id: id(3), name: 'Bebidas', isActive: true },
      { id: id(4), name: 'Varios', isActive: false },
    ];
    mockApi({
      ...base,
      'GET /rubros': () => json(rubros),
      [`PATCH /rubros/${id(3)}`]: (init) => {
        sent.push(bodyOf(init));
        rubros = rubros.map((rubro) =>
          rubro.id === id(3) ? { ...rubro, name: 'Gaseosas' } : rubro,
        );
        return json(rubros[0]);
      },
    });
    renderApp('/admin/rubros');
    expect(await screen.findByText('2 rubros · 1 desactivado')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Rubros' });
    expect(within(table).getByRole('row', { name: /Varios.*Desactivado/ })).toBeInTheDocument();

    const row = within(table).getByRole('row', { name: /Bebidas/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Editar' }));
    fireEvent.change(within(table).getByLabelText('Nombre'), { target: { value: 'Gaseosas' } });
    fireEvent.click(within(table).getByRole('button', { name: 'Guardar' }));
    expect(await within(table).findByText('Gaseosas')).toBeInTheDocument();
    expect(sent).toEqual([{ name: 'Gaseosas' }]);
  });
});
