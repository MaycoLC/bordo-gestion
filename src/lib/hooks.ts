import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/**
 * Filtros de listado guardados en la URL (se pueden compartir y sobreviven a
 * recargar). Cambiar un filtro vuelve a la página 1.
 */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>;
  const page = Math.max(1, Number(params.get('pagina')) || 1);

  const set = useCallback(
    (key: K | 'pagina', value: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          if (key !== 'pagina') next.delete('pagina');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  /** Cambia varios filtros en una sola navegación (por ejemplo, un rango de fechas). */
  const setMany = useCallback(
    (patch: Partial<Record<K, string>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch) as Array<[string, string | undefined]>) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          next.delete('pagina');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const hrefFor = useCallback(
    (p: number) => {
      const next = new URLSearchParams(params);
      if (p <= 1) next.delete('pagina');
      else next.set('pagina', String(p));
      const qs = next.toString();
      return qs ? `?${qs}` : '?';
    },
    [params],
  );

  const clear = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);

  return { values, page, set, setMany, hrefFor, clear };
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** URL temporal para previsualizar un archivo local; se libera al cambiar. */
export function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
