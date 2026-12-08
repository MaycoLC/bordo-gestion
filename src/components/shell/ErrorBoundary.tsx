import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError } from '@/lib/report-error';

interface State {
  error: Error | null;
}

/** Último recurso ante errores de render: muestra una salida y lo registra. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    void reportClientError(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main role="alert" className="grid min-h-dvh place-items-center bg-mist p-6">
        <div className="w-full max-w-md rounded-[var(--radius-panel)] border border-line bg-white p-8 text-center">
          <h1 className="text-lg font-semibold text-ink">Algo falló al mostrar esta pantalla</h1>
          <p className="mt-2 text-sm text-zinc-600">
            El error quedó registrado. Recargá la página; si se repite, avisá al administrador de tu organización.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 rounded-[var(--radius-control)] bg-wine px-4 text-sm font-medium text-white hover:bg-wine-dark"
            >
              Recargar
            </button>
            <a href="/" className="inline-flex h-10 items-center rounded-[var(--radius-control)] border border-line px-4 text-sm font-medium text-ink hover:bg-zinc-50">
              Ir al inicio
            </a>
          </div>
        </div>
      </main>
    );
  }
}
