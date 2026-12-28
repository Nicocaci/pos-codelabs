import type { CSSProperties } from 'react';
import { create } from 'qrcode';

/** Código QR en negro sobre blanco, con el margen que necesitan los lectores. */
export function QrCode({
  text,
  label,
  className,
  style,
}: {
  text: string;
  label: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { modules } = create(text, { errorCorrectionLevel: 'M' });
  const { size } = modules;
  const path = Array.from({ length: size * size }, (_, index) =>
    modules.data[index] ? `M${index % size} ${Math.floor(index / size)}h1v1h-1z` : '',
  ).join('');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      shapeRendering="crispEdges"
      className={className}
      style={style}
    >
      <path d={path} fill="black" />
    </svg>
  );
}
