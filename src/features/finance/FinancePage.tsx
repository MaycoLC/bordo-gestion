import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Minus, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { formatDate, formatMoney, isoDate, toNumber } from '@/lib/format';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { periodNote } from '@/lib/periods';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useBranches, useFinanceCategories } from '@/features/shared/lookups';
import { PageHeader, Panel, Stat } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input, Select } from '@/components/ui/form';
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import { ColumnChart } from '@/components/charts/charts';
import type { Enums, Tables } from '@/types/database';
import { PAYMENT_METHODS } from './PaymentDialog';

type Kind = Enums<'finance_kind'>;
const FILTERS = ['q', 'tipo', 'categoria', 'desde', 'hasta'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;
type Transaction = Tables<'finance_transactions'>;

function monthStart(timeZone: string): string {
  return `${isoDate(new Date(), timeZone).slice(0, 7)}-01`;
}

function transactionsQuery(orgId: string, f: Filters, range: { from: string; to: string }, withCount = false) {
  let q = supabase
    .from('finance_transactions')
    .select('*, finance_categories(name), branches(name)', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId)
    .is('deleted_at', null)
    .gte('occurred_on', range.from)
    .lte('occurred_on', range.to);
  if (f.tipo) q = q.eq('kind', f.tipo as Kind);
  if (f.categoria) q = q.eq('category_id', f.categoria);
  if (f.q) q = q.ilike('description', ilikePattern(f.q));
  return q;
}

const referenceHref = (type: string | null, id: string | null) =>
  !type || !id ? null : type === 'sales_order' ? `/ventas/pedidos/${id}` : type === 'purchase_order' ? `/compras/ordenes/${id}` : null;

export default function FinancePage() {
  const { orgId, fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useFinanceCategories();
  const { values: f, page, set, setMany, hrefFor, clear } = useUrlFilters(FILTERS);
  const range = { from: f.desde || monthStart(fmt.timeZone), to: f.hasta || isoDate(new Date(), fmt.timeZone) };
  const [editing, setEditing] = useState<{ kind: Kind; row?: Transaction } | null>(null);
  const [managing, setManaging] = useState(false);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);
  const [exporting, setExporting] = useState(false);
  const [from, to] = pageRange(page);
  const canWrite = can('finance.write');

  const list = useQuery({
    queryKey: ['finance', orgId, 'list', f, range, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, count, error } = await transactionsQuery(orgId, f, range, true)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });
  const period = useQuery({
    queryKey: ['finance', orgId, 'period', range],
    queryFn: async () => {
      const rows = unwrap(await supabase.rpc('report_finance_by_month', { p_organization_id: orgId, p_from: range.from, p_to: range.to }));
      const income = rows.reduce((a, r) => a + toNumber(r.income), 0);
      const expense = rows.reduce((a, r) => a + toNumber(r.expense), 0);
      return { income, expense, balance: income - expense };
    },
  });
  const yearly = useQuery({
    queryKey: ['finance', orgId, 'yearly'],
    queryFn: async () => {
      const end = new Date();
      const start = new Date(end.getFullYear(), end.getMonth() - 11, 1);
      return unwrap(
        await supabase.rpc('report_finance_by_month', { p_organization_id: orgId, p_from: isoDate(start, fmt.timeZone), p_to: isoDate(end, fmt.timeZone) }),
      );
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('finance_transactions').update({ deleted_at: new Date().toISOString() }).eq('id', id)),
    onSuccess: async () => {
      toast.success('Movimiento eliminado.');
      await qc.invalidateQueries({ queryKey: ['finance', orgId] });
    },
    onError: (e) => toast.error(e),
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchAllPages((a, b) => transactionsQuery(orgId, f, range).order('occurred_on').order('id').range(a, b));
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`finanzas-${range.from}-a-${range.to}.csv`, rows, [
        { header: 'Fecha', value: (r) => r.occurred_on },
        { header: 'Tipo', value: (r) => (r.kind === 'income' ? 'Ingreso' : 'Egreso') },
        { header: 'Categoría', value: (r) => r.finance_categories?.name },
        { header: 'Descripción', value: (r) => r.description },
        { header: 'Medio de pago', value: (r) => (r.payment_method ? PAYMENT_METHODS[r.payment_method as keyof typeof PAYMENT_METHODS] : '') },
        { header: 'Sucursal', value: (r) => r.branches?.name },
        { header: 'Moneda', value: (r) => r.currency },
        { header: 'Importe', value: (r) => (r.kind === 'income' ? 1 : -1) * toNumber(r.amount) },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'date', header: 'Fecha', mobile: 'meta', cell: (r) => formatDate(r.occurred_on, fmt) },
    {
      key: 'description',
      header: 'Descripción',
      mobile: 'title',
      cell: (r) => {
        const href = referenceHref(r.reference_type, r.reference_id);
        return href ? (
          <Link to={href} className="relative z-[1] text-ink hover:text-wine hover:underline">
            {r.description}
          </Link>
        ) : (
          r.description
        );
      },
    },
    { key: 'category', header: 'Categoría', mobile: 'subtitle', cell: (r) => r.finance_categories?.name },
    { key: 'method', header: 'Medio', mobile: 'hidden', cell: (r) => (r.payment_method ? PAYMENT_METHODS[r.payment_method as keyof typeof PAYMENT_METHODS] : '—') },
    {
      key: 'amount',
      header: 'Importe',
      align: 'right',
      mobile: 'badge',
      cell: (r) => (
        <span className={r.kind === 'income' ? 'font-medium text-ok' : 'font-medium text-ink'}>
          <span className="sr-only">{r.kind === 'income' ? 'Ingreso' : 'Egreso'} </span>
          {r.kind === 'income' ? '+' : '−'}
          {formatMoney(r.amount, { ...fmt, currency: r.currency })}
        </span>
      ),
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: 'Acciones',
            align: 'right' as const,
            mobile: 'meta' as const,
            cell: (r: Row) => (
              <span className="inline-flex gap-1">
                <IconButton label={`Editar ${r.description}`} onClick={() => setEditing({ kind: r.kind, row: r })}>
                  <Pencil className="size-4" aria-hidden />
                </IconButton>
                <IconButton label={`Eliminar ${r.description}`} onClick={() => setToDelete(r)}>
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </span>
            ),
          },
        ]
      : []),
  ];

  const monthLabel = (d: string) => new Intl.DateTimeFormat(fmt.locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const filtered = Boolean(f.q || f.tipo || f.categoria);

  return (
    <>
      <PageHeader
        title="Finanzas"
        description="Ingresos y egresos internos para seguir la caja y el resultado. No reemplaza la contabilidad ni emite comprobantes fiscales."
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {canWrite && (
              <>
                <Button variant="secondary" icon={<Tags className="size-4" aria-hidden />} onClick={() => setManaging(true)}>
                  Categorías
                </Button>
                <Button variant="secondary" icon={<Minus className="size-4" aria-hidden />} onClick={() => setEditing({ kind: 'expense' })}>
                  Egreso
                </Button>
                <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing({ kind: 'income' })}>
                  Ingreso
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="space-y-5">
        <Panel>
          <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-3 [&>*]:bg-white">
            <Stat label="Ingresos del período" value={period.isPending ? '…' : formatMoney(period.data?.income ?? 0, fmt)} />
            <Stat label="Egresos del período" value={period.isPending ? '…' : formatMoney(period.data?.expense ?? 0, fmt)} />
            <Stat
              label="Resultado"
              value={period.isPending ? '…' : formatMoney(period.data?.balance ?? 0, fmt)}
              tone={(period.data?.balance ?? 0) < 0 ? 'danger' : 'default'}
              hint={`${formatDate(range.from, fmt)} al ${formatDate(range.to, fmt)}`}
            />
          </div>
        </Panel>

        <Panel>
          {yearly.isPending ? (
            <LoadingBlock height="h-64" />
          ) : yearly.isError ? (
            <ErrorState message={errorMessage(yearly.error)} onRetry={() => void yearly.refetch()} />
          ) : (
            <ColumnChart
              title="Ingresos y egresos de los últimos 12 meses"
              description="Movimientos registrados en Finanzas, por mes."
              series={[
                { key: 'income', label: 'Ingresos' },
                { key: 'expense', label: 'Egresos' },
              ]}
              data={yearly.data.map((r) => {
                const today = isoDate(new Date(), fmt.timeZone);
                return {
                  label: monthLabel(r.period),
                  partial: periodNote(r.period, 'month', { from: yearly.data[0].period, to: today }, today),
                  values: { income: toNumber(r.income), expense: toNumber(r.expense) },
                };
              })}
              formatValue={(n) => formatMoney(n, fmt, true)}
            />
          )}
        </Panel>

        <Panel>
          <Toolbar>
            <SearchBox label="Buscar movimiento" placeholder="Descripción" value={f.q} onChange={(v) => set('q', v)} />
            <FilterSelect label="Tipo" value={f.tipo} onChange={(v) => setMany({ tipo: v, categoria: '' })}>
              <option value="">Ingresos y egresos</option>
              <option value="income">Ingresos</option>
              <option value="expense">Egresos</option>
            </FilterSelect>
            <FilterSelect label="Categoría" value={f.categoria} onChange={(v) => set('categoria', v)}>
              <option value="">Todas las categorías</option>
              {categories.data
                ?.filter((c) => !f.tipo || c.kind === f.tipo)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </FilterSelect>
            <DateRange from={range.from} to={range.to} onChange={(r) => setMany({ desde: r.from, hasta: r.to })} required />
          </Toolbar>
          <DataTable
            caption="Movimientos de finanzas"
            rows={list.data?.rows}
            columns={columns}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error) : null}
            onRetry={() => void list.refetch()}
            empty={
              filtered ? (
                <EmptyState
                  title="Ningún movimiento coincide con los filtros"
                  action={
                    <Button variant="secondary" size="sm" onClick={clear}>
                      Quitar filtros
                    </Button>
                  }
                />
              ) : (
                <EmptyState title="Sin movimientos en el período" description="Registrá ingresos y egresos, o cobros y pagos desde pedidos y órdenes de compra." />
              )
            }
            footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
          />
        </Panel>
      </div>

      {editing && <TransactionDialog kind={editing.kind} row={editing.row} onClose={() => setEditing(null)} />}
      {managing && <CategoriesDialog onClose={() => setManaging(false)} />}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => (toDelete ? remove.mutateAsync(toDelete.id) : undefined)}
        title="Eliminar movimiento"
        description={`Se elimina "${toDelete?.description ?? ''}" de los registros. Queda en la auditoría.`}
        confirmLabel="Eliminar"
      />
    </>
  );
}

function TransactionDialog({ kind: initialKind, row, onClose }: { kind: Kind; row?: Transaction; onClose: () => void }) {
  const { orgId, org, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useFinanceCategories();
  const branches = useBranches();
  const [kind, setKind] = useState<Kind>(row?.kind ?? initialKind);
  const [categoryId, setCategoryId] = useState(row?.category_id ?? '');
  const [amount, setAmount] = useState(row ? String(row.amount) : '');
  const [date, setDate] = useState(row?.occurred_on ?? isoDate(new Date(), fmt.timeZone));
  const [description, setDescription] = useState(row?.description ?? '');
  const [method, setMethod] = useState(row?.payment_method ?? '');
  const [branchId, setBranchId] = useState(row?.branch_id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const options = (categories.data ?? []).filter((c) => c.kind === kind);
  const chosen = options.some((c) => c.id === categoryId) ? categoryId : (options[0]?.id ?? '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = toNumber(amount);
    if (!(value > 0)) return setError('Ingresá un importe mayor a cero.');
    if (!chosen) return setError('Creá una categoría para este tipo de movimiento.');
    if (description.trim().length < 2) return setError('Ingresá una descripción.');
    setSaving(true);
    const payload = {
      kind,
      category_id: chosen,
      amount: value,
      occurred_on: date,
      description: description.trim(),
      payment_method: method || null,
      branch_id: branchId || null,
    };
    const result = row
      ? await supabase.from('finance_transactions').update(payload).eq('id', row.id)
      : await supabase.from('finance_transactions').insert({ ...payload, organization_id: orgId, currency: org?.currency ?? fmt.currency });
    setSaving(false);
    if (result.error) return setError(errorMessage(result.error));
    toast.success(row ? 'Movimiento actualizado.' : kind === 'income' ? 'Ingreso registrado.' : 'Egreso registrado.');
    await qc.invalidateQueries({ queryKey: ['finance', orgId] });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? 'Editar movimiento' : kind === 'income' ? 'Nuevo ingreso' : 'Nuevo egreso'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="finance-form" loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="finance-form" onSubmit={submit} noValidate className="space-y-4">
        {!row?.reference_type && (
          <fieldset>
            <legend className="text-[13px] font-medium text-graphite">Tipo</legend>
            <div className="mt-2 flex gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="fin-kind" className="size-4 accent-wine" checked={kind === 'income'} onChange={() => setKind('income')} />
                Ingreso
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="fin-kind" className="size-4 accent-wine" checked={kind === 'expense'} onChange={() => setKind('expense')} />
                Egreso
              </label>
            </div>
          </fieldset>
        )}
        <FormGrid>
          <Field label={`Importe (${row?.currency ?? org?.currency ?? fmt.currency})`} required>
            {(f) => <Input {...f} type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <Field label="Fecha" required>
            {(f) => <Input {...f} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Categoría" required>
            {(f) => (
              <Select {...f} value={chosen} onChange={(e) => setCategoryId(e.target.value)}>
                {options.length === 0 && <option value="">Sin categorías</option>}
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Medio de pago">
            {(f) => (
              <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">Sin especificar</option>
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Descripción" required className="sm:col-span-2">
            {(f) => <Input {...f} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
          <Field label="Sucursal" hint="Opcional, para separar resultados por sucursal.">
            {(f) => (
              <Select {...f} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">Toda la empresa</option>
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </FormGrid>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useFinanceCategories();
  const [kind, setKind] = useState<Kind>('expense');
  const [name, setName] = useState('');
  const [operating, setOperating] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: ['finance-categories', orgId] });

  const add = useMutation({
    mutationFn: async () => {
      if (name.trim().length < 2) throw new Error('Ingresá un nombre de al menos 2 caracteres.');
      unwrap(await supabase.from('finance_categories').insert({ organization_id: orgId, kind, name: name.trim(), is_operating: operating }));
    },
    onSuccess: async () => {
      setName('');
      setError(null);
      toast.success('Categoría creada.');
      await invalidate();
    },
    onError: (e) => setError(e instanceof Error && !('code' in e) ? e.message : errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('finance_categories').update({ deleted_at: new Date().toISOString() }).eq('id', id)),
    onSuccess: async () => {
      toast.success('Categoría eliminada. Los movimientos existentes la conservan.');
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });

  return (
    <Dialog open onClose={onClose} variant="sheet" size="lg" title="Categorías de finanzas" description="Ordenan ingresos y egresos. Las no operativas quedan fuera del resultado operativo.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
        noValidate
        className="mb-5 space-y-3 rounded-[var(--radius-panel)] border border-line p-4"
      >
        <FormGrid>
          <Field label="Tipo">
            {(f) => (
              <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="expense">Egreso</option>
                <option value="income">Ingreso</option>
              </Select>
            )}
          </Field>
          <Field label="Nombre" required>
            {(f) => <Input {...f} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </FormGrid>
        <Checkbox checked={operating} onChange={(e) => setOperating(e.target.checked)} label="Operativa" description="Forma parte del resultado operativo del negocio." />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="sm" loading={add.isPending}>
          Agregar categoría
        </Button>
      </form>
      {categories.isPending ? (
        <LoadingBlock height="h-24" />
      ) : categories.isError ? (
        <ErrorState message={errorMessage(categories.error)} onRetry={() => void categories.refetch()} />
      ) : (
        (['income', 'expense'] as const).map((k) => (
          <section key={k} className="mb-4">
            <h3 className="mb-2 text-sm font-semibold">{k === 'income' ? 'Ingresos' : 'Egresos'}</h3>
            <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line">
              {categories.data
                .filter((c) => c.kind === k)
                .map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="flex-1 text-sm">{c.name}</span>
                    {!c.is_operating && <Badge>No operativa</Badge>}
                    <IconButton label={`Eliminar categoría ${c.name}`} onClick={() => remove.mutate(c.id)} disabled={remove.isPending}>
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </Dialog>
  );
}
