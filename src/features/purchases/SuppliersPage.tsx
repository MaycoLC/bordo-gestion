import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { PURCHASES_TABS } from './PurchaseOrdersPage';
import { SupplierDialog } from './SupplierDialog';

export default function SuppliersPage() {
  const { orgId, can } = useOrg();
  const navigate = useNavigate();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(['q', 'estado'] as const);
  const [creating, setCreating] = useState(false);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['suppliers', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase
        .from('suppliers')
        .select('id, name, legal_name, tax_id, contact_name, email, phone, city, lead_time_days, is_active, supplier_products(count)', { count: 'exact' })
        .eq('organization_id', orgId)
        .is('deleted_at', null);
      if (f.q) {
        const p = ilikePattern(f.q);
        q = q.or(`name.ilike.${p},legal_name.ilike.${p},tax_id.ilike.${p},email.ilike.${p},contact_name.ilike.${p}`);
      }
      if (f.estado === 'activos') q = q.eq('is_active', true);
      if (f.estado === 'inactivos') q = q.eq('is_active', false);
      const { data, count, error } = await q.order('name').range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'name', header: 'Proveedor', mobile: 'title', cell: (r) => r.name },
    { key: 'contact', header: 'Contacto', mobile: 'subtitle', cell: (r) => [r.contact_name, r.phone || r.email].filter(Boolean).join(', ') || '—' },
    { key: 'tax', header: 'CUIT', mobile: 'meta', cell: (r) => r.tax_id || '—' },
    { key: 'city', header: 'Ciudad', mobile: 'hidden', cell: (r) => r.city || '—' },
    { key: 'products', header: 'Productos', align: 'right', mobile: 'meta', cell: (r) => r.supplier_products?.[0]?.count ?? 0 },
    { key: 'lead', header: 'Demora', align: 'right', mobile: 'meta', cell: (r) => (r.lead_time_days != null ? `${r.lead_time_days} días` : '—') },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => (r.is_active ? <Badge tone="ok">Activo</Badge> : <Badge>Inactivo</Badge>) },
  ];

  return (
    <>
      <PageHeader
        title="Compras"
        description="Proveedores, sus condiciones y los productos que entregan."
        actions={
          can('suppliers.write') && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              Nuevo proveedor
            </Button>
          )
        }
      />
      <TabNav label="Secciones de compras" items={PURCHASES_TABS} />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar proveedor" placeholder="Nombre, CUIT, email o contacto" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos</option>
            <option value="activos">Activos</option>
            <option value="inactivos">Inactivos</option>
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Proveedores"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/compras/proveedores/${r.id}`}
          rowLabel={(r) => `Ver proveedor ${r.name}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            f.q || f.estado ? (
              <EmptyState
                title="Ningún proveedor coincide"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState icon={<Truck />} title="Todavía no hay proveedores" description="Cargá a quién le comprás para armar órdenes y sugerencias de reposición." />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
      {creating && <SupplierDialog onClose={() => setCreating(false)} onSaved={(id) => navigate(`/compras/proveedores/${id}`)} />}
    </>
  );
}
