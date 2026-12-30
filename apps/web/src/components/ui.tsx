import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonSize, buttonVariants, linkButtonStyles, type LinkVariant } from '../lib/styles';
import { Icon } from './icons';

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof buttonVariants }) {
  return (
    <button
      type={type}
      className={`${buttonSize} disabled:opacity-60 ${buttonVariants[variant]} ${className}`}
      {...props}
    />
  );
}

/** Enlace con aspecto de botón. */
export function LinkButton({
  variant,
  className = '',
  ...props
}: ComponentProps<typeof Link> & { variant?: LinkVariant; className?: string }) {
  return <Link className={`${linkButtonStyles(variant)} ${className}`} {...props} />;
}

const controlStyles = (background = 'bg-tinta') =>
  `min-h-(--alto-control) w-full rounded-control border border-probeta ${background} px-3.5 text-base text-bata outline-none scheme-dark focus:border-reactivo`;

interface FieldLabel {
  label: string;
  hint?: string;
}

export function Field({
  label,
  hint,
  className = '',
  ...props
}: ComponentProps<'input'> & FieldLabel) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-bata-media">{label}</span>
      <input className={`${controlStyles()} ${className}`} {...props} />
      {hint && <span className="mt-1 block text-xs text-bata-suave">{hint}</span>}
    </label>
  );
}

/** Buscador de una lista: el ícono y el texto de ejemplo alcanzan para reconocerlo. */
export function SearchField({
  label,
  className = '',
  ...props
}: ComponentProps<'input'> & { label: string }) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <Icon
        name="buscar"
        className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-bata-suave"
      />
      <input
        type="search"
        className={`${controlStyles('bg-menu')} pl-10.5 placeholder:text-bata-suave`}
        {...props}
      />
    </label>
  );
}

/** Sin nombre a la vista solo si las opciones ya dicen de qué se trata ("Todos los rubros"). */
export function SelectField({
  label,
  isLabelHidden = false,
  className = '',
  ...props
}: ComponentProps<'select'> & { label: string; isLabelHidden?: boolean }) {
  return (
    <label className={`block ${className}`}>
      <span className={isLabelHidden ? 'sr-only' : 'mb-1.5 block text-sm text-bata-media'}>
        {label}
      </span>
      <select className={controlStyles(isLabelHidden ? 'bg-menu' : undefined)} {...props} />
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

const badgeStyles = {
  success: 'bg-exito text-exito-texto',
  neutral: 'bg-neutro text-bata-media',
  warning: 'bg-alerta-fondo text-alerta',
};

/** Estado corto de una fila: "Abierta", "Desactivado", "Rechazado". */
export function Badge({ tone, children }: { tone: keyof typeof badgeStyles; children: ReactNode }) {
  return (
    <span
      className={`inline-block rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap ${badgeStyles[tone]}`}
    >
      {children}
    </span>
  );
}

/** Aviso dentro de una pantalla. Con `isAlert` se anuncia apenas aparece. */
export function Warning({ isAlert = false, children }: { isAlert?: boolean; children: ReactNode }) {
  return (
    <div
      role={isAlert ? 'alert' : undefined}
      className="flex gap-3 rounded-xl bg-aviso px-4 py-3 text-aviso-texto"
    >
      <Icon name="aviso" className="mt-0.5 size-5 text-alerta" />
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  );
}

/** Una de varias opciones: medio de pago, tipo de movimiento, caja. */
export function ChoiceButton({
  isActive,
  className = '',
  ...props
}: ComponentProps<'button'> & { isActive: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      className={`min-h-(--alto-control) rounded-control border-2 px-1 font-semibold transition disabled:opacity-60 ${isActive ? 'border-reactivo bg-exito text-bata' : 'border-transparent bg-neutro text-bata-menu enabled:hover:bg-probeta'} ${className}`}
      {...props}
    />
  );
}

/** Tecla de un atajo. Es una ayuda visual: el control la informa con `aria-keyshortcuts`. */
export function Kbd({
  className = 'bg-tinta text-bata-media',
  children,
}: {
  className?: string;
  children: string;
}) {
  return (
    <kbd
      aria-hidden
      className={`rounded-md px-1.5 py-0.5 font-mono text-xs max-md:hidden ${className}`}
    >
      {children}
    </kbd>
  );
}
