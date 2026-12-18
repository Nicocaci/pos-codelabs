import { useMutation } from '@tanstack/react-query';
import { Navigate } from 'react-router';
import { ComercioSchema } from '@codelabs-pos/shared';
import { useSession, useSessionContext } from '../../auth/session';
import { Button, Card, ErrorText, Field } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

export function ComercioPage() {
  const session = useSession();
  const { setSession } = useSessionContext();
  const mutation = useMutation({
    mutationFn: (name: string) => sendJson('PATCH', '/comercio', { name }, ComercioSchema),
    onSuccess: (comercio) => setSession({ ...session, comercio }),
  });
  if (session.user.role !== 'DUENO') return <Navigate to="/admin" replace />;

  return (
    <Card>
      <form
        className="max-w-md space-y-4"
        onSubmit={(event) => mutation.mutate(readForm(event)('name'))}
      >
        <Field
          label="Nombre del comercio"
          name="name"
          defaultValue={session.comercio.name}
          maxLength={80}
          required
        />
        <ErrorText error={mutation.error} />
        {mutation.isSuccess && <p role="status">Guardado.</p>}
        <Button type="submit" disabled={mutation.isPending}>
          Guardar
        </Button>
      </form>
    </Card>
  );
}
