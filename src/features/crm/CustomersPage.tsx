import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { formatDate } from '@/lib/format';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { CUSTOMER_STATUS } from '@/features/shared/labels';
import { useMemberNames } from '@/features/shared/lookups';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';
import { CustomerDialog } from './CustomerDialog';

const FILTERS = ['q', 'estado', 'responsable', 'segmento'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

function customersQuery(orgId: string, f: Filters, userId: string | undefined, withCount = false) {
  let q = supabase
    .from('customers')
    .select('id, kind, name, legal_name, tax_id, email, phone, city, segment, status, assigned_to, anonymized_at, created_at', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId)
    .is('deleted_at', null);
  if (f.q) {
    const p = ilikePattern(f.q);
    q = q.or(`name.ilike.${p},legal_name.ilike.${p},tax_id.ilike.${p},email.ilike.${p},phone.ilike.${p}`);
  }
  if (f.estado) q = q.eq('status', f.estado as Enums<'customer_status'>);
  if (f.responsable === 'yo' && userId) q = q.eq('assigned_to', userId);
  else if (f.responsable === 'nadie') q = q.is('assigned_to', null);
  if (f.segmento) q = q.ilike('segment', ilikePattern(f.segmento));
  return q;
}

export default function CustomersPage() {
  const { orgId, fmt, can } = useOrg();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const members = useMemberNames();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['customers', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, count, error } = await customersQuery(orgId, f, user?.id, true).order('name').range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchAllPages((a, b) => customersQuery(orgId, f, user?.id).order('name').order('id').range(a, b));
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`clientes-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'Nombre', value: (r) => r.name },
        { header: 'Razón social', value: (r) => r.legal_name },
        { header: 'CUIT / DNI', value: (r) => r.tax_id },
        { header: 'Email', value: (r) => r.email },
        { header: 'Teléfono', value: (r) => r.phone },
        { header: 'Ciudad', value: (r) => r.city },
        { header: 'Segmento', value: (r) => r.segment },
        { header: 'Estado', value: (r) => CUSTOMER_STATUS[r.status].label },
        { header: 'Responsable', value: (r) => (r.assigned_to ? members.data?.get(r.assigned_to) : '') },
        { header: 'Alta', value: (r) => r.created_at.slice(0, 10) },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'name', header: 'Cliente', mobile: 'title', cell: (r) => r.name },
    { key: 'contact', header: 'Contacto', mobile: 'subtitle', cell: (r) => [r.email, r.phone].filter(Boolean).join(', ') || '—' },
    { key: 'city', header: 'Ciudad', mobile: 'meta', cell: (r) => r.city || '—' },
    { key: 'segment', header: 'Segmento', mobile: 'meta', cell: (r) => r.segment || '—' },
    { key: 'owner', header: 'Responsable', mobile: 'hidden', cell: (r) => (r.assigned_to ? (members.data?.get(r.assigned_to) ?? '—') : '—') },
    { key: 'since', header: 'Alta', mobile: 'hidden', cell: (r) => formatDate(r.created_at, fmt) },
    {
      key: 'status',
      header: 'Estado',
      mobile: 'badge',
      cell: (r) => (r.anonymized_at ? <Badge>Anonimizado</Badge> : <Badge tone={CUSTOMER_STATUS[r.status].tone}>{CUSTOMER_STATUS[r.status].label}</Badge>),
    },
  ];

  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Datos de contacto, historial de compras y seguimiento comercial."
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {can('customers.write') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
                Nuevo cliente
              </Button>
            )}
          </>
        }
      />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar cliente" placeholder="Nombre, CUIT, email o teléfono" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            {Object.entries(CUSTOMER_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Responsable" value={f.responsable} onChange={(v) => set('responsable', v)}>
            <option value="">Cualquier responsable</option>
            <option value="yo">Mis clientes</option>
            <option value="nadie">Sin asignar</option>
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Clientes"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/clientes/${r.id}`}
          rowLabel={(r) => `Ver cliente ${r.name}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <EmptyState
                title="Ningún cliente coincide con los filtros"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState icon={<Users />} title="Todavía no hay clientes" description="Cargá clientes para armar presupuestos y seguir su actividad." />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
      {creating && <CustomerDialog onClose={() => setCreating(false)} onSaved={(c) => navigate(`/clientes/${c.id}`)} />}
    </>
  );
}
