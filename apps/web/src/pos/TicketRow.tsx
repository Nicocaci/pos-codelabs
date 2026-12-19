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
    <p className={`flex justify-between gap-2 ${strong ? 'text-[1.3em] font-bold' : ''}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{formatARS(cents)}</span>
    </p>
  );
}
