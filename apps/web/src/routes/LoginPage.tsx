import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router';
import type { FormEvent } from 'react';
import { useSessionContext } from '../auth/session';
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
        <Card>
          <p className="font-mono text-sm tracking-widest text-reactivo uppercase">Codelabs POS</p>
          <h1 className="mt-1 mb-6 text-3xl font-bold">Entrar</h1>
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
            <Link to="/pos" className="mt-4 block text-center text-sm underline">
              Volver a la caja
            </Link>
          )}
        </Card>
      </div>
    </main>
  );
}
