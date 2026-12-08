import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { DataTable, Pagination, type Column } from './DataTable';

interface Row {
  id: string;
  name: string;
  qty: number;
}

const columns: Column<Row>[] = [
  { key: 'name', header: 'Producto', cell: (r) => r.name, mobile: 'title' },
  { key: 'qty', header: 'Cantidad', cell: (r) => r.qty, align: 'right' },
];

const renderTable = (props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) =>
  render(
    <MemoryRouter>
      <DataTable<Row> caption="Productos" rows={undefined} columns={columns} rowKey={(r) => r.id} {...props} />
    </MemoryRouter>,
  );

describe('DataTable', () => {
  it('anuncia la carga sin saltos de layout', () => {
    renderTable({ loading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Cargando productos');
  });

  it('muestra el error con una salida (Reintentar)', async () => {
    const onRetry = vi.fn();
    renderTable({ error: 'Sin conexión', onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('muestra el estado vacío indicado', () => {
    renderTable({ rows: [], empty: <p>No hay productos con ese filtro.</p> });
    expect(screen.getByText('No hay productos con ese filtro.')).toBeInTheDocument();
  });

  it('renderiza una tabla semántica con encabezados de columna y enlaces con nombre propio', () => {
    renderTable({
      rows: [
        { id: '1', name: 'Yerba 1 kg', qty: 12 },
        { id: '2', name: 'Azúcar 1 kg', qty: 0 },
      ],
      rowHref: (r) => `/productos/${r.id}`,
      rowLabel: (r) => `Ver ${r.name}`,
    });
    const table = screen.getByRole('table', { name: 'Productos' });
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Producto', 'Cantidad']);
    expect(within(table).getByRole('link', { name: 'Ver Yerba 1 kg' })).toHaveAttribute('href', '/productos/1');
    // Vista móvil: lista con el mismo nombre accesible.
    expect(screen.getByRole('list', { name: 'Productos' })).toBeInTheDocument();
  });
});

describe('Pagination', () => {
  it('no aparece si todo entra en una página', () => {
    const { container } = render(
      <MemoryRouter>
        <Pagination page={1} pageSize={25} total={10} hrefFor={(p) => `?pagina=${p}`} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('usa enlaces reales y deshabilita el extremo', () => {
    render(
      <MemoryRouter>
        <Pagination page={1} pageSize={25} total={60} hrefFor={(p) => `/productos?pagina=${p}`} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('navigation', { name: 'Paginación' })).toHaveTextContent('1–25 de 60');
    expect(screen.getByRole('link', { name: 'Página siguiente' })).toHaveAttribute('href', '/productos?pagina=2');
    expect(screen.queryByRole('link', { name: 'Página anterior' })).not.toBeInTheDocument();
  });
});
