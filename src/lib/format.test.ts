import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatPercent, isoDate, nextDate, startOfDayInZone, toNumber } from './format';

describe('fechas en la zona horaria de la organización', () => {
  it('el día empieza a las 03:00 UTC en Buenos Aires (UTC-3)', () => {
    expect(startOfDayInZone('2026-12-04', 'America/Argentina/Buenos_Aires')).toBe('2026-12-04T03:00:00.000Z');
  });

  it('respeta zonas adelantadas a UTC', () => {
    expect(startOfDayInZone('2026-12-04', 'Asia/Tokyo')).toBe('2026-12-03T15:00:00.000Z');
  });

  it('respeta el horario de verano (Madrid: UTC+1 en invierno, UTC+2 en verano)', () => {
    expect(startOfDayInZone('2026-01-15', 'Europe/Madrid')).toBe('2026-01-14T23:00:00.000Z');
    expect(startOfDayInZone('2026-07-15', 'Europe/Madrid')).toBe('2026-07-14T22:00:00.000Z');
  });

  it('el día del cambio de horario empieza en el offset correcto', () => {
    // 29/03/2026: Madrid pasa de UTC+1 a UTC+2 a las 02:00 locales; la medianoche sigue en UTC+1.
    expect(startOfDayInZone('2026-03-29', 'Europe/Madrid')).toBe('2026-03-28T23:00:00.000Z');
  });

  it('nextDate cruza meses y años bisiestos', () => {
    expect(nextDate('2026-12-31')).toBe('2027-01-01');
    expect(nextDate('2028-02-28')).toBe('2028-02-29');
    expect(nextDate('2026-02-28')).toBe('2026-03-01');
  });

  it('isoDate usa la zona de la organización, no la del navegador', () => {
    const instant = new Date('2026-12-05T02:30:00Z'); // 23:30 del 4/12 en Buenos Aires
    expect(isoDate(instant, 'America/Argentina/Buenos_Aires')).toBe('2026-12-04');
    expect(isoDate(instant, 'UTC')).toBe('2026-12-05');
  });

  it('formatDate muestra fechas sin hora sin corrimiento de zona', () => {
    expect(formatDate('2026-12-04')).toBe('04/12/2026');
    expect(formatDate(null)).toBe('—');
  });
});

describe('números', () => {
  it('toNumber tolera null, vacío y texto inválido', () => {
    expect(toNumber(null)).toBe(0);
    expect(toNumber('')).toBe(0);
    expect(toNumber('abc')).toBe(0);
    expect(toNumber('12.5')).toBe(12.5);
  });

  it('formatea moneda y porcentaje en es-AR', () => {
    expect(formatMoney(1234.5).replace(/\s/g, ' ')).toMatch(/\$ ?1\.234,50/);
    expect(formatPercent(12.34)).toMatch(/12,3\s?%/);
    expect(formatPercent(Number.NaN)).toBe('—');
  });
});
