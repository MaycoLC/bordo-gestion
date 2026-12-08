import { describe, expect, it, vi } from 'vitest';
import { EXPORT_PAGE_SIZE, fetchAllPages, pageOrAll } from './fetch-all';

/** Simula PostgREST con max_rows: devuelve como mucho `maxRows` por pedido. */
function fakeTable(total: number, maxRows = EXPORT_PAGE_SIZE) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }));
  const page = vi.fn(async (from: number, to: number) => ({
    data: rows.slice(from, Math.min(to + 1, from + maxRows)),
    error: null,
  }));
  return { rows, page };
}

describe('exportación por páginas', () => {
  it('trae todas las filas aunque superen max_rows', async () => {
    const t = fakeTable(2500);
    const { rows, truncated } = await fetchAllPages(t.page);
    expect(rows).toHaveLength(2500);
    expect(rows.at(-1)).toEqual({ id: 2499 });
    expect(truncated).toBe(false);
  });

  it('funciona si el servidor tiene un max_rows menor al tamaño de página', async () => {
    const t = fakeTable(950, 300);
    const { rows } = await fetchAllPages(t.page);
    expect(rows.map((r) => r.id)).toEqual(t.rows.map((r) => r.id));
  });

  it('corta en el máximo y avisa que hay más', async () => {
    const t = fakeTable(120);
    const { rows, truncated } = await fetchAllPages(t.page, 100);
    expect(rows).toHaveLength(100);
    expect(truncated).toBe(true);
  });

  it('no marca truncado si justo alcanza el máximo', async () => {
    const t = fakeTable(100);
    const { rows, truncated } = await fetchAllPages(t.page, 100);
    expect(rows).toHaveLength(100);
    expect(truncated).toBe(false);
  });

  it('detecta el corte también cuando el máximo es múltiplo de la página', async () => {
    const t = fakeTable(EXPORT_PAGE_SIZE * 2 + 1);
    const { rows, truncated } = await fetchAllPages(t.page, EXPORT_PAGE_SIZE * 2);
    expect(rows).toHaveLength(EXPORT_PAGE_SIZE * 2);
    expect(truncated).toBe(true);
    // Nunca pide filas más allá del máximo + 1.
    expect(Math.max(...t.page.mock.calls.map(([, to]) => to))).toBe(EXPORT_PAGE_SIZE * 2);
  });

  it('propaga el error de la consulta', async () => {
    const boom = { message: 'permission denied' };
    await expect(fetchAllPages(async () => ({ data: null, error: boom }))).rejects.toBe(boom);
  });

  it('pageOrAll devuelve una página con su total, o todo para exportar', async () => {
    const t = fakeTable(30);
    const query = { range: async (a: number, b: number) => ({ ...(await t.page(a, b)), count: 30 }) };
    expect(await pageOrAll(query, [0, 9])).toMatchObject({ count: 30, truncated: false });
    expect((await pageOrAll(query, [0, 9])).data).toHaveLength(10);
    expect((await pageOrAll(query)).data).toHaveLength(30);
  });
});
