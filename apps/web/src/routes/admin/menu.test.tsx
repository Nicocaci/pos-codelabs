import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PagoParaResolver, ResumenComprobantes, Rol } from '@codelabs-pos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from '../../test-utils';

const resumen: ResumenComprobantes = {
  pendingCount: 0,
  oldestPendingAt: null,
  rejectedCount: 0,
  problem: null,
};
const pago: PagoParaResolver = {
  id: id(4),
  kind: 'PAGO_SIN_VENTA',
  createdAt: '2026-12-28T12:00:00.000Z',
  amountCents: 135000,
  sucursalName: 'Centro',
  cajaName: 'Caja 1',
  userName: 'Ana',
  ventaNumber: null,
  items: [],
  error: null,
  refundStatus: null,
};
const base: Record<string, Handler> = {
  'POST /auth/refresh': () => auth(owner),
  'GET /facturacion/resumen': () => json(resumen),
  'GET /pagos/para-resolver': () => json([]),
  'GET /rubros': () => json([]),
  'GET /proveedores': () => json([]),
  'GET /cajas': () => json([]),
  'GET /usuarios': () => json([]),
};
const menu = async () => within(await screen.findByRole('complementary', { name: 'Menú' }));
const as = (role: Rol): Handler => {
  return () => auth({ ...owner, user: { ...owner.user, role } });
};

beforeEach(() => localStorage.clear());

describe('Menú lateral', () => {
  it('muestra desplegado el grupo de la pantalla, y al ir a otro despliega ese', async () => {
    mockApi(base);
    renderApp('/admin/rubros');
    const side = await menu();
    const catalogo = side.getByRole('button', { name: 'Catálogo' });
    expect(catalogo).toHaveAttribute('aria-expanded', 'true');
    expect(side.getByRole('link', { name: 'Rubros' })).toHaveAttribute('aria-current', 'page');
    expect(side.queryByRole('link', { name: 'Cajas' })).toBeNull();

    fireEvent.click(side.getByRole('button', { name: 'Configuración' }));
    expect(catalogo).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(side.getByRole('link', { name: 'Cajas' }));
    expect(await screen.findByRole('heading', { name: 'Cajas' })).toBeInTheDocument();
    expect(side.getByRole('link', { name: 'Cajas' })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(side.getByRole('button', { name: 'Configuración' }));
    expect(side.queryByRole('link', { name: 'Cajas' })).toBeNull();
  });

  it('Inicio queda marcado solo en su pantalla, aunque las demás cuelguen de ella', async () => {
    mockApi(base);
    const router = renderApp('/admin/rubros');
    const side = await menu();
    const bar = within(screen.getByRole('navigation', { name: 'Accesos' }));
    for (const nav of [side, bar]) {
      expect(nav.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
    }
    fireEvent.click(side.getByRole('link', { name: 'Inicio' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'));
    for (const nav of [side, bar]) {
      expect(nav.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    }
  });

  it('recuerda que está achicado, y tocar un grupo lo abre con ese grupo desplegado', async () => {
    localStorage.setItem('panel-menu', 'achicado');
    mockApi(base);
    renderApp('/admin/rubros');
    const side = await menu();
    // Los íconos conservan su nombre.
    expect(side.getByRole('link', { name: 'Reportes' })).toHaveAttribute('title', 'Reportes');
    expect(side.getByRole('button', { name: 'Salir' })).toBeInTheDocument();
    expect(side.queryByRole('link', { name: 'Rubros' })).toBeNull();

    fireEvent.click(side.getByRole('button', { name: 'Catálogo' }));
    expect(side.getByRole('link', { name: 'Rubros' })).toBeInTheDocument();
    expect(localStorage.getItem('panel-menu')).toBe('abierto');

    fireEvent.click(side.getByRole('button', { name: 'Achicar el menú' }));
    expect(localStorage.getItem('panel-menu')).toBe('achicado');
  });

  it('funciona aunque el navegador bloquee el almacenamiento', async () => {
    const blocked = () => {
      throw new Error('bloqueado');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    mockApi(base);
    renderApp('/admin/rubros');
    const side = await menu();
    fireEvent.click(side.getByRole('button', { name: 'Achicar el menú' }));
    expect(side.getByRole('button', { name: 'Agrandar el menú' })).toBeInTheDocument();
  });

  it('cuenta lo que hay para revisar; achicado, lo marca con un punto', async () => {
    mockApi({
      ...base,
      'GET /facturacion/resumen': () => json({ ...resumen, rejectedCount: 2 }),
      'GET /pagos/para-resolver': () => json([pago]),
    });
    renderApp('/admin/rubros');
    const side = await menu();
    const facturas = await side.findByRole('img', { name: 'Hay comprobantes sin emitir' });
    expect(facturas).toHaveTextContent('2');
    expect(await side.findByRole('img', { name: /Hay pagos para resolver/ })).toHaveTextContent(
      '1',
    );
    fireEvent.click(side.getByRole('button', { name: 'Achicar el menú' }));
    expect(side.getByRole('img', { name: 'Hay comprobantes sin emitir' })).toBeEmptyDOMElement();
  });

  it('avisa sin número si hay un problema y ninguna rechazada', async () => {
    const problem = { message: 'El certificado está vencido.', isBlocked: true };
    mockApi({ ...base, 'GET /facturacion/resumen': () => json({ ...resumen, problem }) });
    renderApp('/admin/rubros');
    const side = await menu();
    expect(
      await side.findByRole('img', { name: 'Hay comprobantes sin emitir' }),
    ).toBeEmptyDOMElement();
  });

  it.each([
    ['DUENO', true],
    ['ENCARGADO', false],
  ] as const)('%s: ve Comercio = %s', async (role, isVisible) => {
    mockApi({ ...base, 'POST /auth/refresh': as(role) });
    renderApp('/admin/cajas');
    const side = await menu();
    expect(side.getByRole('link', { name: 'Sucursales' })).toBeInTheDocument();
    expect(side.queryByRole('link', { name: 'Comercio' }) !== null).toBe(isVisible);
  });

  it('salir pide confirmación', async () => {
    let logouts = 0;
    mockApi({
      ...base,
      'POST /auth/logout': () => {
        logouts++;
        return new Response(null, { status: 204 });
      },
    });
    const router = renderApp('/admin/rubros');
    const side = await menu();
    fireEvent.click(side.getByRole('button', { name: 'Salir' }));
    fireEvent.click(side.getByRole('button', { name: 'Cancelar' }));
    expect(side.queryByRole('button', { name: 'Sí, salir' })).toBeNull();
    expect(logouts).toBe(0);
    fireEvent.click(side.getByRole('button', { name: 'Salir' }));
    fireEvent.click(side.getByRole('button', { name: 'Sí, salir' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(logouts).toBe(1);
  });
});

describe('Barra inferior', () => {
  it('"Más" abre el resto y se cierra al elegir', async () => {
    mockApi(base);
    renderApp('/admin/rubros');
    const bar = within(await screen.findByRole('navigation', { name: 'Accesos' }));
    expect(bar.getByRole('link', { name: 'Productos' })).toBeInTheDocument();
    fireEvent.click(bar.getByRole('button', { name: 'Más' }));
    const more = within(screen.getByRole('navigation', { name: 'Más opciones' }));
    // Lo que ya está en la barra no se repite.
    expect(more.queryByRole('link', { name: 'Productos' })).toBeNull();
    fireEvent.click(more.getByRole('link', { name: 'Cajas' }));
    expect(await screen.findByRole('heading', { name: 'Cajas' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Más opciones' })).toBeNull();

    fireEvent.click(bar.getByRole('button', { name: 'Más' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: 'Más opciones' })).toBeNull();
  });
});
