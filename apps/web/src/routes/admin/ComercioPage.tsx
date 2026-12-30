import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router';
import { ComercioSchema } from '@codelabs-pos/shared';
import { useSession, useSessionContext } from '../../auth/session';
import { Block, NARROW, WIDE } from '../../components/Block';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Button, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

const FORM_ID = 'comercio';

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

  return (
    <div className="space-y-5">
      <PageHeader title="Comercio">
        {mutation.isSuccess && (
          <p role="status" className="text-reactivo">
            Guardado
          </p>
        )}
        <Button type="submit" form={FORM_ID} disabled={!comercio.data || mutation.isPending}>
          Guardar cambios
        </Button>
      </PageHeader>
      <ErrorText error={mutation.error} />
      {comercio.data ? (
        <form
          id={FORM_ID}
          className="flex flex-wrap items-start gap-6"
          onChange={() => mutation.isSuccess && mutation.reset()}
          onSubmit={(event) => {
            const field = readForm(event);
            mutation.mutate({
              name: field('name'),
              ticketWidthMm: Number(field('ticketWidthMm')),
              cashierDiscountPercent: Number(field('cashierDiscountPercent').replace(',', '.')),
            });
          }}
        >
          <Block title="Datos del comercio" className={WIDE}>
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
          </Block>
          <Block title="Descuentos" className={NARROW}>
            <Field
              label="Descuento máximo de un cajero (%)"
              name="cashierDiscountPercent"
              inputMode="decimal"
              autoComplete="off"
              hint="Dueño y encargado no tienen tope. Con 0, los cajeros no pueden descontar."
              defaultValue={String(comercio.data.cashierDiscountPercent).replace('.', ',')}
              required
            />
          </Block>
        </form>
      ) : (
        <Pending error={comercio.error} />
      )}
    </div>
  );
}
