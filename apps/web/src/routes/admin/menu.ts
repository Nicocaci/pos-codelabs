import type { Rol } from '@codelabs-pos/shared';
import type { IconName } from '../../components/icons';
import { useResumenFacturas } from '../../lib/facturacion';
import { usePagosParaResolver } from '../../lib/pagos';

export interface MenuLink {
  to: string;
  label: string;
  icon: IconName;
  notice?: 'facturacion' | 'mercadoPago';
}
interface GroupLink {
  to: string;
  label: string;
  isOwnerOnly?: boolean;
}
export interface MenuGroup {
  label: string;
  icon: IconName;
  items: GroupLink[];
}

export const INICIO: MenuLink = { to: '/admin', label: 'Inicio', icon: 'inicio' };
export const REPORTES: MenuLink = { to: '/admin/reportes', label: 'Reportes', icon: 'reportes' };

const ENTRIES: (MenuLink | MenuGroup)[] = [
  INICIO,
  REPORTES,
  { to: '/admin/cierres', label: 'Cierres de caja', icon: 'cierres' },
  {
    label: 'Catálogo',
    icon: 'catalogo',
    items: [
      { to: '/admin/productos', label: 'Productos' },
      { to: '/admin/aumentos', label: 'Aumentos' },
      { to: '/admin/importar', label: 'Importar' },
      { to: '/admin/rubros', label: 'Rubros' },
      { to: '/admin/proveedores', label: 'Proveedores' },
    ],
  },
  { to: '/admin/facturacion', label: 'Facturación', icon: 'facturacion', notice: 'facturacion' },
  { to: '/admin/mercado-pago', label: 'Mercado Pago', icon: 'mercadoPago', notice: 'mercadoPago' },
  {
    label: 'Configuración',
    icon: 'configuracion',
    items: [
      { to: '/admin/comercio', label: 'Comercio', isOwnerOnly: true },
      { to: '/admin/sucursales', label: 'Sucursales' },
      { to: '/admin/cajas', label: 'Cajas' },
      { to: '/admin/empleados', label: 'Empleados' },
    ],
  },
];

export const isGroup = (entry: MenuLink | MenuGroup): entry is MenuGroup => 'items' in entry;

/** Lo que ve cada rol. */
export const menuFor = (role: Rol) =>
  ENTRIES.map((entry) =>
    isGroup(entry)
      ? { ...entry, items: entry.items.filter((item) => !item.isOwnerOnly || role === 'DUENO') }
      : entry,
  );

/** La pantalla o alguna de sus subpantallas. Todas cuelgan de Inicio, que solo vale exacta. */
export const isCurrent = (to: string, pathname: string) =>
  pathname === to || (to !== INICIO.to && pathname.startsWith(`${to}/`));

export interface Notice {
  label: string;
  /** null: hay algo para revisar, pero no es una cantidad. */
  count: number | null;
}

/** Avisos del menú: comprobantes que no salen y pagos que necesitan una decisión. */
export function useNotices(): Record<NonNullable<MenuLink['notice']>, Notice | null> {
  const facturas = useResumenFacturas().data;
  const rejected = facturas?.rejectedCount ?? 0;
  const pagos = usePagosParaResolver().data?.length ?? 0;
  return {
    facturacion:
      facturas?.problem || rejected > 0
        ? { label: 'Hay comprobantes sin emitir', count: rejected || null }
        : null,
    mercadoPago: pagos > 0 ? { label: 'Hay pagos para resolver', count: pagos } : null,
  };
}
