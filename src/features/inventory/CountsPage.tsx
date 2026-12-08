import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useCategories, useWarehouses } from '@/features/shared/lookups';
import { COUNT_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Select, Textarea } from '@/components/ui/form';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';

export default function CountsPage() {
  const { orgId, fmt, can } = useOrg();
  const { values: f, page, set, hrefFor } = useUrlFilters(['estado'] as const);
  const [creating, setCreating] = useState(false);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['counts', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase.from('stock_counts').select('*, warehouses(name), stock_count_items(count)', { count: 'exact' }).eq('organization_id', orgId);
      if (f.estado) q = q.eq('status', f.estado as Enums<'stock_count_status'>);
      const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'number', header: 'Número', mobile: 'title', cell: (r) => <span className="font-medium text-ink">{r.number}</span> },
    { key: 'warehouse', header: 'Depósito', mobile: 'subtitle', cell: (r) => r.warehouses?.name },
    { key: 'items', header: 'Productos', align: 'right', mobile: 'meta', cell: (r) => r.stock_count_items?.[0]?.count ?? 0 },
    { key: 'date', header: 'Iniciado', mobile: 'meta', cell: (r) => formatDate(r.created_at, fmt) },
    { key: 'posted', header: 'Aplicado', mobile: 'hidden', cell: (r) => (r.posted_at ? formatDate(r.posted_at, fmt) : '—') },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => <Badge tone={COUNT_STATUS[r.status].tone}>{COUNT_STATUS[r.status].label}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="Inventarios físicos"
        description="Conteos del stock real. Al aplicarlos, cada diferencia se registra como un ajuste con su motivo."
        actions={
          can('inventory.count') && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              Nuevo conteo
            </Button>
          )
        }
      />
      <Panel>
        <Toolbar>
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            {Object.entries(COUNT_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Inventarios físicos"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/inventario/conteos/${r.id}`}
          rowLabel={(r) => `Ver conteo ${r.number}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={<EmptyState title="Todavía no hay conteos" description="Un conteo toma la foto del stock y te permite cargar lo que hay realmente." />}
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
      {creating && <NewCountDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function NewCountDialog({ onClose }: { onClose: () => void }) {
  const { orgId } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const warehouses = useWarehouses();
  const categories = useCategories();
  const [warehouseId, setWarehouseId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!warehouseId) return setError('Elegí el depósito a contar.');
    setSaving(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('create_stock_count', {
      p_organization_id: orgId,
      p_warehouse_id: warehouseId,
      p_category_id: categoryId || undefined,
      p_notes: notes.trim() || undefined,
    });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    toast.success(`Conteo ${data.number} iniciado.`);
    await qc.invalidateQueries({ queryKey: ['counts', orgId] });
    navigate(`/inventario/conteos/${data.id}`);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Nuevo inventario físico"
      description="Se toma la lista de productos activos del depósito (o de una categoría) para que cargues lo contado."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            Iniciar conteo
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Depósito" required>
          {(f) => (
            <Select {...f} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              <option value="">Elegí un depósito</option>
              {warehouses.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Categoría" hint="Opcional: para conteos parciales o cíclicos.">
          {(f) => (
            <Select {...f} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Todas las categorías</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryPath(c.id, categories.data)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Notas">{(f) => <Textarea {...f} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
