import { useEffect } from 'react';
import { Link, Outlet, ScrollRestoration, isRouteErrorResponse, useNavigation, useRouteError } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui/Button';
import { reportClientError } from '@/lib/report-error';
import { ErrorBoundary } from './ErrorBoundary';
import { BrandMark } from './BrandMark';

/** Raíz de todas las rutas: barra de progreso, scroll y captura de errores. */
export function RootLayout() {
  return (
    <ErrorBoundary>
      <NavProgress />
      <ScrollRestoration />
      <Outlet />
    </ErrorBoundary>
  );
}

function NavProgress() {
  const navigation = useNavigation();
  if (navigation.state === 'idle') return null;
  return (
    <div role="progressbar" aria-label="Cargando la página" className="fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden bg-wine-100">
      <div className="h-full w-1/3 animate-[nav-progress_1s_ease-in-out_infinite] bg-wine" />
    </div>
  );
}

function isChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(message);
}

/** Error de ruta (carga de pantalla fallida, error de render no capturado). */
export function RouteError() {
  const error = useRouteError();
  const chunk = isChunkError(error);
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => {
    if (!chunk && !notFound) void reportClientError(error);
  }, [error, chunk, notFound]);

  return (
    <main className="grid min-h-dvh place-items-center bg-mist p-6">
      <div className="w-full max-w-md rounded-[var(--radius-panel)] border border-line bg-white p-8 text-center">
        <BrandMark className="mx-auto size-10" />
        <h1 className="mt-5 text-lg font-semibold text-ink">
          {chunk ? 'Hay una versión nueva de la aplicación' : notFound ? 'No encontramos esa página' : 'No se pudo mostrar esta pantalla'}
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          {chunk
            ? 'Recargá la página para usar la versión actualizada.'
            : notFound
              ? 'Revisá la dirección o volvé al inicio.'
              : 'El error quedó registrado. Recargá la página; si se repite, avisá al administrador de tu organización.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {!notFound && (
            <Button icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => window.location.reload()}>
              Recargar
            </Button>
          )}
          <Link to="/" className={buttonClass('secondary')}>
            Ir al inicio
          </Link>
        </div>
      </div>
    </main>
  );
}
