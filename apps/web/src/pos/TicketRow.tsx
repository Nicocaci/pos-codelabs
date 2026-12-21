import { formatARS } from '@codelabs-pos/shared';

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
    // En 58 mm, si no entran juntos, el importe baja entero a la línea siguiente.
    <p
      className={`flex flex-wrap justify-between gap-x-2 ${strong ? 'text-[1.3em] font-bold' : ''}`}
    >
      <span className="wrap-break-word">{label}</span>
      <span className="ml-auto whitespace-nowrap">{formatARS(cents)}</span>
    </p>
  );
}
