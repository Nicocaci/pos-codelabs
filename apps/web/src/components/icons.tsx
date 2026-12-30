/** Íconos de línea propios, sobre una grilla de 24. Son decorativos: el nombre va en el control. */
const PATHS = {
  inicio: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  reportes: 'M5 20V11M12 20V4M19 20v-6',
  cierres: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  catalogo: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  facturacion: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  mercadoPago: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z',
  configuracion: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  caja: 'M4 11h16v9H4zM7 11V4h10v7M8 15h.01M12 15h.01M16 15h.01',
  mas: 'M4 7h16M4 12h16M4 17h16',
  menu: 'M4 5h16v14H4zM9.5 5v14',
  salir: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9',
  abrir: 'M6 9l6 6 6-6',
  plegar: 'M6 15l6-6 6 6',
  quitar: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  cerrar: 'M6 6l12 12M18 6L6 18',
  buscar: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4',
  aviso: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  codigo: 'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M14 9v6M16.5 9v6',
  borrar: 'M9 5h11v14H9l-6-7zM12 9l5 6M17 9l-5 6',
};
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 text-reactivo ${className}`}
    >
      <path d="M11 4h10M13 4v8L5.5 25a2 2 0 0 0 1.8 3h17.4a2 2 0 0 0 1.8-3L19 12V4" />
      <path d="M13.5 18 11 21l2.5 3M18.5 18 21 21l-2.5 3" />
    </svg>
  );
}
