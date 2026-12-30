import type { ReactNode } from 'react';

interface Column {
  label: string;
  /** Los números van a la derecha y con tipografía monoespaciada. */
  isNumber?: boolean;
  /** Barras: ocupan el ancho que sobra, y el nombre queda solo para lectores de pantalla. */
  isChart?: boolean;
}

interface Row {
  key: string;
  cells: ReactNode[];
}

/** Tabla dentro de un bloque. Si es larga, se desplaza con el encabezado a la vista. */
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
    <div className="-mt-2 max-h-128 scheme-dark overflow-auto">
      <table className="w-full text-left max-sm:text-sm" aria-label={label}>
        <thead className="sticky top-0 bg-panel text-sm text-bata-suave">
          <tr>
            {columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                className={`py-2 font-medium not-first:pl-4 ${column.isNumber ? 'text-right' : ''} ${column.isChart ? 'w-1/2' : ''}`}
              >
                {column.isChart ? <span className="sr-only">{column.label}</span> : column.label}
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
                  className={`py-2.75 not-first:pl-4 ${columns[index]?.isNumber ? 'text-right font-mono whitespace-nowrap' : ''}`}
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
