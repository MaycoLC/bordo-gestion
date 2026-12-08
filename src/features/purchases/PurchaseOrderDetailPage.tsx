import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, HandCoins, PackageCheck, Pencil, Printer, Send, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatDateTime, formatMoney, formatNumber, toNumber } from '@/lib/format';
import { idempotencyKey } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { PURCHASE_STATUS } from '@/features/shared/labels';
import { Attachments } from '@/features/shared/Attachments';
import { TotalsSummary } from '@/features/shared/DocumentLines';
import { PaymentDialog, PAYMENT_METHODS, useDocumentPayments } from '@/features/finance/PaymentDialog';
import { LineItemsTable, QtyInput } from '@/features/inventory/LineItems';
import { variantLabel } from '@/features/inventory/shared';
import { DetailList, PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { PrintHeader } from '@/components/shell/PrintHeader';

const ITEM_SELECT =
  'id, variant_id, quantity, quantity_received, unit_cost, tax_rate, line_total, product_variants(id, sku, name, is_default, product_id, products(name, track_expiry, units_of_measure(code)))';

type Action = 'emit' | 'cancel' | 'delete' | 'receive' | 'payment' | null;

export default function PurchaseOrderDetailPage() {
  const { orderId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [action, setAction] = useState<Action>(null);

  const order = useQuery({
    queryKey: ['purchase-order', orderId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('purchase_orders')
          .select('*, suppliers(id, name, email, phone, contact_name, payment_terms), warehouses(name)')
          .eq('id', orderId)
          .single(),
      ),
  });
  const items = useQuery({
    queryKey: ['purchase-order-items', orderId],
    queryFn: async () => unwrap(await supabase.from('purchase_order_items').select(ITEM_SELECT).eq('purchase_order_id', orderId).order('created_at')),
  });
  const receipts = useQuery({
    queryKey: ['purchase-receipts', orderId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('purchase_receipts')
          .select('*, purchase_receipt_items(id, purchase_order_item_id, quantity, unit_cost, lot_code, expires_at)')
          .eq('purchase_order_id', orderId)
          .order('received_at', { ascending: false }),
      ),
  });

  const payments = useDocumentPayments({ type: 'purchase_order', id: orderId });

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['purchase-order', orderId] }),
      qc.invalidateQueries({ queryKey: ['purchase-order-items', orderId] }),
      qc.invalidateQueries({ queryKey: ['purchase-receipts', orderId] }),
      qc.invalidateQueries({ queryKey: ['purchase-orders', orgId] }),
      qc.invalidateQueries({ queryKey: ['stock', orgId] }),
      qc.invalidateQueries({ queryKey: ['notifications', orgId] }),
    ]);

  const setStatus = useMutation({
    mutationFn: async (status: 'ordered' | 'cancelled') =>
      unwrap(await supabase.rpc('set_purchase_order_status', { p_purchase_order_id: orderId, p_status: status })),
    onSuccess: async (po) => {
      toast.success(po.status === 'ordered' ? `Orden ${po.number} emitida.` : `Orden ${po.number} cancelada.`);
      await refresh();
    },
    onError: (e) => toast.error(e),
  });
  const remove = useMutation({
    mutationFn: async () => unwrap(await supabase.from('purchase_orders').delete().eq('id', orderId)),
    onSuccess: async () => {
      toast.success('Orden eliminada.');
      await qc.invalidateQueries({ queryKey: ['purchase-orders', orgId] });
      navigate('/compras/ordenes', { replace: true });
    },
    onError: (e) => toast.error(e),
  });

  if (order.isPending) return <LoadingBlock />;
  if (order.isError) return <ErrorState message={errorMessage(order.error)} onRetry={() => void order.refetch()} />;
  const po = order.data;
  const money = { ...fmt, currency: po.currency };
  const editable = po.status === 'quote_requested' || po.status === 'draft';
  const receivable = po.status === 'ordered' || po.status === 'partially_received';
  const who = (id: string | null) => (id ? (members.data?.get(id) ?? 'Usuario') : null);
  const lines = (items.data ?? []).map((i) => ({
    key: i.id,
    id: i.id,
    label: variantLabel(i.product_variants),
    sublabel: [i.product_variants?.sku, i.product_variants?.products?.units_of_measure?.code].filter(Boolean).join(' · '),
    quantity: toNumber(i.quantity),
    received: toNumber(i.quantity_received),
    pending: toNumber(i.quantity) - toNumber(i.quantity_received),
    unit_cost: toNumber(i.unit_cost),
    tax_rate: toNumber(i.tax_rate),
    line_total: toNumber(i.line_total),
    track_expiry: Boolean(i.product_variants?.products?.track_expiry),
  }));
  const itemLabel = new Map(lines.map((l) => [l.id, l.label]));
  const paid = (payments.data ?? []).reduce((a, p) => a + toNumber(p.amount), 0);
  const payable = !editable && po.status !== 'cancelled';

  return (
    <>
      <PrintHeader title={po.status === 'quote_requested' ? 'Solicitud de cotización' : 'Orden de compra'} number={po.number} />
      <PageHeader
        title={`${po.status === 'quote_requested' ? 'Solicitud de cotización' : 'Orden de compra'} ${po.number}`}
        description={`${po.suppliers?.name ?? ''}, recibe en ${po.warehouses?.name ?? ''}`}
        meta={<Badge tone={PURCHASE_STATUS[po.status].tone}>{PURCHASE_STATUS[po.status].label}</Badge>}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
              Imprimir
            </Button>
            {editable && can('purchases.write') && (
              <>
                <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setAction('delete')}>
                  Eliminar
                </Button>
                <ButtonLink to={`/compras/ordenes/${po.id}/editar`} icon={<Pencil className="size-4" aria-hidden />}>
                  Editar
                </ButtonLink>
              </>
            )}
            {!editable && receivable && can('purchases.approve') && !receipts.data?.length && (
              <Button variant="danger" icon={<Ban className="size-4" aria-hidden />} onClick={() => setAction('cancel')}>
                Cancelar orden
              </Button>
            )}
            {editable && can('purchases.approve') && (
              <Button icon={<Send className="size-4" aria-hidden />} onClick={() => setAction('emit')} disabled={lines.length === 0}>
                Emitir orden
              </Button>
            )}
            {payable && can('finance.write') && (
              <Button variant="secondary" icon={<HandCoins className="size-4" aria-hidden />} onClick={() => setAction('payment')}>
                Registrar pago
              </Button>
            )}
            {receivable && can('purchases.receive') && (
              <Button icon={<PackageCheck className="size-4" aria-hidden />} onClick={() => setAction('receive')}>
                Registrar recepción
              </Button>
            )}
          </>
        }
      />

      {editable && !can('purchases.approve') && (
        <Callout className="no-print mb-4">Para emitir la orden al proveedor hace falta el permiso de aprobación de compras.</Callout>
      )}

      <div className="space-y-5">
        <Panel title="Datos">
          <DetailList
            columns={3}
            items={[
              { label: 'Proveedor', value: po.suppliers ? <Link to={`/compras/proveedores/${po.suppliers.id}`} className="text-wine hover:underline">{po.suppliers.name}</Link> : '—' },
              { label: 'Contacto', value: [po.suppliers?.contact_name, po.suppliers?.phone].filter(Boolean).join(', ') || '—' },
              {
                label: 'Email',
                value: po.suppliers?.email ? (
                  <a href={`mailto:${po.suppliers.email}?subject=${encodeURIComponent(`Orden de compra ${po.number}`)}`} className="text-wine hover:underline">
                    {po.suppliers.email}
                  </a>
                ) : (
                  '—'
                ),
              },
              { label: 'Fecha', value: formatDate(po.order_date, fmt) },
              { label: 'Entrega estimada', value: formatDate(po.expected_date, fmt) },
              { label: 'Condición de pago', value: po.suppliers?.payment_terms || '—' },
              { label: 'Creada por', value: who(po.created_by) ?? '—' },
              { label: 'Emitida', value: po.ordered_at ? `${formatDateTime(po.ordered_at, fmt)}${who(po.approved_by) ? `, por ${who(po.approved_by)}` : ''}` : '—' },
              { label: 'Notas', value: po.notes || '—' },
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
                caption="Productos de la orden"
                rows={lines}
                empty={<p className="p-4 text-sm text-zinc-600">La orden no tiene productos.</p>}
                columns={[
                  { header: 'Pedido', align: 'right', cell: (r) => <span className="num">{formatNumber(r.quantity, fmt)}</span> },
                  {
                    header: 'Recibido',
                    align: 'right',
                    cell: (r) => (
                      <span className="num">
                        {formatNumber(r.received, fmt)}
                        {r.pending > 0 && r.received > 0 && <span className="block text-xs text-warn">faltan {formatNumber(r.pending, fmt)}</span>}
                      </span>
                    ),
                  },
                  { header: 'Costo unit.', align: 'right', cell: (r) => <span className="num">{formatMoney(r.unit_cost, money)}</span> },
                  { header: 'IVA %', align: 'right', cell: (r) => <span className="num">{formatNumber(r.tax_rate, fmt, 2)}</span> },
                  { header: 'Subtotal', align: 'right', cell: (r) => <span className="num font-medium">{formatMoney(r.line_total, money)}</span> },
                ]}
              />
              <TotalsSummary
                totals={{ gross: toNumber(po.subtotal), discount: 0, net: toNumber(po.subtotal), tax: toNumber(po.tax_total), total: toNumber(po.total) }}
                currency={po.currency}
              />
            </>
          )}
        </Panel>

        <Panel title="Recepciones" description="Cada recepción registra la entrada de stock con su costo, lote y vencimiento.">
          {receipts.isPending ? (
            <LoadingBlock height="h-20" />
          ) : receipts.isError ? (
            <ErrorState message={errorMessage(receipts.error)} onRetry={() => void receipts.refetch()} />
          ) : receipts.data.length === 0 ? (
            <p className="p-4 text-sm text-zinc-600">{receivable ? 'Todavía no se recibió mercadería de esta orden.' : 'Sin recepciones.'}</p>
          ) : (
            <ul className="divide-y divide-line">
              {receipts.data.map((r) => (
                <li key={r.id} className="p-4">
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-medium text-ink">{r.number}</span>
                    <span className="text-[13px] text-zinc-600">
                      {formatDateTime(r.received_at, fmt)}
                      {who(r.received_by) ? `, ${who(r.received_by)}` : ''}
                    </span>
                    {r.supplier_document && <span className="text-[13px] text-zinc-600">Documento del proveedor: {r.supplier_document}</span>}
                  </p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {r.purchase_receipt_items.map((ri) => (
                      <li key={ri.id} className="flex flex-wrap gap-x-3">
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{itemLabel.get(ri.purchase_order_item_id) ?? 'Producto'}</span>
                        <span className="num">{formatNumber(ri.quantity, fmt)} × {formatMoney(ri.unit_cost, money)}</span>
                        {(ri.lot_code || ri.expires_at) && (
                          <span className="text-xs text-zinc-500">
                            {ri.lot_code ? `Lote ${ri.lot_code}` : ''}
                            {ri.expires_at ? ` vence ${formatDate(ri.expires_at, fmt)}` : ''}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {r.notes && <p className="mt-1 text-[13px] text-zinc-600">{r.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {payable && can('finance.read') && (
          <Panel title="Pagos al proveedor" className="no-print">
            {payments.isPending ? (
              <LoadingBlock height="h-16" />
            ) : payments.isError ? (
              <ErrorState message={errorMessage(payments.error)} onRetry={() => void payments.refetch()} />
            ) : payments.data.length === 0 ? (
              <p className="p-4 text-sm text-zinc-600">Sin pagos registrados.</p>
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
                  <span className="num">{formatMoney(Math.max(0, toNumber(po.total) - paid), money)}</span>
                </li>
              </ul>
            )}
          </Panel>
        )}

        <div className="no-print">
          <Attachments area="purchases" entityId={po.id} title="Cotizaciones, remitos y facturas del proveedor" />
        </div>
      </div>

      <ConfirmDialog
        open={action === 'emit'}
        onClose={() => setAction(null)}
        onConfirm={() => setStatus.mutateAsync('ordered')}
        tone="primary"
        title={`Emitir ${po.number}`}
        description={`La orden queda cerrada para edición y pendiente de recepción en ${po.warehouses?.name}. Se avisa a quienes reciben mercadería.`}
        confirmLabel="Emitir orden"
      />
      <ConfirmDialog
        open={action === 'cancel'}
        onClose={() => setAction(null)}
        onConfirm={() => setStatus.mutateAsync('cancelled')}
        title={`Cancelar ${po.number}`}
        description="La orden deja de esperar mercadería. No se puede deshacer."
        confirmLabel="Cancelar orden"
      />
      <ConfirmDialog
        open={action === 'delete'}
        onClose={() => setAction(null)}
        onConfirm={() => remove.mutateAsync()}
        title={`Eliminar ${po.number}`}
        description="Se borra el borrador con sus renglones. No se puede deshacer."
        confirmLabel="Eliminar"
      />
      {action === 'payment' && (
        <PaymentDialog
          reference={{ type: 'purchase_order', id: po.id, number: po.number, total: toNumber(po.total), currency: po.currency }}
          paid={paid}
          onClose={() => setAction(null)}
        />
      )}
      {action === 'receive' && <ReceiveDialog orderId={po.id} currency={po.currency} lines={lines.filter((l) => l.pending > 0)} onClose={() => setAction(null)} onDone={refresh} />}
    </>
  );
}

interface ReceiveLine {
  key: string;
  id: string;
  label: string;
  sublabel: string;
  pending: number;
  unit_cost: number;
  track_expiry: boolean;
}

interface ReceiveInput {
  qty: string;
  cost: string;
  lot: string;
  expires: string;
}

function ReceiveDialog({
  orderId,
  currency,
  lines,
  onClose,
  onDone,
}: {
  orderId: string;
  currency: string;
  lines: ReceiveLine[];
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { fmt } = useOrg();
  const toast = useToast();
  const [values, setValues] = useState<Record<string, ReceiveInput>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, { qty: String(l.pending), cost: String(l.unit_cost), lot: '', expires: '' }])),
  );
  const [document, setDocument] = useState('');
  const [notes, setNotes] = useState('');
  const [updateCost, setUpdateCost] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [key] = useState(() => idempotencyKey('receipt'));
  const patch = (id: string, p: Partial<ReceiveInput>) => setValues((v) => ({ ...v, [id]: { ...v[id], ...p } }));
  const anyPartial = lines.some((l) => toNumber(values[l.id]?.qty) < l.pending);

  const submit = async () => {
    setError(null);
    for (const l of lines) {
      const v = values[l.id];
      const q = toNumber(v.qty);
      if (v.qty === '' || q < 0 || q > l.pending) return setError(`${l.label}: la cantidad debe estar entre 0 y ${formatNumber(l.pending, fmt)}.`);
      if (v.cost === '' || toNumber(v.cost) < 0) return setError(`${l.label}: revisá el costo.`);
      if (q > 0 && l.track_expiry && !v.expires) return setError(`${l.label} controla vencimiento: indicá la fecha.`);
    }
    const items = lines
      .filter((l) => toNumber(values[l.id].qty) > 0)
      .map((l) => ({
        item_id: l.id,
        quantity: toNumber(values[l.id].qty),
        unit_cost: toNumber(values[l.id].cost),
        lot_code: values[l.id].lot.trim() || null,
        expires_at: values[l.id].expires || null,
      }));
    if (items.length === 0) return setError('Indicá al menos una cantidad recibida.');
    setSaving(true);
    const { data, error: e } = await supabase.rpc('receive_purchase_order', {
      p_purchase_order_id: orderId,
      p_items: items,
      p_idempotency_key: key,
      p_supplier_document: document.trim() || undefined,
      p_notes: notes.trim() || undefined,
      p_update_product_cost: updateCost,
    });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    toast.success(`Recepción ${data.number} registrada: el stock ya está disponible.`);
    await onDone();
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title="Registrar recepción"
      description="Cargá lo que llegó. Lo que falte queda pendiente para otra recepción."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            Confirmar recepción
          </Button>
        </>
      }
    >
      <LineItemsTable
        caption="Cantidades recibidas"
        rows={lines}
        empty={null}
        columns={[
          { header: 'Pendiente', align: 'right', cell: (r) => <span className="num">{formatNumber(r.pending, fmt)}</span> },
          {
            header: 'Recibido',
            align: 'right',
            cell: (r) => <QtyInput label={`Recibido de ${r.label}`} value={values[r.id].qty} max={r.pending} onChange={(v) => patch(r.id, { qty: v })} />,
          },
          {
            header: `Costo (${currency})`,
            align: 'right',
            cell: (r) => <QtyInput label={`Costo de ${r.label}`} value={values[r.id].cost} onChange={(v) => patch(r.id, { cost: v })} />,
          },
          {
            header: 'Lote',
            cell: (r) => (
              <input
                aria-label={`Lote de ${r.label}`}
                value={values[r.id].lot}
                maxLength={60}
                onChange={(e) => patch(r.id, { lot: e.target.value })}
                className="h-9 w-full min-w-24 rounded-[var(--radius-control)] border border-line px-2 text-sm focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none"
              />
            ),
          },
          {
            header: 'Vencimiento',
            cell: (r) => (
              <input
                type="date"
                aria-label={`Vencimiento de ${r.label}`}
                aria-required={r.track_expiry || undefined}
                value={values[r.id].expires}
                onChange={(e) => patch(r.id, { expires: e.target.value })}
                className="h-9 w-full rounded-[var(--radius-control)] border border-line px-2 text-sm focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none"
              />
            ),
          },
        ]}
      />
      <FormGrid className="mt-4">
        <Field label="Remito o factura del proveedor" hint="Número del documento que acompaña la mercadería.">
          {(f) => <Input {...f} maxLength={60} value={document} onChange={(e) => setDocument(e.target.value)} />}
        </Field>
        <Field label="Notas">{(f) => <Input {...f} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </FormGrid>
      <Checkbox
        className="mt-3"
        checked={updateCost}
        onChange={(e) => setUpdateCost(e.target.checked)}
        label="Actualizar el costo de los productos con el de esta recepción"
        description="El costo promedio del stock se recalcula igual, marques o no esta opción."
      />
      {anyPartial && (
        <Callout tone="warn" className="mt-3">
          Es una recepción parcial: la orden queda abierta con lo pendiente.
        </Callout>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
