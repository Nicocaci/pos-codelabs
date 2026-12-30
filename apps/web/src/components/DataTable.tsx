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

/** La primera celda ocupa toda la fila; las demás llevan el nombre de su columna arriba. */
const STACKED_CELL =
  'max-sm:py-1.5 max-sm:first:col-span-2 max-sm:first:text-base max-sm:first:font-semibold max-sm:not-first:pl-0 max-sm:not-first:text-left max-sm:not-first:before:block max-sm:not-first:before:font-sans max-sm:not-first:before:text-bata-suave max-sm:not-first:before:content-[attr(data-columna)]';

/** Tabla dentro de un bloque. Si es larga, se desplaza con el encabezado a la vista. */
export function DataTable({
  label,
  columns,
  rows,
  isStacked = false,
}: {
  label: string;
  columns: Column[];
  rows: Row[];
  /** En el celular cada fila se arma como una ficha: para tablas con muchas columnas. */
  isStacked?: boolean;
}) {
  // Al cambiar cómo se dibuja la tabla, el navegador deja de anunciarla como tal: los roles la conservan.
  const role = (name: string) => (isStacked ? name : undefined);
  return (
    <div className="-mt-2 max-h-128 scheme-dark overflow-auto">
      <table
        role={role('table')}
        className={`w-full text-left max-sm:text-sm ${isStacked ? 'max-sm:block' : ''}`}
        aria-label={label}
      >
        <thead
          role={role('rowgroup')}
          className={`text-sm text-bata-suave ${isStacked ? 'max-sm:sr-only sm:sticky sm:top-0 sm:bg-panel' : 'sticky top-0 bg-panel'}`}
        >
          <tr role={role('row')}>
            {columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                role={role('columnheader')}
                className={`py-2 font-medium not-first:pl-4 ${column.isNumber ? 'text-right' : ''} ${column.isChart ? 'w-1/2' : ''}`}
              >
                {column.isChart ? <span className="sr-only">{column.label}</span> : column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role={role('rowgroup')} className={isStacked ? 'max-sm:block' : ''}>
          {rows.map(({ key, cells }) => (
            <tr
              key={key}
              role={role('row')}
              className={`border-t border-linea ${isStacked ? 'max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-5 max-sm:py-2 max-sm:first:border-t-0' : ''}`}
            >
              {cells.map((cell, index) => (
                <td
                  key={columns[index]?.label}
                  role={role('cell')}
                  data-columna={columns[index]?.label}
                  className={`py-2.75 not-first:pl-4 ${columns[index]?.isNumber ? 'text-right font-mono whitespace-nowrap' : ''} ${isStacked ? STACKED_CELL : ''}`}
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
