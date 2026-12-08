import { describe, expect, it } from 'vitest';
import { axisLabelIndices, lineSegments, partialFootnote } from './charts';

describe('períodos sin terminar en la línea', () => {
  it('solo el último en curso: un tramo macizo y uno punteado', () => {
    expect(lineSegments([false, false, false, true])).toEqual([
      { from: 0, to: 2, dashed: false },
      { from: 2, to: 3, dashed: true },
    ]);
  });

  it('primera semana incompleta y última en curso', () => {
    expect(lineSegments([true, false, false, true])).toEqual([
      { from: 0, to: 1, dashed: true },
      { from: 1, to: 2, dashed: false },
      { from: 2, to: 3, dashed: true },
    ]);
  });

  it('sin períodos parciales, una sola línea maciza; con un punto, ningún tramo', () => {
    expect(lineSegments([false, false, false])).toEqual([{ from: 0, to: 2, dashed: false }]);
    expect(lineSegments([true])).toEqual([]);
  });

  it('el aviso nombra cada caso una vez', () => {
    const p = (partial?: string) => ({ label: 'x', partial, values: {} });
    expect(partialFootnote([p(), p('Día en curso')])).toBe('Día en curso: no se compara con los demás períodos.');
    expect(partialFootnote([p('Semana incompleta'), p(), p('Semana en curso')])).toBe(
      'Semana incompleta y semana en curso: no se comparan con los demás períodos.',
    );
    expect(partialFootnote([p(), p()])).toBeNull();
  });
});

const list = (count: number, every: number) => [...axisLabelIndices(count, every)].sort((a, b) => a - b);

describe('etiquetas del eje X', () => {
  it('incluye el primero y el último', () => {
    expect(list(30, 7)).toEqual([0, 7, 14, 21, 29]);
    expect(list(30, 8)).toEqual([0, 8, 16, 29]); // 24 quedaría a 5 de 29
  });

  it('no deja una etiqueta pegada a la última (30 días cada 4: 28 y 29 se superponían)', () => {
    expect(list(30, 4)).toEqual([0, 4, 8, 12, 16, 20, 24, 29]);
  });

  it('con pocos puntos etiqueta todos', () => {
    expect(list(3, 1)).toEqual([0, 1, 2]);
    expect(list(1, 1)).toEqual([0]);
    expect(list(0, 1)).toEqual([]);
  });
});
