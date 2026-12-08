import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, HandCoins, Pencil, Printer, Trash2, Truck, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatDateTime, formatMoney, formatNumber, toNumber } from '@/lib/format';
import { idempotencyKey } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames, useWarehouses } from '@/features/shared/lookups';
import { SALES_STATUS } from '@/features/shared/labels';
import { Attachments } from '@/features/shared/Attachments';
import { TotalsSummary } from '@/features/shared/DocumentLines';
import { PaymentDialog, PAYMENT_METHODS, useDocumentPayments } from '@/features/finance/PaymentDialog';
import { LineItemsTable, QtyInput } from '@/features/inventory/LineItems';
import { VARIANT_EMBED, variantLabel } from '@/features/inventory/shared';
import { DetailList, PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { PrintHeader } from '@/components/shell/PrintHeader';

type Action = 'confirm' | 'cancel' | 'delete' | 'ship' | 'return' | 'payment' | null;

interface Line {
  key: string;
  id: string;
  label: string;
  sublabel: string;
  quantity: number;
  shipped: number;
  returned: number;
  pending: number;
  returnable: number;
  unit_price: number;
  discount_pct: number;
  tax_rate: number;
  line_total: number;
}

export default function SalesOrderDetailPage() {
  const { orderId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [action, setAction] = useState<Action>(null);

  const order = useQuery({
    queryKey: ['sales-order', orderId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('sales_orders')
          .select('*, customers(id, name, tax_id, email, phone, address, city), warehouses(name)')
          .eq('id', orderId)
          .single(),
      ),
  });
  const items = useQuery({
    queryKey: ['sales-order-items', orderId],
    queryFn: async () => unwrap(await supabase.from('sales_order_items').select(`*, ${VARIANT_EMBED}`).eq('sales_order_id', orderId).order('created_at')),
  });
  const returns = useQuery({
    queryKey: ['sales-returns', orderId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('sales_returns')
          .select('*, sales_return_items(id, sales_order_item_id, quantity, restock)')
          .eq('sales_order_id', orderId)
          .order('created_at', { ascending: false }),
      ),
  });
  const payments = useDocumentPayments({ type: 'sales_order', id: orderId });

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['sales-order', orderId] }),
      qc.invalidateQueries({ queryKey: ['sales-order-items', orderId] }),
      qc.invalidateQueries({ queryKey: ['sales-returns', orderId] }),
      qc.invalidateQueries({ queryKey: ['sales-orders', orgId] }),
      qc.invalidateQueries({ queryKey: ['stock', orgId] }),
      qc.invalidateQueries({ queryKey: ['dashboard', orgId] }),
    ]);

  const confirm = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('confirm_sales_order', { p_sales_order_id: orderId })),
    onSuccess: async (so) => {
      toast.success(`Pedido ${so.number} confirmado: el stock quedó reservado.`);
      await refresh();
    },
    onError: (e) => toast.error(e),
  });
  const cancel = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('cancel_sales_order', { p_sales_order_id: orderId })),
    onSuccess: async (so) => {
      toast.success(`Pedido ${so.number} cancelado. Se liberó la reserva.`);
      await refresh();
    },
    onError: (e) => toast.error(e),
  });
  const remove = useMutation({
    mutationFn: async () => unwrap(await supabase.from('sales_orders').delete().eq('id', orderId)),
    onSuccess: async () => {
      toast.success('Presupuesto eliminado.');
      await qc.invalidateQueries({ queryKey: ['sales-orders', orgId] });
      navigate('/ventas/pedidos', { replace: true });
    },
    onError: (e) => toast.error(e),
  });

  if (order.isPending) return <LoadingBlock />;
  if (order.isError) return <ErrorState message={errorMessage(order.error)} onRetry={() => void order.refetch()} />;
  const so = order.data;
  const money = { ...fmt, currency: so.currency };
  const who = (id: string | null) => (id ? (members.data?.get(id) ?? 'Usuario') : null);
  const isQuote = so.status === 'quote';
  const shippable = so.status === 'confirmed' || so.status === 'partially_shipped';
  const returnable = so.status === 'partially_shipped' || so.status === 'shipped';
  const lines: Line[] = (items.data ?? []).map((i) => ({
    key: i.id,
    id: i.id,
    label: i.description || variantLabel(i.product_variants),
    sublabel: [i.product_variants?.sku, i.product_variants?.products?.units_of_measure?.code].filter(Boolean).join(' · '),
    quantity: toNumber(i.quantity),
    shipped: toNumber(i.quantity_shipped),
    returned: toNumber(i.quantity_returned),
    pending: toNumber(i.quantity) - toNumber(i.quantity_shipped),
    returnable: toNumber(i.quantity_shipped) - toNumber(i.quantity_returned),
    unit_price: toNumber(i.unit_price),
    discount_pct: toNumber(i.discount_pct),
    tax_rate: toNumber(i.tax_rate),
    line_total: toNumber(i.line_total),
  }));
  const paid = (payments.data ?? []).reduce((a, p) => a + toNumber(p.amount), 0);
  const itemLabel = new Map(lines.map((l) => [l.id, l.label]));
  const docTitle = isQuote ? 'Presupuesto' : 'Pedido';

  return (
    <>
      <PrintHeader title={docTitle} number={so.number} />
      <PageHeader
        title={`${docTitle} ${so.number}`}
        description={`${so.customers?.name ?? ''}, entrega desde ${so.warehouses?.name ?? ''}`}
        meta={
          <>
            <Badge tone={SALES_STATUS[so.status].tone}>{SALES_STATUS[so.status].label}</Badge>
            {so.exchange_of && <Badge>Cambio</Badge>}
            {can('finance.read') && !isQuote && so.status !== 'cancelled' && (
              <Badge tone={paid >= toNumber(so.total) && paid > 0 ? 'ok' : 'neutral'}>
                {paid >= toNumber(so.total) && paid > 0 ? 'Cobrado' : paid > 0 ? 'Cobro parcial' : 'Sin cobros'}
              </Badge>
            )}
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
              Imprimir
            </Button>
            {can('sales.write') && isQuote && (
              <>
                <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setAction('delete')}>
                  Eliminar
                </Button>
                <ButtonLink to={`/ventas/pedidos/${so.id}/editar`} icon={<Pencil className="size-4" aria-hidden />}>
                  Editar
                </ButtonLink>
                <Button icon={<CheckCircle2 className="size-4" aria-hidden />} onClick={() => setAction('confirm')} disabled={lines.length === 0}>
                  Confirmar pedido
                </Button>
              </>
            )}
            {can('sales.write') && so.status === 'confirmed' && (
              <Button variant="danger" icon={<Ban className="size-4" aria-hidden />} onClick={() => setAction('cancel')}>
                Cancelar pedido
              </Button>
            )}
            {can('sales.write') && shippable && (
              <Button icon={<Truck className="size-4" aria-hidden />} onClick={() => setAction('ship')}>
                Registrar entrega
              </Button>
            )}
            {can('sales.return') && returnable && lines.some((l) => l.returnable > 0) && (
              <Button variant="secondary" icon={<Undo2 className="size-4" aria-hidden />} onClick={() => setAction('return')}>
                Devolución o cambio
              </Button>
            )}
            {can('finance.write') && !isQuote && so.status !== 'cancelled' && (
              <Button variant="secondary" icon={<HandCoins className="size-4" aria-hidden />} onClick={() => setAction('payment')}>
                Registrar cobro
              </Button>
            )}
          </>
        }
      />

      {so.exchange_of && (
        <Callout className="no-print mb-4">
          Pedido de cambio generado por una devolución.{' '}
          <Link to={`/ventas/pedidos/${so.exchange_of}`} className="font-medium text-wine underline">
            Ver pedido original
          </Link>
        </Callout>
      )}

      <div className="space-y-5">
        <Panel title="Datos">
          <DetailList
            columns={3}
            items={[
              {
                label: 'Cliente',
                value: so.customers ? (
                  <Link to={`/clientes/${so.customers.id}`} className="text-wine hover:underline">
                    {so.customers.name}
                  </Link>
                ) : (
                  '—'
                ),
              },
              { label: 'CUIT / DNI', value: so.customers?.tax_id || '—' },
              { label: 'Contacto', value: [so.customers?.phone, so.customers?.email].filter(Boolean).join(', ') || '—' },
              { label: 'Fecha', value: formatDate(so.order_date, fmt) },
              { label: isQuote ? 'Válido hasta' : 'Confirmado', value: isQuote ? formatDate(so.valid_until, fmt) : formatDateTime(so.confirmed_at, fmt) },
              { label: 'Última entrega', value: formatDateTime(so.shipped_at, fmt) },
              { label: 'Creado por', value: who(so.created_by) ?? '—' },
              { label: 'Dirección', value: [so.customers?.address, so.customers?.city].filter(Boolean).join(', ') || '—' },
              { label: 'Notas', value: so.notes || '—' },
            ]}
          />
        </Panel>

        <Panel title="Productos">
          {items.isPending ? (
            <LoadingBlock height="h-24" />
          ) : items.isError ? (
            <ErrorState message={errorMessage(items.error)} onRetry={() => void items.refetch()} />
          ) : (
            <>
              <LineItemsTable
                caption="Productos del pedido"
                rows={lines}
                empty={<p className="p-4 text-sm text-zinc-600">El pedido no tiene productos.</p>}
                columns={[
                  { header: 'Cantidad', align: 'right', cell: (r) => <span className="num">{formatNumber(r.quantity, fmt)}</span> },
                  ...(isQuote
                    ? []
                    : [
                        {
                          header: 'Entregado',
                          align: 'right' as const,
                          className: 'no-print',
                          cell: (r: Line) => (
                            <span className="num">
                              {formatNumber(r.shipped, fmt)}
                              {r.returned > 0 && <span className="block text-xs text-zinc-500">devuelto {formatNumber(r.returned, fmt)}</span>}
                            </span>
                          ),
                        },
                      ]),
                  { header: 'Precio unit.', align: 'right', cell: (r) => <span className="num">{formatMoney(r.unit_price, money)}</span> },
                  { header: 'Desc. %', align: 'right', cell: (r) => <span className="num">{r.discount_pct ? formatNumber(r.discount_pct, fmt, 2) : '—'}</span> },
                  { header: 'IVA %', align: 'right', cell: (r) => <span className="num">{formatNumber(r.tax_rate, fmt, 2)}</span> },
                  { header: 'Subtotal', align: 'right', cell: (r) => <span className="num font-medium">{formatMoney(r.line_total, money)}</span> },
                ]}
              />
              <TotalsSummary
                withDiscount
                currency={so.currency}
                totals={{
                  gross: toNumber(so.subtotal),
                  discount: toNumber(so.discount_total),
                  net: toNumber(so.subtotal) - toNumber(so.discount_total),
                  tax: toNumber(so.tax_total),
                  total: toNumber(so.total),
                }}
              />
              {can('reports.read') && !isQuote && toNumber(so.cost_total) > 0 && (
                <p className="no-print px-4 pb-4 text-right text-xs text-zinc-500">
                  Costo de lo entregado {formatMoney(so.cost_total, money)}, margen bruto{' '}
                  {formatMoney(toNumber(so.subtotal) - toNumber(so.discount_total) - toNumber(so.cost_total), money)}
                </p>
              )}
            </>
          )}
        </Panel>

        {can('finance.read') && !isQuote && (
          <Panel title="Cobros" className="no-print">
            {payments.isPending ? (
              <LoadingBlock height="h-16" />
            ) : payments.isError ? (
              <ErrorState message={errorMessage(payments.error)} onRetry={() => void payments.refetch()} />
            ) : payments.data.length === 0 ? (
              <p className="p-4 text-sm text-zinc-600">Sin cobros registrados.</p>
            ) : (
              <ul className="divide-y divide-line">
                {payments.data.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="flex-1">{p.description}</span>
                    <span className="text-zinc-600">
                      {formatDate(p.occurred_on, fmt)}
                      {p.payment_method ? `, ${PAYMENT_METHODS[p.payment_method as keyof typeof PAYMENT_METHODS] ?? p.payment_method}` : ''}
                    </span>
                    <span className="num font-medium">{formatMoney(p.amount, money)}</span>
                  </li>
                ))}
                <li className="flex justify-between px-4 py-2.5 text-sm font-medium">
                  <span>Saldo pendiente</span>
                  <span className="num">{formatMoney(Math.max(0, toNumber(so.total) - paid), money)}</span>
                </li>
              </ul>
            )}
          </Panel>
        )}

        {returnable || (returns.data?.length ?? 0) > 0 ? (
          <Panel title="Devoluciones y cambios" className="no-print">
            {returns.isPending ? (
              <LoadingBlock height="h-16" />
            ) : returns.isError ? (
              <ErrorState message={errorMessage(returns.error)} onRetry={() => void returns.refetch()} />
            ) : returns.data.length === 0 ? (
              <p className="p-4 text-sm text-zinc-600">Sin devoluciones.</p>
            ) : (
              <ul className="divide-y divide-line">
                {returns.data.map((r) => (
                  <li key={r.id} className="p-4">
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-medium text-ink">{r.number}</span>
                      <span className="text-[13px] text-zinc-600">
                        {formatDateTime(r.created_at, fmt)}
                        {who(r.created_by) ? `, ${who(r.created_by)}` : ''}
                      </span>
                      {r.is_exchange && r.exchange_order_id && (
                        <Link to={`/ventas/pedidos/${r.exchange_order_id}`} className="text-[13px] font-medium text-wine hover:underline">
                          Ver pedido de cambio
                        </Link>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-graphite">Motivo: {r.reason}</p>
                    <ul className="mt-1 space-y-0.5 text-sm">
                      {r.sales_return_items.map((ri) => (
                        <li key={ri.id}>
                          {formatNumber(ri.quantity, fmt)} × {itemLabel.get(ri.sales_order_item_id) ?? 'Producto'}
                          <span className="text-xs text-zinc-500">{ri.restock ? ', reingresó al stock' : ', no reingresó (descarte)'}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}

        <div className="no-print">
          <Attachments area="sales" entityId={so.id} title="Documentos del pedido" />
        </div>
        <p className="print-only mt-8 text-xs">Documento interno sin validez fiscal. Los precios no incluyen IVA salvo en el total.</p>
      </div>

      <ConfirmDialog
        open={action === 'confirm'}
        onClose={() => setAction(null)}
        onConfirm={() => confirm.mutateAsync()}
        tone="primary"
        title={`Confirmar ${so.number}`}
        description={`Se reservan las cantidades en ${so.warehouses?.name}. Si falta stock disponible, la confirmación no se realiza y se indica qué producto falta.`}
        confirmLabel="Confirmar pedido"
      />
      <ConfirmDialog
        open={action === 'cancel'}
        onClose={() => setAction(null)}
        onConfirm={() => cancel.mutateAsync()}
        title={`Cancelar ${so.number}`}
        description="Se libera el stock reservado. No se puede deshacer."
        confirmLabel="Cancelar pedido"
      />
      <ConfirmDialog
        open={action === 'delete'}
        onClose={() => setAction(null)}
        onConfirm={() => remove.mutateAsync()}
        title={`Eliminar ${so.number}`}
        description="Se borra el presupuesto con sus renglones. No se puede deshacer."
        confirmLabel="Eliminar"
      />
      {action === 'ship' && <ShipDialog orderId={so.id} lines={lines.filter((l) => l.pending > 0)} onClose={() => setAction(null)} onDone={refresh} />}
      {action === 'return' && (
        <ReturnDialog orderId={so.id} warehouseId={so.warehouse_id} lines={lines.filter((l) => l.returnable > 0)} onClose={() => setAction(null)} onDone={refresh} />
      )}
      {action === 'payment' && (
        <PaymentDialog
          reference={{ type: 'sales_order', id: so.id, number: so.number, total: toNumber(so.total), currency: so.currency }}
          paid={paid}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}

function ShipDialog({ orderId, lines, onClose, onDone }: { orderId: string; lines: Line[]; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { fmt } = useOrg();
  const toast = useToast();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, String(l.pending)])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [key] = useState(() => idempotencyKey('ship'));

  const submit = async () => {
    setError(null);
    const bad = lines.find((l) => qty[l.id] === '' || toNumber(qty[l.id]) < 0 || toNumber(qty[l.id]) > l.pending);
    if (bad) return setError(`${bad.label}: la cantidad debe estar entre 0 y ${formatNumber(bad.pending, fmt)}.`);
    const items = lines.filter((l) => toNumber(qty[l.id]) > 0).map((l) => ({ item_id: l.id, quantity: toNumber(qty[l.id]) }));
    if (items.length === 0) return setError('Indicá al menos una cantidad a entregar.');
    setSaving(true);
    const { data, error: e } = await supabase.rpc('ship_sales_order', { p_sales_order_id: orderId, p_idempotency_key: key, p_items: items });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    toast.success(data.status === 'shipped' ? 'Entrega registrada: pedido completo.' : 'Entrega parcial registrada.');
    await onDone();
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Registrar entrega"
      description="Descuenta el stock reservado. Lo que no se entregue ahora queda pendiente."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            Confirmar entrega
          </Button>
        </>
      }
    >
      <LineItemsTable
        caption="Cantidades a entregar"
        rows={lines}
        empty={null}
        columns={[
          { header: 'Pendiente', align: 'right', cell: (r) => <span className="num">{formatNumber(r.pending, fmt)}</span> },
          {
            header: 'Entregar',
            align: 'right',
            cell: (r) => <QtyInput label={`Entregar de ${r.label}`} value={qty[r.id] ?? ''} max={r.pending} onChange={(v) => setQty((p) => ({ ...p, [r.id]: v }))} />,
          },
        ]}
      />
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}

function ReturnDialog({
  orderId,
  warehouseId,
  lines,
  onClose,
  onDone,
}: {
  orderId: string;
  warehouseId: string;
  lines: Line[];
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { fmt } = useOrg();
  const navigate = useNavigate();
  const toast = useToast();
  const warehouses = useWarehouses();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, '0'])));
  const [restock, setRestock] = useState<Record<string, boolean>>(() => Object.fromEntries(lines.map((l) => [l.id, true])));
  const [reason, setReason] = useState('');
  const [exchange, setExchange] = useState(false);
  const [targetWarehouse, setTargetWarehouse] = useState(warehouseId);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [key] = useState(() => idempotencyKey('return'));

  const submit = async () => {
    setError(null);
    const bad = lines.find((l) => qty[l.id] === '' || toNumber(qty[l.id]) < 0 || toNumber(qty[l.id]) > l.returnable);
    if (bad) return setError(`${bad.label}: se pueden devolver hasta ${formatNumber(bad.returnable, fmt)}.`);
    const items = lines.filter((l) => toNumber(qty[l.id]) > 0).map((l) => ({ item_id: l.id, quantity: toNumber(qty[l.id]), restock: restock[l.id] }));
    if (items.length === 0) return setError('Indicá al menos una cantidad a devolver.');
    if (reason.trim().length < 3) return setError('Indicá el motivo de la devolución.');
    setSaving(true);
    const { data, error: e } = await supabase.rpc('create_sales_return', {
      p_sales_order_id: orderId,
      p_items: items,
      p_reason: reason.trim(),
      p_idempotency_key: key,
      p_is_exchange: exchange,
      p_warehouse_id: targetWarehouse,
    });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    await onDone();
    onClose();
    if (data.exchange_order_id) {
      toast.success(`Devolución ${data.number} registrada. Se creó un presupuesto de cambio para revisar y confirmar.`);
      navigate(`/ventas/pedidos/${data.exchange_order_id}`);
    } else {
      toast.success(`Devolución ${data.number} registrada.`);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Devolución o cambio"
      description="Lo devuelto puede reingresar al stock o descartarse (por ejemplo, si llegó dañado)."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            {exchange ? 'Registrar cambio' : 'Registrar devolución'}
          </Button>
        </>
      }
    >
      <LineItemsTable
        caption="Cantidades a devolver"
        rows={lines}
        empty={null}
        columns={[
          { header: 'Entregado', align: 'right', cell: (r) => <span className="num">{formatNumber(r.returnable, fmt)}</span> },
          {
            header: 'Devolver',
            align: 'right',
            cell: (r) => <QtyInput label={`Devolver de ${r.label}`} value={qty[r.id] ?? ''} max={r.returnable} onChange={(v) => setQty((p) => ({ ...p, [r.id]: v }))} />,
          },
          {
            header: 'Reingresa',
            cell: (r) => (
              <input
                type="checkbox"
                className="size-4 accent-wine"
                aria-label={`${r.label} reingresa al stock`}
                checked={restock[r.id]}
                onChange={(e) => setRestock((p) => ({ ...p, [r.id]: e.target.checked }))}
              />
            ),
          },
        ]}
      />
      <div className="mt-4 space-y-4">
        <Field label="Motivo" required>
          {(f) => <Textarea {...f} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <Field label="Depósito donde reingresa">
          {(f) => (
            <Select {...f} value={targetWarehouse} onChange={(e) => setTargetWarehouse(e.target.value)}>
              {warehouses.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Checkbox
          checked={exchange}
          onChange={(e) => setExchange(e.target.checked)}
          label="Es un cambio"
          description="Crea un presupuesto nuevo con los mismos productos y precios, para ajustar y confirmar la entrega del reemplazo."
        />
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
