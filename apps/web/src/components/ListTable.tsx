import { createContext, useContext, type ReactNode } from 'react';

const ColumnCount = createContext(1);

interface Column {
  label: string;
  isNumber?: boolean;
  /** El nombre queda solo para lectores de pantalla: los botones se explican solos. */
  isActions?: boolean;
}

/** Lista de una pantalla del panel. Si no entra como tabla, cada fila pasa a ser una ficha. */
export function ListTable({
  label,
  columns,
  children,
}: {
  label: string;
  columns: Column[];
  children: ReactNode;
}) {
  return (
    <ColumnCount value={columns.length}>
      <div className="@container relative overflow-x-auto rounded-2xl bg-panel">
        <table className="w-full text-left @max-[40rem]:block" aria-label={label}>
          <thead className="bg-tabla text-sm text-bata-suave @max-[40rem]:sr-only">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.label}
                  scope="col"
                  className={`px-4 @max-[48rem]:px-3 py-2.75 font-medium ${column.isNumber ? 'text-right' : ''}`}
                >
                  {column.isActions ? (
                    <span className="sr-only">{column.label}</span>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="@max-[40rem]:block">{children}</tbody>
        </table>
      </div>
    </ColumnCount>
  );
}

/** `below` ocupa todo el ancho debajo de la fila: un error o algo para corregir. */
export function ListRow({ children, below }: { children: ReactNode; below?: ReactNode }) {
  const columns = useContext(ColumnCount);
  return (
    <>
      <tr className="border-t border-linea first:border-t-0 @max-[40rem]:flex @max-[40rem]:flex-col @max-[40rem]:gap-1.5 @max-[40rem]:p-4">
        {children}
      </tr>
      {below && (
        <tr className="@max-[40rem]:block">
          <td colSpan={columns} className="px-4 @max-[48rem]:px-3 pb-4 @max-[40rem]:block">
            {below}
          </td>
        </tr>
      )}
    </>
  );
}

/** Formulario en el lugar de la fila que se está editando. */
export function ListFormRow({ children }: { children: ReactNode }) {
  const columns = useContext(ColumnCount);
  return (
    <tr className="border-t border-linea bg-panel-alto first:border-t-0 @max-[40rem]:block">
      <td colSpan={columns} className="p-4 @max-[40rem]:block">
        {children}
      </td>
    </tr>
  );
}

export function ListName({ children }: { children: ReactNode }) {
  return (
    <th
      scope="row"
      className="px-4 @max-[48rem]:px-3 py-2.5 font-semibold wrap-break-word @max-[40rem]:p-0"
    >
      {children}
    </th>
  );
}

/** `label` se ve solo en la ficha, donde no hay encabezado de columna. */
export function ListCell({
  label,
  isNumber,
  children,
}: {
  label: string;
  isNumber?: boolean;
  children: ReactNode;
}) {
  return (
    <td
      data-label={label}
      className={`px-4 @max-[48rem]:px-3 py-2.5 @max-[40rem]:flex @max-[40rem]:justify-between @max-[40rem]:gap-4 @max-[40rem]:p-0 @max-[40rem]:before:text-bata-suave @max-[40rem]:before:content-[attr(data-label)] ${isNumber ? 'text-right font-mono whitespace-nowrap @max-[40rem]:before:font-sans' : ''}`}
    >
      <div className="@max-[40rem]:min-w-0 @max-[40rem]:text-right">{children}</div>
    </td>
  );
}

/** `isWide` reserva lugar para dos botones por línea. */
export function ListActions({
  isWide = false,
  children,
}: {
  isWide?: boolean;
  children: ReactNode;
}) {
  return (
    <td className="px-4 @max-[48rem]:px-3 py-2 @max-[40rem]:mt-1.5 @max-[40rem]:p-0">
      <div
        className={`flex flex-wrap justify-end gap-2 @max-[40rem]:justify-start ${isWide ? '@min-[40rem]:min-w-54' : ''}`}
      >
        {children}
      </div>
    </td>
  );
}
