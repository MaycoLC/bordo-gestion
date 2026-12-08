/** Formatos con Intl según la configuración de la organización. */
export interface FormatOptions {
  locale: string;
  currency: string;
  timeZone: string;
}

export const defaultFormat: FormatOptions = {
  locale: 'es-AR',
  currency: 'ARS',
  timeZone: 'America/Argentina/Buenos_Aires',
};

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function memo<T extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, make: () => T): T {
  let f = cache.get(key) as T | undefined;
  if (!f) {
    f = make();
    cache.set(key, f);
  }
  return f;
}

export function toNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function formatMoney(value: number | string | null | undefined, o: FormatOptions = defaultFormat, compact = false): string {
  const key = `m:${o.locale}:${o.currency}:${compact}`;
  return memo(key, () =>
    new Intl.NumberFormat(o.locale, {
      style: 'currency',
      currency: o.currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 2,
    }),
  ).format(toNumber(value));
}

export function formatNumber(value: number | string | null | undefined, o: FormatOptions = defaultFormat, digits = 3): string {
  return memo(`n:${o.locale}:${digits}`, () =>
    new Intl.NumberFormat(o.locale, { maximumFractionDigits: digits }),
  ).format(toNumber(value));
}

/** `value` en puntos porcentuales: 12.5 → "12,5 %". No pasar fracciones (0.125). */
export function formatPercent(value: number | null | undefined, o: FormatOptions = defaultFormat): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return memo(`p:${o.locale}`, () =>
    new Intl.NumberFormat(o.locale, { style: 'percent', maximumFractionDigits: 1 }),
  ).format(value / 100);
}

export function formatDate(value: string | Date | null | undefined, o: FormatOptions = defaultFormat): string {
  if (!value) return '—';
  // Fechas sin hora (YYYY-MM-DD) se muestran tal cual, sin corrimiento de zona.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return memo(`d:${o.locale}:utc`, () =>
      new Intl.DateTimeFormat(o.locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }),
    ).format(new Date(Date.UTC(y, m - 1, d)));
  }
  return memo(`d:${o.locale}:${o.timeZone}`, () =>
    new Intl.DateTimeFormat(o.locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: o.timeZone }),
  ).format(new Date(value));
}

export function formatDateTime(value: string | Date | null | undefined, o: FormatOptions = defaultFormat): string {
  if (!value) return '—';
  return memo(`dt:${o.locale}:${o.timeZone}`, () =>
    new Intl.DateTimeFormat(o.locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: o.timeZone,
    }),
  ).format(new Date(value));
}

export function formatRelative(value: string | Date | null | undefined, o: FormatOptions = defaultFormat, now = Date.now()): string {
  if (!value) return '—';
  const diff = (new Date(value).getTime() - now) / 1000;
  const rtf = new Intl.RelativeTimeFormat(o.locale, { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return formatDate(value, o);
}

/** YYYY-MM-DD en la zona horaria de la organización. */
export function isoDate(date: Date = new Date(), timeZone = defaultFormat.timeZone): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function daysAgo(days: number, timeZone = defaultFormat.timeZone): string {
  return isoDate(new Date(Date.now() - days * 86_400_000), timeZone);
}

/** Minutos de diferencia de la zona horaria respecto de UTC en un instante dado. */
function zoneOffsetMinutes(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - instant) / 60_000);
}

/**
 * Instante (ISO, UTC) en que empieza el día YYYY-MM-DD en la zona horaria dada.
 * Sirve para filtrar columnas timestamptz por "día de la organización".
 */
export function startOfDayInZone(date: string, timeZone = defaultFormat.timeZone): string {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let instant = guess - zoneOffsetMinutes(guess, timeZone) * 60_000;
  // Segundo ajuste por si el día cruza un cambio de horario.
  instant = guess - zoneOffsetMinutes(instant, timeZone) * 60_000;
  return new Date(instant).toISOString();
}

/** Fecha YYYY-MM-DD del día siguiente. */
export function nextDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
