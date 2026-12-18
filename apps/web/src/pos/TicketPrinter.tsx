import { useEffect, useRef, type ReactNode } from 'react';
import { formatARS, formatQuantity, MEDIO_PAGO_NAMES, type Venta } from '@codelabs-pos/shared';
import { createPortal } from 'react-dom';
import { formatDate } from '../lib/forms';

export function TicketRow({
  label,
  cents,
  strong,
}: {
  label: string;
  cents: number;
  strong?: boolean;
}) {
  return (
    <p className={`flex justify-between gap-2 ${strong ? 'text-[1.3em] font-bold' : ''}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{formatARS(cents)}</span>
    </p>
  );
}

export function Ticket({ venta }: { venta: Venta }) {
  return (
    <>
      <header className="text-center">
        <p className="text-[1.3em] font-bold">{venta.comercioName}</p>
        <p>{venta.sucursalAddress ?? venta.sucursalName}</p>
      </header>
      <p className="mt-2">
        Venta N.º {venta.number} · {formatDate(venta.createdAt)}
      </p>
      <p>Atendió: {venta.userName}</p>
      {venta.voided && <p className="text-center text-[1.3em] font-bold">ANULADA</p>}
      <ul className="my-2 space-y-1 border-y border-dashed border-black py-2">
        {venta.items.map((item, index) => (
          <li key={index}>
            <p>{item.name}</p>
            <TicketRow
              label={`${formatQuantity(item.quantity)} x ${formatARS(item.unitPriceCents)}`}
              cents={item.totalCents + item.discountCents}
            />
            {item.discountCents > 0 && <TicketRow label="Descuento" cents={-item.discountCents} />}
          </li>
        ))}
      </ul>
      {venta.discountCents > 0 && (
        <>
          <TicketRow label="Subtotal" cents={venta.subtotalCents} />
          <TicketRow label="Descuento" cents={-venta.discountCents} />
        </>
      )}
      <TicketRow label="TOTAL" cents={venta.totalCents} strong />
      {venta.payments.map(({ method, receivedCents }) => (
        <TicketRow key={method} label={MEDIO_PAGO_NAMES[method]} cents={receivedCents} />
      ))}
      {venta.changeCents > 0 && <TicketRow label="Vuelto" cents={venta.changeCents} />}
      <footer className="mt-3 text-center">
        <p>¡Gracias por tu compra!</p>
        <p>No válido como factura</p>
      </footer>
    </>
  );
}

const MM_PER_PX = 25.4 / 96;

/** Imprime el ticket apenas se monta. Al terminar avisa para que se lo quite de la página. */
export function TicketPrinter({
  children,
  widthMm,
  onDone,
}: {
  children: ReactNode;
  widthMm: number;
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hasPrinted = useRef(false);
  useEffect(() => {
    if (hasPrinted.current || !ref.current) return;
    hasPrinted.current = true;
    // El largo depende del contenido: sin esto el navegador cortaría en hojas.
    const heightMm = Math.ceil(ref.current.offsetHeight * MM_PER_PX) + 5;
    const style = document.createElement('style');
    style.textContent = `@page { size: ${widthMm}mm ${Math.max(heightMm, widthMm)}mm; margin: 0; }`;
    document.head.append(style);
    window.print();
    style.remove();
    onDone();
  }, [widthMm, onDone]);

  return createPortal(
    <div
      ref={ref}
      className="ticket"
      // Las impresoras térmicas no llegan a los bordes del papel.
      style={{ width: `${widthMm}mm`, padding: widthMm === 58 ? '2mm 5mm' : '2mm 4mm' }}
    >
      {children}
    </div>,
    document.body,
  );
}
