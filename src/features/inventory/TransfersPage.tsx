import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { TRANSFER_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import type { Enums } from '@/types/database';
import { TRANSFER_SELECT } from './shared';


export default function TransfersPage() {
  const { orgId, fmt, can } = useOrg();
  const { values: f, page, set, hrefFor } = useUrlFilters(['estado'] as const);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['transfers', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase.from('stock_transfers').select(TRANSFER_SELECT, { count: 'exact' }).eq('organization_id', orgId);
      if (f.estado) q = q.eq('status', f.estado as Enums<'transfer_status'>);
      const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'number', header: 'Número', mobile: 'title', cell: (r) => <span className="font-medium text-ink">{r.number}</span> },
    {
      key: 'route',
      header: 'Origen → destino',
      mobile: 'subtitle',
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {r.from?.name} <ArrowRight className="size-3.5 text-zinc-400" aria-label="hacia" /> {r.to?.name}
        </span>
      ),
    },
    { key: 'items', header: 'Productos', align: 'right', mobile: 'meta', cell: (r) => r.stock_transfer_items?.[0]?.count ?? 0 },
    { key: 'date', header: 'Creada', mobile: 'meta', cell: (r) => formatDate(r.created_at, fmt) },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => <Badge tone={TRANSFER_STATUS[r.status].tone}>{TRANSFER_STATUS[r.status].label}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="Transferencias"
        description="Movimiento de mercadería entre depósitos: se compromete al crearla, sale al despacharla y entra al recibirla."
        actions={
          can('inventory.transfer') && (
            <ButtonLink to="/inventario/transferencias/nueva" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
              Nueva transferencia
            </ButtonLink>
          )
        }
      />
      <Panel>
        <Toolbar>
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            {Object.entries(TRANSFER_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Transferencias"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/inventario/transferencias/${r.id}`}
          rowLabel={(r) => `Ver transferencia ${r.number}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={<EmptyState title={f.estado ? 'No hay transferencias en ese estado' : 'Todavía no hay transferencias'} />}
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}
