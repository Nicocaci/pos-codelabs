import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router';
import { ComercioSchema } from '@codelabs-pos/shared';
import { useSession, useSessionContext } from '../../auth/session';
import { PageHeader } from '../../components/PageHeader';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

export function ComercioPage() {
  const session = useSession();
  const isOwner = session.user.role === 'DUENO';
  const { setSession } = useSessionContext();
  const queryClient = useQueryClient();
  const comercio = useQuery({
    queryKey: ['comercio'],
    queryFn: () => getJson('/comercio', ComercioSchema),
    enabled: isOwner,
  });
  const mutation = useMutation({
    mutationFn: (data: object) => sendJson('PATCH', '/comercio', data, ComercioSchema),
    onSuccess: async (saved) => {
      queryClient.setQueryData(['comercio'], saved);
      setSession({ ...session, comercio: { id: saved.id, name: saved.name } });
      await queryClient.invalidateQueries({ queryKey: ['pos'] });
    },
  });
  if (!isOwner) return <Navigate to="/admin" replace />;
  if (!comercio.data) {
    return comercio.error ? <ErrorText error={comercio.error} /> : <p>Cargando…</p>;
  }

  return (
    <section className="space-y-4">
      <PageHeader title="Comercio" />
      <Card>
        <form
          className="max-w-md space-y-4"
          onSubmit={(event) => {
            const field = readForm(event);
            mutation.mutate({
              name: field('name'),
              ticketWidthMm: Number(field('ticketWidthMm')),
              cashierDiscountPercent: Number(field('cashierDiscountPercent').replace(',', '.')),
            });
          }}
        >
          <Field
            label="Nombre del comercio"
            name="name"
            defaultValue={comercio.data.name}
            maxLength={80}
            required
          />
          <SelectField
            label="Ancho del ticket"
            name="ticketWidthMm"
            defaultValue={comercio.data.ticketWidthMm}
          >
            <option value="80">80 mm</option>
            <option value="58">58 mm</option>
          </SelectField>
          <Field
            label="Descuento máximo de un cajero (%)"
            name="cashierDiscountPercent"
            inputMode="decimal"
            autoComplete="off"
            hint="Dueño y encargado no tienen tope. Con 0, los cajeros no pueden descontar."
            defaultValue={String(comercio.data.cashierDiscountPercent).replace('.', ',')}
            required
          />
          <ErrorText error={mutation.error} />
          {mutation.isSuccess && <p role="status">Guardado.</p>}
          <Button type="submit" disabled={mutation.isPending}>
            Guardar
          </Button>
        </form>
      </Card>
    </section>
  );
}
