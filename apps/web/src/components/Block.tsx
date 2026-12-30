import type { ReactNode } from 'react';

/** Anchos de dos bloques en una fila: si no entran, quedan uno abajo del otro. */
export const WIDE = 'flex-[3_1_26rem]';
export const NARROW = 'flex-[2_1_18.75rem]';

/** Bloque de una pantalla del panel, con su título. */
export function Block({
  title,
  link,
  className = '',
  children,
}: {
  title: string;
  link?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex min-w-0 flex-col gap-4.5 rounded-2xl bg-panel p-(--aire-bloque) ${className}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {link}
      </div>
      {children}
    </section>
  );
}
