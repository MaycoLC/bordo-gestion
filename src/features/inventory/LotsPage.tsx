import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatNumber, isoDate, toNumber } from '@/lib/format';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useWarehouses } from '@/features/shared/lookups';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import { variantLabel } from './shared';

const WINDOWS = { vencidos: 'Vencidos', '30': 'Vencen en 30 días', '60': 'Vencen en 60 días', '90': 'Vencen en 90 días' } as const;

export default function LotsPage() {
  const { orgId, fmt } = useOrg();
  const toast = useToast();
  const warehouses = useWarehouses({ includeInactive: true });
  const { values: f, set } = useUrlFilters(['ventana', 'deposito'] as const);
  const today = isoDate(new Date(), fmt.timeZone);

  const lots = useQuery({
    queryKey: ['lots', orgId, f],
    queryFn: async () => {
      let q = supabase.from('v_lot_stock').select('*').eq('organization_id', orgId).gt('quantity', 0).not('expires_at', 'is', null);
      if (f.deposito) q = q.eq('warehouse_id', f.deposito);
      if (f.ventana === 'vencidos') q = q.lt('expires_at', today);
      else if (f.ventana) {
        const limit = new Date();
        limit.setDate(limit.getDate() + Number(f.ventana));
        q = q.gte('expires_at', today).lte('expires_at', isoDate(limit, fmt.timeZone));
      }
      const rows = unwrap(await q.order('expires_at', { ascending: true }).limit(500));
      const ids = [...new Set(rows.map((r) => r.variant_id).filter((v): v is string => Boolean(v)))];
      const variants = ids.length
        ? unwrap(await supabase.from('product_variants').select('id, sku, name, is_default, product_id, products(name)').in('id', ids))
        : [];
      const byId = new Map(variants.map((v) => [v.id, v]));
      return rows.map((r) => ({ ...r, variant: r.variant_id ? byId.get(r.variant_id) : undefined }));
    },
  });

  const refresh = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('refresh_expiry_alerts', { p_organization_id: orgId })),
    onSuccess: (n) => toast.success(n > 0 ? `Se generaron ${n} alertas de vencimiento.` : 'No hay lotes nuevos por vencer.'),
    onError: (e) => toast.error(e),
  });

  type Row = NonNullable<typeof lots.data>[number];
  const daysLeft = (d: string | null) => (d ? Math.round((new Date(`${d}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000) : null);
  const whName = (id: string | null) => warehouses.data?.find((w) => w.id === id)?.name ?? '—';

  const columns: Column<Row>[] = [
    {
      key: 'product',
      header: 'Producto',
      mobile: 'title',
      cell: (r) => (
        <span className="block min-w-0">
          {r.variant ? (
            <Link to={`/productos/${r.variant.product_id}`} className="block truncate font-medium text-ink hover:underline">
              {variantLabel(r.variant)}
            </Link>
          ) : (
            '—'
          )}
          <span className="block text-xs text-zinc-500">{r.variant?.sku}</span>
        </span>
      ),
    },
    { key: 'lot', header: 'Lote', mobile: 'subtitle', cell: (r) => r.lot_code ?? 'Sin código' },
    { key: 'warehouse', header: 'Depósito', mobile: 'meta', cell: (r) => whName(r.warehouse_id) },
    { key: 'qty', header: 'Cantidad', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.quantity, fmt) },
    { key: 'expires', header: 'Vence', mobile: 'meta', cell: (r) => formatDate(r.expires_at, fmt) },
    {
      key: 'status',
      header: 'Estado',
      mobile: 'badge',
      cell: (r) => {
        const d = daysLeft(r.expires_at);
        if (d === null) return null;
        if (d < 0) return <Badge tone="danger">Vencido</Badge>;
        if (d <= 30) return <Badge tone="warn">{d === 0 ? 'Vence hoy' : `${d} días`}</Badge>;
        return <Badge>{d} días</Badge>;
      },
    },
  ];

  const total = (lots.data ?? []).reduce((a, r) => a + toNumber(r.quantity), 0);

  return (
    <>
      <PageHeader
        title="Lotes y vencimientos"
        description="Stock por lote de los productos que controlan vencimiento, ordenado por fecha."
        actions={
          <Button variant="secondary" icon={<BellRing className="size-4" aria-hidden />} loading={refresh.isPending} onClick={() => refresh.mutate()}>
            Generar alertas de vencimiento
          </Button>
        }
      />
      <Panel>
        <Toolbar>
          <FilterSelect label="Vencimiento" value={f.ventana} onChange={(v) => set('ventana', v)}>
            <option value="">Todos los lotes</option>
            {Object.entries(WINDOWS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Depósito" value={f.deposito} onChange={(v) => set('deposito', v)}>
            <option value="">Todos los depósitos</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </FilterSelect>
          {lots.data && lots.data.length > 0 && (
            <p className="text-[13px] text-zinc-600 sm:ml-auto">
              {lots.data.length} lotes · {formatNumber(total, fmt)} unidades
            </p>
          )}
        </Toolbar>
        <DataTable
          caption="Lotes con stock"
          rows={lots.data}
          columns={columns}
          rowKey={(r) => `${r.warehouse_id}-${r.variant_id}-${r.lot_code}-${r.expires_at}`}
          loading={lots.isPending}
          error={lots.isError ? errorMessage(lots.error) : null}
          onRetry={() => void lots.refetch()}
          empty={<EmptyState title="No hay lotes con stock para esos filtros" />}
        />
      </Panel>
    </>
  );
}
