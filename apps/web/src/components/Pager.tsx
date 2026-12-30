import { Button } from './ui';

export function Pager({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  /** Cantidad de productos en todas las páginas. */
  total: number;
  onChange: (page: number) => void;
}) {
  const last = Math.min(page * pageSize, total);
  // Si la lista se achicó, la página puede haber quedado más allá del final.
  const first = Math.min((page - 1) * pageSize + 1, last);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-bata-suave">
        {first} a {last} de {total}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Anterior
        </Button>
        <Button
          variant="secondary"
          disabled={page * pageSize >= total}
          onClick={() => onChange(page + 1)}
        >
          Siguiente
        </Button>
      </div>
    </div>
  );
}
