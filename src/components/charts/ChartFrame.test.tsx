import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColumnChart, LineChart } from './charts';

/**
 * jsdom no trae ResizeObserver. Este doble imita al navegador: informa el ancho
 * de cada nodo observado, y 0 si el nodo ya no está en la página.
 */
const observers = new Set<{ cb: ResizeObserverCallback; els: Set<Element> }>();
function measure() {
  act(() => {
    for (const o of observers) {
      for (const el of o.els) {
        const width = el.isConnected ? 600 : 0;
        o.cb([{ target: el, contentRect: { width } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
      }
    }
  });
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private entry: { cb: ResizeObserverCallback; els: Set<Element> };
      constructor(cb: ResizeObserverCallback) {
        this.entry = { cb, els: new Set() };
        observers.add(this.entry);
      }
      observe(el: Element) {
        this.entry.els.add(el);
      }
      unobserve(el: Element) {
        this.entry.els.delete(el);
      }
      disconnect() {
        observers.delete(this.entry);
      }
    },
  );
});

afterEach(() => {
  observers.clear();
  vi.unstubAllGlobals();
});

const data = [
  { label: '1 dic', values: { v: 10 } },
  { label: '2 dic', values: { v: 20 } },
];

describe('Ver tabla / Ver gráfico', () => {
  it('el gráfico de líneas vuelve a dibujarse después de ver la tabla', async () => {
    const user = userEvent.setup();
    const { container } = render(<LineChart title="Ventas" series={[{ key: 'v', label: 'Ventas' }]} data={data} formatValue={String} />);
    measure();
    expect(container.querySelector('svg polyline')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Ver tabla' }));
    expect(screen.getByRole('table', { name: 'Ventas' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Período' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver gráfico' }));
    measure();
    expect(container.querySelector('svg polyline')).not.toBeNull();
  });

  it('el día en curso va punteado, con aviso debajo y marcado en la tabla', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <LineChart
        title="Ventas"
        series={[{ key: 'v', label: 'Ventas' }]}
        data={[...data, { label: '3 dic', partial: 'Día en curso', values: { v: 1 } }]}
        formatValue={String}
      />,
    );
    measure();
    expect(container.querySelectorAll('polyline')).toHaveLength(2);
    expect(container.querySelector('polyline[data-partial]')).not.toBeNull();
    expect(screen.getByText('Día en curso: no se compara con los demás períodos.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver tabla' }));
    expect(screen.getByRole('rowheader', { name: /3 dic\s*Día en curso/ })).toBeInTheDocument();
  });

  it('el mes en curso va como columna tenue con borde punteado, y con aviso', () => {
    const { container } = render(
      <ColumnChart
        title="Ingresos y egresos"
        series={[
          { key: 'in', label: 'Ingresos' },
          { key: 'out', label: 'Egresos' },
        ]}
        data={[
          { label: 'nov 26', values: { in: 10, out: 5 } },
          { label: 'dic 26', partial: 'Mes en curso', values: { in: 2, out: 1 } },
        ]}
        formatValue={String}
      />,
    );
    measure();
    expect(container.querySelectorAll('svg path[data-partial]')).toHaveLength(2);
    expect(container.querySelector('svg path[data-partial]')?.getAttribute('stroke-dasharray')).toBe('3 2');
    expect(screen.getByRole('img', { name: /dic 26, mes en curso/ })).toBeInTheDocument();
    expect(screen.getByText('Mes en curso: no se compara con los demás períodos.')).toBeInTheDocument();
  });

  it('el de columnas también, y su tabla muestra el nombre del producto con su código', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ColumnChart
        title="Más vendidos"
        categoryLabel="Producto"
        series={[{ key: 'v', label: 'Unidades' }]}
        data={[{ label: 'SKU-1', name: 'Yerba 1 kg', values: { v: 5 } }]}
        formatValue={String}
      />,
    );
    measure();
    expect(container.querySelectorAll('svg path')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Ver tabla' }));
    expect(screen.getByRole('columnheader', { name: 'Producto' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Yerba 1 kg\s*SKU-1/ })).toBeInTheDocument();

    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: 'Ver gráfico' }));
      measure();
      expect(container.querySelectorAll('svg path')).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Ver tabla' }));
    }
  });
});
