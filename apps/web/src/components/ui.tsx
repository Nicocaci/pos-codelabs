import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';

const buttonStyles = {
  primary: 'bg-reactivo font-bold text-tinta enabled:hover:brightness-110',
  secondary: 'border border-probeta font-semibold text-bata enabled:hover:bg-panel-alto',
  warning: 'border border-alerta-borde font-semibold text-alerta enabled:hover:bg-alerta-fondo',
};
const linkStyles = {
  primary: 'bg-reactivo font-bold text-tinta hover:brightness-110',
  secondary: 'border border-probeta font-semibold text-bata hover:bg-panel-alto',
};
const controlSize = 'min-h-(--alto-control) rounded-control px-4.5 transition';

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type={type}
      className={`${controlSize} disabled:opacity-60 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

/** Enlace con aspecto de botón. */
export function LinkButton({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof linkStyles; className?: string }) {
  return (
    <Link
      className={`inline-flex items-center justify-center gap-2.5 ${controlSize} ${linkStyles[variant]} ${className}`}
      {...props}
    />
  );
}

const controlStyles =
  'min-h-(--alto-control) w-full rounded-control border border-probeta bg-tinta px-3.5 text-base text-bata outline-none scheme-dark focus:border-reactivo';

export function Field({ label, hint, ...props }: ComponentProps<'input'> & FieldLabel) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-bata-media">{label}</span>
      <input className={controlStyles} {...props} />
      {hint && <span className="mt-1 block text-xs text-bata-suave">{hint}</span>}
    </label>
  );
}

interface FieldLabel {
  label: string;
  hint?: string;
}

export function SelectField({ label, ...props }: ComponentProps<'select'> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-bata-media">{label}</span>
      <select className={controlStyles} {...props} />
    </label>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl bg-panel p-(--aire-bloque)">{children}</div>;
}

export function ErrorText({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-alerta">
      {error.message}
    </p>
  );
}
