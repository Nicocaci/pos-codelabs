import type { ComponentProps, ReactNode } from 'react';

const buttonStyles = {
  primary: 'bg-reactivo text-tinta hover:brightness-110',
  secondary: 'bg-probeta text-bata hover:brightness-125',
  warning: 'bg-alerta text-tinta hover:brightness-110',
};

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type={type}
      className={`min-h-12 rounded-xl px-5 font-semibold transition disabled:opacity-60 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

const controlStyles =
  'min-h-12 w-full rounded-xl border border-probeta bg-tinta px-4 text-bata outline-none focus:border-reactivo';

export function Field({ label, hint, ...props }: ComponentProps<'input'> & FieldLabel) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-bata/80">{label}</span>
      <input className={controlStyles} {...props} />
      {hint && <span className="mt-1 block text-xs text-bata/60">{hint}</span>}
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
      <span className="mb-1 block text-sm text-bata/80">{label}</span>
      <select className={controlStyles} {...props} />
    </label>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl bg-probeta/40 p-5 ring-1 ring-probeta">{children}</div>;
}

export function ErrorText({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-alerta">
      {error.message}
    </p>
  );
}
