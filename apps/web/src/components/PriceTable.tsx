import { formatARS } from '@codelabs-pos/shared';

export interface PriceRow {
  key: string | number;
  name: string;
  oldPriceCents: number | null;
  newPriceCents: number;
  note?: string;
}

/** Vista previa de precios: antes y después. */
export function PriceTable({ rows, total }: { rows: PriceRow[]; total: number }) {
  return (
    <div className="space-y-2">
      <div className="max-h-96 overflow-auto rounded-xl ring-1 ring-probeta">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-probeta">
            <tr>
              <th className="px-4 py-2">Producto</th>
              <th className="px-4 py-2 text-right">Antes</th>
              <th className="px-4 py-2 text-right">Después</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-probeta/60">
                <td className="px-4 py-2">
                  {row.name}
                  {row.note && <span className="text-bata/60"> · {row.note}</span>}
                </td>
                <td className="px-4 py-2 text-right font-mono whitespace-nowrap text-bata/70">
                  {row.oldPriceCents === null ? '—' : formatARS(row.oldPriceCents)}
                </td>
                <td className="px-4 py-2 text-right font-mono whitespace-nowrap">
                  {formatARS(row.newPriceCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < total && (
        <p className="text-sm text-bata/70">
          Se muestran los primeros {rows.length} de {total}.
        </p>
      )}
    </div>
  );
}
