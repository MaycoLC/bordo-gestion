import { describe, expect, it } from 'vitest';
import { periodEnd, periodNote, periodStatus } from './periods';

const today = '2026-12-07'; // lunes

describe('periodEnd', () => {
  it('día, semana de lunes a domingo y mes', () => {
    expect(periodEnd('2026-12-07', 'day')).toBe('2026-12-07');
    expect(periodEnd('2026-12-07', 'week')).toBe('2026-12-13');
    expect(periodEnd('2026-02-01', 'month')).toBe('2026-02-28');
    expect(periodEnd('2028-02-01', 'month')).toBe('2028-02-29');
  });
});

describe('periodStatus', () => {
  const range = { from: '2026-11-08', to: today };

  it('el día de hoy está en curso; los anteriores, completos', () => {
    expect(periodStatus(today, 'day', range, today)).toBe('current');
    expect(periodStatus('2026-12-06', 'day', range, today)).toBe('complete');
  });

  it('la semana que incluye hoy está en curso', () => {
    expect(periodStatus('2026-12-07', 'week', { from: '2026-09-09', to: today }, today)).toBe('current');
  });

  it('la primera semana queda incompleta si el rango empieza a mitad de semana', () => {
    // 9/9/2026 es miércoles: la semana empieza el lunes 7/9
    expect(periodStatus('2026-09-07', 'week', { from: '2026-09-09', to: today }, today)).toBe('clipped');
    expect(periodStatus('2026-09-14', 'week', { from: '2026-09-09', to: today }, today)).toBe('complete');
  });

  it('un rango que termina antes de hoy no tiene período en curso, pero puede cortar el último', () => {
    const past = { from: '2026-10-01', to: '2026-10-28' }; // miércoles
    expect(periodStatus('2026-10-26', 'week', past, today)).toBe('clipped');
    expect(periodStatus('2026-10-28', 'day', past, today)).toBe('complete');
  });

  it('el mes actual está en curso', () => {
    expect(periodStatus('2026-12-01', 'month', { from: '2026-01-01', to: today }, today)).toBe('current');
    expect(periodStatus('2026-11-01', 'month', { from: '2026-01-01', to: today }, today)).toBe('complete');
  });
});

describe('periodNote', () => {
  it('describe el estado en palabras', () => {
    expect(periodNote(today, 'day', { from: '2026-11-08', to: today }, today)).toBe('Día en curso');
    expect(periodNote('2026-09-07', 'week', { from: '2026-09-09', to: today }, today)).toBe('Semana incompleta');
    expect(periodNote('2026-12-06', 'day', { from: '2026-11-08', to: today }, today)).toBeUndefined();
  });
});
