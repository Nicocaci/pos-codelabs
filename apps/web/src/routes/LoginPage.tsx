import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router';
import type { FormEvent } from 'react';
import { useSessionContext } from '../auth/session';
import { Logo } from '../components/icons';
import { Button, Card, ErrorText, Field } from '../components/ui';
import { login } from '../lib/api';

export function LoginPage() {
  const { session } = useSessionContext();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: login,
    onSuccess: () => navigate('/', { replace: true }),
  });

  // Desde una terminal con PIN se puede volver a entrar con contraseña.
  if (session && !session.isPinMode) return <Navigate to="/" replace />;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // La contraseña va tal cual: los espacios también cuentan.
    mutation.mutate({ email: String(data.get('email')), password: String(data.get('password')) });
  };

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <p className="mb-6 flex items-center justify-center gap-3 text-xl font-bold">
          <Logo className="size-10" />
          Codelabs POS
        </p>
        <Card>
          <h1 className="mb-5 text-titulo leading-tight font-bold">Entrar</h1>
          <form onSubmit={submit} className="space-y-4">
            <Field
              label="Email"
              name="email"
              type="email"
              autoComplete="username"
              required
              autoFocus
            />
            <Field
              label="Contraseña"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <ErrorText error={mutation.error} />
            <Button type="submit" className="w-full text-lg" disabled={mutation.isPending}>
              {mutation.isPending ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
          {session && (
            <Link
              to="/pos"
              className="mt-3 -mb-2 flex min-h-12 items-center justify-center text-reactivo underline underline-offset-2"
            >
              Volver a la caja
            </Link>
          )}
        </Card>
      </div>
    </main>
  );
}
