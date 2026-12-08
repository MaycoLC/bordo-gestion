import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, PackageCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatMoney, formatNumber, toNumber } from '@/lib/format';
import { fetchAllPages } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useSupplierOptions, useWarehouses } from '@/features/shared/lookups';
import { QtyInput } from '@/features/inventory/LineItems';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Field, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { PURCHASES_TABS } from './PurchaseOrdersPage';

interface Choice {
  selected: boolean;
  qty: string;
  supplierId: string;
}

export default function ReorderPage() {
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const suppliers = useSupplierOptions();
  const warehouses = useWarehouses();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [warehouseId, setWarehouseId] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canCreate = can('purchases.write');

  const suggestions = useQuery({
    queryKey: ['reorder', orgId],
    queryFn: async () =>
      (await fetchAllPages((a, b) => supabase.rpc('reorder_suggestions', { p_organization_id: orgId }).order('name').order('variant_id').range(a, b))).rows,
  });

  const rows = useMemo(() => (suggestions.data ?? []).filter((r) => toNumber(r.suggested_qty) > 0), [suggestions.data]);
  const choiceOf = (r: (typeof rows)[number]): Choice =>
    choices[r.variant_id] ?? { selected: Boolean(r.supplier_id), qty: String(toNumber(r.suggested_qty)), supplierId: r.supplier_id ?? '' };
  const patch = (r: (typeof rows)[number], p: Partial<Choice>) => setChoices((c) => ({ ...c, [r.variant_id]: { ...choiceOf(r), ...p } }));

  const selected = rows.filter((r) => choiceOf(r).selected);
  const groups = new Map<string, typeof rows>();
  for (const r of selected) {
    const sid = choiceOf(r).supplierId;
    groups.set(sid, [...(groups.get(sid) ?? []), r]);
  }

  const create = async () => {
    setError(null);
    if (!warehouseId) return setError('Elegí el depósito donde se recibirá la mercadería.');
    if (selected.length === 0) return setError('Marcá al menos un producto.');
    const noSupplier = selected.find((r) => !choiceOf(r).supplierId);
    if (noSupplier) return setError(`Elegí un proveedor para ${noSupplier.name}.`);
    const badQty = selected.find((r) => !(toNumber(choiceOf(r).qty) > 0));
    if (badQty) return setError(`Revisá la cantidad de ${badQty.name}.`);

    setCreating(true);
    const created: string[] = [];
    try {
      for (const [supplierId, items] of groups) {
        const po = unwrap(
          await supabase.rpc('save_purchase_order', {
            p_organization_id: orgId,
            p_header: { supplier_id: supplierId, warehouse_id: warehouseId, status: 'draft', notes: 'Generada desde la reposición sugerida.' },
            p_items: items.map((r) => ({ variant_id: r.variant_id, quantity: toNumber(choiceOf(r).qty), unit_cost: toNumber(r.unit_cost) })),
          }),
        );
        created.push(po.number ?? po.id);
      }
      toast.success(`Se crearon ${created.length} órdenes en borrador: ${created.join(', ')}.`);
      await qc.invalidateQueries({ queryKey: ['purchase-orders', orgId] });
      navigate('/compras/ordenes?estado=draft');
    } catch (e) {
      setError(
        created.length > 0
          ? `Se crearon ${created.join(', ')}, pero falló la siguiente: ${errorMessage(e)}`
          : errorMessage(e),
      );
      await qc.invalidateQueries({ queryKey: ['purchase-orders', orgId] });
    } finally {
      setCreating(false);
    }
  };

  const estimated = selected.reduce((a, r) => a + toNumber(choiceOf(r).qty) * toNumber(r.unit_cost), 0);

  return (
    <>
      <PageHeader
        title="Compras"
        description="Productos en o por debajo del stock mínimo, descontando lo que ya está pedido. La cantidad sugerida completa hasta el máximo."
      />
      <TabNav label="Secciones de compras" items={PURCHASES_TABS} />

      {suggestions.isPending ? (
        <LoadingBlock />
      ) : suggestions.isError ? (
        <ErrorState message={errorMessage(suggestions.error)} onRetry={() => void suggestions.refetch()} />
      ) : rows.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<PackageCheck />}
            title="No hay productos para reponer"
            description="Ningún producto con stock mínimo configurado está por debajo de su mínimo, o ya tiene compras en camino."
          />
        </Panel>
      ) : (
        <div className="space-y-5">
          <Panel title={`${rows.length} productos para reponer`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Sugerencias de reposición</caption>
                <thead>
                  <tr className="border-b border-line bg-zinc-50/70 text-left text-xs text-zinc-600 max-md:hidden">
                    <th scope="col" className="w-10 px-4 py-2.5">
                      <span className="sr-only">Incluir</span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Producto</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Stock</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">En camino</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Mínimo</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">A pedir</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Proveedor</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Costo est.</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const c = choiceOf(r);
                    return (
                      <tr key={r.variant_id} className="border-b border-line last:border-0 max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:p-4">
                        <td className="px-4 py-2 max-md:col-span-2 max-md:row-start-1 max-md:p-0">
                          <input
                            type="checkbox"
                            className="size-4 accent-wine"
                            aria-label={`Incluir ${r.name}`}
                            checked={c.selected}
                            disabled={!canCreate}
                            onChange={(e) => patch(r, { selected: e.target.checked })}
                          />
                        </td>
                        <th scope="row" className="px-3 py-2 text-left font-normal max-md:col-span-2 max-md:p-0">
                          <Link to={`/productos/${r.product_id}`} className="font-medium text-ink hover:underline">
                            {r.name}
                          </Link>
                          <span className="block text-xs text-zinc-500">{r.sku}</span>
                        </th>
                        <td className="num px-3 py-2 text-right max-md:p-0 max-md:text-left">
                          <span className="text-xs text-zinc-500 md:hidden">Stock </span>
                          {formatNumber(r.on_hand, fmt)}
                        </td>
                        <td className="num px-3 py-2 text-right max-md:p-0 max-md:text-left">
                          <span className="text-xs text-zinc-500 md:hidden">En camino </span>
                          {formatNumber(r.incoming, fmt)}
                        </td>
                        <td className="num px-3 py-2 text-right max-md:p-0 max-md:text-left">
                          <span className="text-xs text-zinc-500 md:hidden">Mínimo </span>
                          {formatNumber(r.min_stock, fmt)}
                        </td>
                        <td className="px-3 py-2 text-right max-md:p-0">
                          <QtyInput label={`Cantidad a pedir de ${r.name}`} value={c.qty} onChange={(v) => patch(r, { qty: v })} />
                        </td>
                        <td className="px-3 py-2 max-md:p-0">
                          <select
                            aria-label={`Proveedor para ${r.name}`}
                            value={c.supplierId}
                            disabled={!canCreate}
                            onChange={(e) => patch(r, { supplierId: e.target.value })}
                            className="h-9 w-full min-w-40 rounded-[var(--radius-control)] border border-line bg-white px-2 text-sm focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none"
                          >
                            <option value="">Sin proveedor</option>
                            {suppliers.data?.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="num px-4 py-2 text-right max-md:p-0">{formatMoney(toNumber(c.qty) * toNumber(r.unit_cost), fmt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          {canCreate ? (
            <Panel title="Generar órdenes" bodyClassName="p-4 space-y-4">
              <p className="text-sm text-zinc-600">
                Se crea una orden en borrador por proveedor con los productos marcados ({selected.length} productos, {groups.size} órdenes, costo estimado{' '}
                <span className="num font-medium text-ink">{formatMoney(estimated, fmt)}</span> sin IVA). Después podés revisarlas y emitirlas.
              </p>
              <Field label="Depósito de recepción" required className="max-w-sm">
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
              {error && (
                <p role="alert" className="text-sm font-medium text-danger">
                  {error}
                </p>
              )}
              <Button icon={<ClipboardList className="size-4" aria-hidden />} loading={creating} onClick={create} disabled={selected.length === 0}>
                Crear órdenes en borrador
              </Button>
            </Panel>
          ) : (
            <Callout>Para generar órdenes desde esta lista hace falta permiso para crear compras.</Callout>
          )}
        </div>
      )}
    </>
  );
}
