import type { ReactNode } from 'react';

interface Column {
  label: string;
  /** Los números van a la derecha y con tipografía monoespaciada. */
  isNumber?: boolean;
}

interface Row {
  key: string;
  cells: ReactNode[];
}

/** Tabla de los reportes. Si es larga, se desplaza con el encabezado a la vista. */
export function DataTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: Column[];
  rows: Row[];
}) {
  return (
    <div className="max-h-128 scheme-dark overflow-auto rounded-2xl bg-panel">
      <table className="w-full text-left" aria-label={label}>
        <thead className="sticky top-0 bg-tabla text-sm text-bata-suave">
          <tr>
            {columns.map((column) => (
              <th
                key={column.label}
                className={`px-4 py-3 font-medium ${column.isNumber ? 'text-right' : ''}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} className="border-t border-linea">
              {cells.map((cell, index) => (
                <td
                  key={columns[index]?.label}
                  className={`px-4 py-3 ${columns[index]?.isNumber ? 'text-right font-mono whitespace-nowrap' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
