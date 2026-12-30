import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** Encabezado de una pantalla del panel. Las acciones van como contenido, a la derecha. */
export function PageHeader({
  title,
  detail,
  back,
  children,
}: {
  title: string;
  detail?: ReactNode;
  back?: { to: string; label: string };
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link
            to={back.to}
            className="-mt-2.5 -mb-1 inline-flex min-h-11 items-center text-bata-suave hover:text-reactivo"
          >
            {back.label}
          </Link>
        )}
        <h1 className="text-titulo leading-tight font-bold tracking-[-0.01em] wrap-break-word">
          {title}
        </h1>
        {detail && <p className="mt-1 text-bata-suave">{detail}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </header>
  );
}
