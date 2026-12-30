import { Logo } from '../components/icons';
import { Button } from '../components/ui';

/** Reemplaza a la pantalla en inglés de React Router cuando algo falla al dibujar. */
export function ErrorPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo className="size-12" />
      <h1 className="text-2xl font-bold">Algo salió mal</h1>
      <p role="alert" className="max-w-md text-bata-suave">
        No pudimos mostrar esta pantalla. Volvé a cargarla; si sigue igual, avisale a Codelabs.
      </p>
      <Button onClick={() => window.location.reload()}>Volver a cargar</Button>
    </main>
  );
}
