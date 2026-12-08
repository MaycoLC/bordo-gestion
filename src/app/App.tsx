import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { env } from '@/lib/env';
import { queryClient } from '@/lib/query-client';
import { ToastProvider } from '@/components/ui/Toast';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { ConfigMissing } from '@/components/shell/ConfigMissing';
import { router } from './router';

export function App() {
  // Sin URL y clave pública de Supabase no hay datos reales que mostrar:
  // se explica qué falta en lugar de simular que funciona.
  if (!env.configured) return <ConfigMissing problem={env.problem} />;

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
