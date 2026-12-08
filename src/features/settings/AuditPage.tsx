import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ScrollText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { daysAgo, formatDateTime, isoDate, nextDate, startOfDayInZone } from '@/lib/format';
import { pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { DateRange, FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Json } from '@/types/database';
import { ACTION_LABELS, ENTITY_LABELS } from './shared';
import { useSettingsTabs } from './SettingsPage';

const FILTERS = ['entidad', 'accion', 'usuario', 'desde', 'hasta'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

function auditQuery(orgId: string, f: Filters, range: { from: string; to: string }, timeZone: string, withCount = false) {
  let q = supabase
    .from('audit_logs')
    .select('id, actor_id, action, entity_type, entity_id, summary, changes, created_at', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId)
    .gte('created_at', startOfDayInZone(range.from, timeZone))
    .lt('created_at', startOfDayInZone(nextDate(range.to), timeZone));
  if (f.entidad) q = q.eq('entity_type', f.entidad);
  if (f.accion) q = q.eq('action', f.accion);
  if (f.usuario) q = q.eq('actor_id', f.usuario);
  return q;
}

/** Resumen legible de los cambios (los datos personales ya llegan redactados desde la base). */
function describeChanges(action: string, changes: Json | null): string {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return '';
  const keys = Object.keys(changes).filter((k) => !['id', 'organization_id', 'created_at', 'updated_at', 'created_by'].includes(k));
  if (action === 'update') return `Campos: ${keys.join(', ')}`;
  return '';
}

export default function AuditPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const tabs = useSettingsTabs();
  const members = useMemberNames();
  const { values: f, page, set, setMany, hrefFor, clear } = useUrlFilters(FILTERS);
  const range = { from: f.desde || daysAgo(29, fmt.timeZone), to: f.hasta || isoDate(new Date(), fmt.timeZone) };
  const [from, to] = pageRange(page);
  const [exporting, setExporting] = useState(false);

  const list = useQuery({
    queryKey: ['audit', orgId, f, range, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, count, error } = await auditQuery(orgId, f, range, fmt.timeZone, true).order('created_at', { ascending: false }).range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  const who = (id: string | null) => (id ? (members.data?.get(id) ?? 'Usuario') : 'Sistema');

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchAllPages((a, b) =>
        auditQuery(orgId, f, range, fmt.timeZone).order('created_at', { ascending: false }).order('id').range(a, b),
      );
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`auditoria-${range.from}-a-${range.to}`, rows, [
        { header: 'Fecha', value: (r) => r.created_at },
        { header: 'Usuario', value: (r) => who(r.actor_id) },
        { header: 'Acción', value: (r) => ACTION_LABELS[r.action] ?? r.action },
        { header: 'Entidad', value: (r) => ENTITY_LABELS[r.entity_type] ?? r.entity_type },
        { header: 'ID', value: (r) => r.entity_id },
        { header: 'Detalle', value: (r) => r.summary ?? describeChanges(r.action, r.changes) },
        { header: 'Cambios (JSON)', value: (r) => (r.changes ? JSON.stringify(r.changes) : '') },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'date', header: 'Fecha', mobile: 'meta', cell: (r) => <span className="whitespace-nowrap">{formatDateTime(r.created_at, fmt)}</span> },
    { key: 'actor', header: 'Usuario', mobile: 'subtitle', cell: (r) => who(r.actor_id) },
    {
      key: 'what',
      header: 'Registro',
      mobile: 'title',
      cell: (r) => (
        <span>
          {ENTITY_LABELS[r.entity_type] ?? r.entity_type}
          {r.entity_id && <span className="ml-1.5 font-mono text-[11px] text-zinc-500">{r.entity_id.slice(0, 8)}</span>}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Acción',
      mobile: 'badge',
      cell: (r) => <Badge tone={r.action === 'delete' ? 'danger' : r.action === 'insert' ? 'ok' : 'neutral'}>{ACTION_LABELS[r.action] ?? r.action}</Badge>,
    },
    {
      key: 'detail',
      header: 'Detalle',
      mobile: 'meta',
      className: 'max-w-md',
      cell: (r) => {
        const text = r.summary ?? describeChanges(r.action, r.changes);
        return r.changes ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-zinc-700 hover:text-ink">{text || 'Ver datos'}</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-zinc-50 p-2 text-[11px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              {JSON.stringify(r.changes, null, 2)}
            </pre>
          </details>
        ) : (
          text || '—'
        );
      },
    },
  ];

  const filtered = Boolean(f.entidad || f.accion || f.usuario);

  return (
    <>
      <PageHeader
        title="Auditoría"
        description="Quién hizo qué y cuándo. El registro no se puede modificar ni borrar; los datos personales aparecen como «[redactado]»."
        actions={
          can('reports.export') && (
            <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
              Exportar CSV
            </Button>
          )
        }
      />
      <TabNav label="Secciones de configuración" items={tabs} />
      <Panel>
        <Toolbar>
          <FilterSelect label="Registro" value={f.entidad} onChange={(v) => set('entidad', v)}>
            <option value="">Todos los registros</option>
            {Object.entries(ENTITY_LABELS)
              .filter(([k]) => k !== 'customer')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </FilterSelect>
          <FilterSelect label="Acción" value={f.accion} onChange={(v) => set('accion', v)}>
            <option value="">Todas las acciones</option>
            {Object.entries(ACTION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Usuario" value={f.usuario} onChange={(v) => set('usuario', v)}>
            <option value="">Todos los usuarios</option>
            {[...(members.data ?? new Map<string, string>())].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </FilterSelect>
          <DateRange from={range.from} to={range.to} onChange={(r) => setMany({ desde: r.from, hasta: r.to })} required />
        </Toolbar>
        <DataTable
          caption="Registro de auditoría"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => String(r.id)}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <EmptyState
                title="No hay registros con esos filtros"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState icon={<ScrollText />} title="Sin actividad registrada en el período" />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}
