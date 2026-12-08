/**
 * Períodos de los reportes (día, semana de lunes a domingo, mes), igual que
 * `date_trunc` en `report_sales_by_period`. Fechas en ISO (AAAA-MM-DD).
 */
export type PeriodBucket = 'day' | 'week' | 'month';

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Último día del período que empieza en `start`. */
export function periodEnd(start: string, bucket: PeriodBucket): string {
  if (bucket === 'day') return start;
  if (bucket === 'week') return addDays(start, 6);
  const d = new Date(`${start}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

/**
 * - `current`: el período incluye hoy y el rango llega hasta hoy (todavía puede sumar ventas).
 * - `clipped`: el rango deja afuera parte del período (por ejemplo, la primera semana).
 * - `complete`: el período entero está dentro del rango y ya terminó.
 */
export function periodStatus(
  start: string,
  bucket: PeriodBucket,
  range: { from: string; to: string },
  today: string,
): 'complete' | 'current' | 'clipped' {
  const end = periodEnd(start, bucket);
  if (start <= today && today <= end && range.to >= today) return 'current';
  if (start < range.from || end > range.to) return 'clipped';
  return 'complete';
}

const CURRENT: Record<PeriodBucket, string> = { day: 'Día en curso', week: 'Semana en curso', month: 'Mes en curso' };
const CLIPPED: Record<PeriodBucket, string> = { day: 'Día incompleto', week: 'Semana incompleta', month: 'Mes incompleto' };

/** Aviso para el gráfico cuando el período no está completo, o `undefined`. */
export function periodNote(start: string, bucket: PeriodBucket, range: { from: string; to: string }, today: string): string | undefined {
  const status = periodStatus(start, bucket, range, today);
  return status === 'current' ? CURRENT[bucket] : status === 'clipped' ? CLIPPED[bucket] : undefined;
}
