import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Eye, EyeOff, Printer, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDateTime, formatNumber, toNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { COUNT_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import { PrintHeader } from '@/components/shell/PrintHeader';
import { VARIANT_EMBED, variantLabel } from './shared';

type SaveState = 'saving' | 'saved' | 'error';

export default function CountDetailPage() {
  const { countId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [blind, setBlind] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [action, setAction] = useState<'post' | 'cancel' | null>(null);

  const count = useQuery({
    queryKey: ['count', countId],
    queryFn: async () => unwrap(await supabase.from('stock_counts').select('*, warehouses(name)').eq('id', countId).single()),
  });
  const items = useQuery({
    queryKey: ['count-items', countId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('stock_count_items')
          .select(`id, variant_id, expected_qty, counted_qty, difference, counted_at, ${VARIANT_EMBED}`)
          .eq('count_id', countId)
          .order('id'),
      ),
  });

  const rows = useMemo(() => {
    const list = (items.data ?? []).map((i) => ({
      ...i,
      label: variantLabel(i.product_variants),
      sku: i.product_variants?.sku ?? '',
    }));
    const t = search.trim().toLowerCase();
    return (t ? list.filter((r) => r.label.toLowerCase().includes(t) || r.sku.toLowerCase().includes(t)) : list).sort((a, b) => a.label.localeCompare(b.label));
  }, [items.data, search]);

  const save = useMutation({
    mutationFn: async ({ id, value }: { id: string; value: number | null }) =>
      unwrap(await supabase.from('stock_count_items').update({ counted_qty: value }).eq('id', id)),
  });

  const commit = (id: string, raw: string, previous: number | null) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      setSaveState((s) => ({ ...s, [id]: 'error' }));
      return;
    }
    if (value === previous) return;
    setSaveState((s) => ({ ...s, [id]: 'saving' }));
    save.mutate(
      { id, value },
      {
        onSuccess: () => {
          setSaveState((s) => ({ ...s, [id]: 'saved' }));
          void qc.invalidateQueries({ queryKey: ['count-items', countId] });
        },
        onError: (e) => {
          setSaveState((s) => ({ ...s, [id]: 'error' }));
          toast.error(e);
        },
      },
    );
  };

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['count', countId] }),
      qc.invalidateQueries({ queryKey: ['count-items', countId] }),
      qc.invalidateQueries({ queryKey: ['counts', orgId] }),
      qc.invalidateQueries({ queryKey: ['stock', orgId] }),
    ]);

  const post = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('post_stock_count', { p_count_id: countId })),
    onSuccess: async () => {
      toast.success('Conteo aplicado: las diferencias se registraron como ajustes.');
      await refresh();
    },
    onError: (e) => toast.error(e),
  });
  const cancel = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('cancel_stock_count', { p_count_id: countId })),
    onSuccess: async () => {
      toast.success('Conteo cancelado.');
      await refresh();
    },
    onError: (e) => toast.error(e),
  });

  if (count.isPending) return <LoadingBlock />;
  if (count.isError) return <ErrorState message={errorMessage(count.error)} onRetry={() => void count.refetch()} />;
  const c = count.data;
  const editable = c.status === 'draft' && can('inventory.count');
  const all = items.data ?? [];
  const counted = all.filter((i) => i.counted_qty !== null).length;
  const withDiff = all.filter((i) => i.counted_qty !== null && toNumber(i.counted_qty) !== toNumber(i.expected_qty));
  const showExpected = !blind || c.status !== 'draft';

  return (
    <>
      <PrintHeader title="Planilla de inventario físico" number={c.number} />
      <PageHeader
        title={`Inventario físico ${c.number}`}
        description={`${c.warehouses?.name} · iniciado ${formatDateTime(c.created_at, fmt)}${c.posted_at ? ` · aplicado ${formatDateTime(c.posted_at, fmt)}` : ''}`}
        meta={<Badge tone={COUNT_STATUS[c.status].tone}>{COUNT_STATUS[c.status].label}</Badge>}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
              Imprimir planilla
            </Button>
            {c.status === 'draft' && can('inventory.count') && (
              <Button variant="danger" icon={<XCircle className="size-4" aria-hidden />} onClick={() => setAction('cancel')}>
                Cancelar
              </Button>
            )}
            {c.status === 'draft' && can('inventory.adjust') && (
              <Button icon={<CheckCheck className="size-4" aria-hidden />} disabled={counted === 0} onClick={() => setAction('post')}>
                Aplicar ajustes
              </Button>
            )}
          </>
        }
      />

      {c.status === 'draft' && (
        <div className="no-print mb-4 grid gap-3 sm:grid-cols-3">
          <Progress label="Contados" value={counted} total={all.length} />
          <div className="rounded-[var(--radius-panel)] border border-line bg-white p-4">
            <p className="text-[13px] text-zinc-600">Con diferencias</p>
            <p className="num text-2xl font-semibold text-ink">{showExpected ? withDiff.length : '—'}</p>
          </div>
          <div className="flex items-center rounded-[var(--radius-panel)] border border-line bg-white p-4">
            <Button variant="ghost" size="sm" icon={blind ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />} onClick={() => setBlind((b) => !b)}>
              {blind ? 'Mostrar stock esperado' : 'Ocultar stock esperado (conteo ciego)'}
            </Button>
          </div>
        </div>
      )}
      {c.status === 'draft' && !can('inventory.adjust') && (
        <Callout className="no-print mb-4">Cargá las cantidades contadas. Aplicar los ajustes lo hace alguien con permiso de ajustes de stock.</Callout>
      )}

      <Panel>
        <Toolbar className="no-print">
          <SearchBox label="Buscar en el conteo" placeholder="Nombre, SKU o escaneá el código" value={search} onChange={setSearch} />
        </Toolbar>
        {items.isPending ? (
          <LoadingBlock height="h-40" />
        ) : items.isError ? (
          <ErrorState message="No se pudieron cargar los productos." onRetry={() => void items.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={search ? 'Ningún producto coincide' : 'El conteo no tiene productos'} className="py-10" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Productos del conteo</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs text-zinc-500">
                  <th scope="col" className="px-4 py-2 font-medium">Producto</th>
                  {showExpected && <th scope="col" className="px-3 py-2 text-right font-medium">Esperado</th>}
                  <th scope="col" className="px-3 py-2 text-right font-medium">Contado</th>
                  {showExpected && <th scope="col" className="px-4 py-2 text-right font-medium">Diferencia</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const draft = drafts[r.id] ?? (r.counted_qty === null ? '' : String(r.counted_qty));
                  const diff = r.counted_qty === null ? null : toNumber(r.counted_qty) - toNumber(r.expected_qty);
                  const state = saveState[r.id];
                  return (
                    <tr key={r.id} className="border-b border-line last:border-0">
                      <th scope="row" className="px-4 py-2 text-left font-normal">
                        <span className="block font-medium text-ink">{r.label}</span>
                        <span className="block text-xs text-zinc-500">{r.sku}</span>
                      </th>
                      {showExpected && <td className="num px-3 py-2 text-right">{formatNumber(r.expected_qty, fmt)}</td>}
                      <td className="px-3 py-2 text-right">
                        {editable ? (
                          <span className="inline-flex items-center gap-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="any"
                              aria-label={`Cantidad contada de ${r.label}`}
                              aria-invalid={state === 'error' || undefined}
                              value={draft}
                              onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                              onBlur={(e) => commit(r.id, e.target.value, r.counted_qty === null ? null : toNumber(r.counted_qty))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                              }}
                              className="num h-9 w-24 rounded-[var(--radius-control)] border border-line px-2 text-right hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none aria-[invalid=true]:border-danger"
                            />
                            <span className="w-16 text-left text-xs" aria-live="polite">
                              {state === 'saving' && <span className="text-zinc-500">Guardando…</span>}
                              {state === 'saved' && <span className="text-ok">Guardado</span>}
                              {state === 'error' && <span className="text-danger">Revisar</span>}
                            </span>
                          </span>
                        ) : (
                          <span className="num">{r.counted_qty === null ? '—' : formatNumber(r.counted_qty, fmt)}</span>
                        )}
                      </td>
                      {showExpected && (
                        <td className={cn('num px-4 py-2 text-right font-medium', diff === null ? 'text-zinc-400' : diff > 0 ? 'text-ok' : diff < 0 ? 'text-danger' : 'text-zinc-500')}>
                          {diff === null ? '—' : `${diff > 0 ? '+' : ''}${formatNumber(diff, fmt)}`}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <ConfirmDialog
        open={action === 'post'}
        onClose={() => setAction(null)}
        onConfirm={() => post.mutateAsync()}
        tone="primary"
        title={`Aplicar ${c.number}`}
        description={
          <>
            <p>
              Se van a registrar <strong>{withDiff.length}</strong> ajustes por diferencias. Los productos sin cantidad cargada ({all.length - counted}) no se
              modifican.
            </p>
            <p className="mt-2">La diferencia se calcula contra el stock al momento de aplicar. No se puede deshacer.</p>
          </>
        }
        confirmLabel="Aplicar ajustes"
      />
      <ConfirmDialog
        open={action === 'cancel'}
        onClose={() => setAction(null)}
        onConfirm={() => cancel.mutateAsync()}
        title={`Cancelar ${c.number}`}
        description="Se descartan las cantidades cargadas y el stock no cambia."
        confirmLabel="Cancelar conteo"
      />
    </>
  );
}

function Progress({ label, value, total }: { label: string; value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="rounded-[var(--radius-panel)] border border-line bg-white p-4">
      <p className="text-[13px] text-zinc-600">{label}</p>
      <p className="num text-2xl font-semibold text-ink">
        {value} <span className="text-base font-normal text-zinc-500">de {total}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100" role="progressbar" aria-label={`${label}: ${pct}%`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-wine" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
