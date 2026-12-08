/**
 * PostgREST devuelve como máximo `max_rows` filas por pedido (1000 por defecto
 * en Supabase) y corta sin avisar. Para exportar, se pide por páginas hasta
 * recibir una página vacía, sin depender del valor exacto de max_rows.
 */
export const EXPORT_PAGE_SIZE = 1000;
export const EXPORT_MAX_ROWS = 20_000;

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max = EXPORT_MAX_ROWS,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let from = 0;
  while (rows.length <= max) {
    // Nunca se pide más allá de la fila `max` (una de más): si llega, hay más filas que el máximo.
    const to = Math.min(from + EXPORT_PAGE_SIZE - 1, max);
    const { data, error } = await page(from, to);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    from += data.length;
  }
  return { rows: rows.slice(0, max), truncated: rows.length > max };
}

export const TRUNCATED_MESSAGE = `Se exportaron las primeras ${EXPORT_MAX_ROWS.toLocaleString('es-AR')} filas. Acotá los filtros (por ejemplo, las fechas) para exportar el resto.`;

interface RangeQuery<T> {
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>;
}

/** Una página para la tabla o, sin rango, todas las filas (para exportar). */
export async function pageOrAll<T>(q: RangeQuery<T>, range?: [number, number]): Promise<{ data: T[]; count: number | null; truncated: boolean }> {
  if (range) {
    const r = await q.range(range[0], range[1]);
    if (r.error) throw r.error;
    return { data: r.data ?? [], count: r.count ?? null, truncated: false };
  }
  const { rows, truncated } = await fetchAllPages((a, b) => q.range(a, b));
  return { data: rows, count: rows.length, truncated };
}
