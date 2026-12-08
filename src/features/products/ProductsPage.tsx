import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Tags } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { formatMoney, formatNumber, toNumber } from '@/lib/format';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useBrands, useCategories } from '@/features/shared/lookups';
import { PRODUCT_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Views } from '@/types/database';

type Row = Views<'v_product_stock'>;
const FILTERS = ['q', 'categoria', 'marca', 'estado', 'alerta'] as const;

function productQuery(orgId: string, f: Record<(typeof FILTERS)[number], string>, withCount = false) {
  let q = supabase
    .from('v_product_stock')
    .select('*', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId);
  if (f.q) {
    const p = ilikePattern(f.q);
    q = q.or(`name.ilike.${p},sku.ilike.${p},barcode.ilike.${p}`);
  }
  if (f.categoria) q = q.eq('category_id', f.categoria);
  if (f.marca) q = q.eq('brand_id', f.marca);
  if (f.estado) q = q.eq('status', f.estado as Row['status'] & string);
  if (f.alerta === 'bajo') q = q.eq('is_low_stock', true);
  if (f.alerta === 'sin') q = q.lte('on_hand', 0);
  return q;
}

export default function ProductsPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const categories = useCategories();
  const brands = useBrands();
  const [exporting, setExporting] = useState(false);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['products', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, count, error } = await productQuery(orgId, f, true).order('name').range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchAllPages((a, b) => productQuery(orgId, f).order('name').order('id').range(a, b));
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`productos-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'SKU', value: (r) => r.sku },
        { header: 'Código de barras', value: (r) => r.barcode },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Categoría', value: (r) => categoryPath(r.category_id, categories.data) },
        { header: 'Marca', value: (r) => r.brand_name },
        { header: 'Unidad', value: (r) => r.unit_code },
        { header: 'Estado', value: (r) => (r.status ? PRODUCT_STATUS[r.status].label : '') },
        { header: 'Costo', value: (r) => toNumber(r.cost_price) },
        { header: 'Precio de venta', value: (r) => toNumber(r.sale_price) },
        { header: 'Stock', value: (r) => toNumber(r.on_hand) },
        { header: 'Reservado', value: (r) => toNumber(r.reserved) },
        { header: 'Disponible', value: (r) => toNumber(r.available) },
        { header: 'Mínimo', value: (r) => toNumber(r.min_stock) },
        { header: 'Valor del stock', value: (r) => toNumber(r.stock_value) },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: 'Producto',
      mobile: 'title',
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium text-ink">{r.name}</span>
          <span className="block truncate text-xs text-zinc-500">
            {r.sku}
            {r.variant_count && Number(r.variant_count) > 1 ? ` · ${r.variant_count} variantes` : ''}
          </span>
        </span>
      ),
    },
    { key: 'category', header: 'Categoría', mobile: 'subtitle', cell: (r) => categoryPath(r.category_id, categories.data) || '—' },
    {
      key: 'stock',
      header: 'Disponible',
      align: 'right',
      mobile: 'meta',
      cell: (r) => (
        <span className={toNumber(r.on_hand) <= 0 ? 'font-semibold text-danger' : r.is_low_stock ? 'font-semibold text-warn' : ''}>
          {formatNumber(r.available, fmt)} {r.unit_code ?? ''}
          {toNumber(r.reserved) > 0 && <span className="block text-xs font-normal text-zinc-500">de {formatNumber(r.on_hand, fmt)} en stock</span>}
        </span>
      ),
    },
    { key: 'price', header: 'Precio', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.sale_price, fmt) },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => r.status && <Badge tone={PRODUCT_STATUS[r.status].tone}>{PRODUCT_STATUS[r.status].label}</Badge> },
  ];

  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader
        title="Productos"
        description="Catálogo con stock consolidado de los depósitos a los que tenés acceso."
        actions={
          <>
            <ButtonLink to="/productos/catalogo" icon={<Tags className="size-4" aria-hidden />}>
              Categorías y marcas
            </ButtonLink>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {can('products.write') && (
              <ButtonLink to="/productos/nuevo" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
                Nuevo producto
              </ButtonLink>
            )}
          </>
        }
      />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar productos" placeholder="Nombre, SKU o código de barras" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Categoría" value={f.categoria} onChange={(v) => set('categoria', v)}>
            <option value="">Todas las categorías</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryPath(c.id, categories.data)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Marca" value={f.marca} onChange={(v) => set('marca', v)}>
            <option value="">Todas las marcas</option>
            {brands.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            {Object.entries(PRODUCT_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Alertas de stock" value={f.alerta} onChange={(v) => set('alerta', v)}>
            <option value="">Cualquier stock</option>
            <option value="bajo">Bajo el mínimo</option>
            <option value="sin">Sin stock</option>
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Productos"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.product_id ?? ''}
          rowHref={(r) => `/productos/${r.product_id}`}
          rowLabel={(r) => `Ver ${r.name}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <EmptyState
                title="Ningún producto coincide con los filtros"
                action={
                  <Button variant="secondary" onClick={clear}>
                    Limpiar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="Todavía no cargaste productos"
                description="Cargá tu primer producto para empezar a registrar stock, compras y ventas."
                action={can('products.write') ? <ButtonLink to="/productos/nuevo" variant="primary">Nuevo producto</ButtonLink> : undefined}
              />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}
