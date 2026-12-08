import { QueryClient } from '@tanstack/react-query';
import { toAppError } from './errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => {
        const code = toAppError(error).code;
        // No reintentar errores de permisos o de negocio: no van a cambiar solos.
        if (['forbidden', '42501', 'PGRST116', 'PGRST301', 'auth'].includes(code)) return false;
        return count < 2;
      },
    },
    mutations: { retry: false },
  },
});
