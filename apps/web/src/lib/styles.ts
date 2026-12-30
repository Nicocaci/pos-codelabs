export const buttonVariants = {
  primary: 'bg-reactivo font-bold text-tinta enabled:hover:brightness-110',
  secondary: 'border border-probeta font-semibold text-bata enabled:hover:bg-panel-alto',
  ghost: 'font-semibold text-bata-menu enabled:hover:bg-panel-alto',
  warning: 'border border-alerta-borde font-semibold text-alerta enabled:hover:bg-alerta-fondo',
};
const linkVariants = {
  primary: 'bg-reactivo font-bold text-tinta hover:brightness-110',
  secondary: 'border border-probeta font-semibold text-bata hover:bg-panel-alto',
  ghost: 'font-semibold text-bata-menu hover:bg-panel-alto',
};
export type LinkVariant = keyof typeof linkVariants;

export const buttonSize = 'min-h-(--alto-control) rounded-control px-4.5 transition';

/** Aspecto de botón para lo que no es un `button`: un enlace, una descarga o elegir un archivo. */
export const linkButtonStyles = (variant: LinkVariant = 'primary') =>
  `inline-flex items-center justify-center gap-2.5 ${buttonSize} ${linkVariants[variant]}`;

/** Enlace dentro de un texto o al pie de un bloque, con zona táctil completa. */
export const textLinkStyles =
  'inline-flex min-h-11 items-center text-reactivo underline underline-offset-2 hover:text-exito-texto';

export const textareaStyles =
  'w-full rounded-control border border-probeta bg-tinta p-3 font-mono text-xs outline-none scheme-dark focus:border-reactivo';
