import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatNumber, isoDate, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { useWarehouses } from '@/features/shared/lookups';
import { ProductPicker, type PickedVariant } from '@/features/shared/ProductPicker';
import { CustomerPicker, type PickedCustomer } from '@/features/shared/CustomerPicker';
import { DocumentLinesEditor, TotalsSummary, totalsOf, validateLines, type DocLine } from '@/features/shared/DocumentLines';
import { VARIANT_EMBED, variantLabel } from '@/features/inventory/shared';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Field, FormActions, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';

interface Initial {
  order?: Tables<'sales_orders'>;
  customer: PickedCustomer | null;
  lines: DocLine[];
}

export default function SalesOrderFormPage() {
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const presetCustomer = params.get('cliente');

  const existing = useQuery({
    queryKey: ['sales-order-edit', orderId],
    enabled: Boolean(orderId),
    queryFn: async () => {
      const order = unwrap(await supabase.from('sales_orders').select('*, customers(id, name)').eq('id', orderId!).single());
      const items = unwrap(
        await supabase
          .from('sales_order_items')
          .select(`id, variant_id, quantity, unit_price, discount_pct, tax_rate, ${VARIANT_EMBED}`)
          .eq('sales_order_id', orderId!)
          .order('created_at'),
      );
      const balances = items.length
        ? unwrap(
            await supabase
              .from('inventory_balances')
              .select('variant_id, available')
              .eq('warehouse_id', order.warehouse_id)
              .in(
                'variant_id',
                items.map((i) => i.variant_id),
              ),
          )
        : [];
      const available = new Map(balances.map((b) => [b.variant_id, toNumber(b.available)]));
      const lines: DocLine[] = items.map((i) => ({
        key: i.id,
        id: i.id,
        variant_id: i.variant_id,
        label: variantLabel(i.product_variants),
        sublabel: i.product_variants?.sku ?? '',
        quantity: String(i.quantity),
        price: String(i.unit_price),
        discount_pct: String(i.discount_pct),
        tax_rate: String(i.tax_rate),
        available: available.get(i.variant_id) ?? 0,
      }));
      return { order, customer: order.customers, lines } satisfies Initial;
    },
  });
  const preset = useQuery({
    queryKey: ['customer-name', presetCustomer],
    enabled: !orderId && Boolean(presetCustomer),
    queryFn: async () => unwrap(await supabase.from('customers').select('id, name').eq('id', presetCustomer!).single()),
  });

  if (!orderId) {
    if (presetCustomer && preset.isPending) return <LoadingBlock />;
    return <SalesOrderForm initial={{ customer: preset.data ?? null, lines: [] }} />;
  }
  if (existing.isPending) return <LoadingBlock />;
  if (existing.isError) return <ErrorState message={errorMessage(existing.error)} onRetry={() => void existing.refetch()} />;
  const { order } = existing.data;
  if (order && order.status !== 'quote') {
    return (
      <>
        <PageHeader title={`Pedido ${order.number}`} />
        <Callout tone="warn" title="Este pedido ya no se puede editar">
          Un pedido confirmado tiene stock reservado; para cambiarlo, cancelalo y armá otro presupuesto.{' '}
          <Link to={`/ventas/pedidos/${order.id}`} className="font-medium underline">
            Volver al pedido
          </Link>
        </Callout>
      </>
    );
  }
  return <SalesOrderForm initial={existing.data} />;
}

function SalesOrderForm({ initial }: { initial: Initial }) {
  const { orgId, org, fmt } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const warehouses = useWarehouses();
  const o = initial.order;
  const defaultValid = () => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return isoDate(d, fmt.timeZone);
  };

  const [customer, setCustomer] = useState<PickedCustomer | null>(initial.customer);
  const [warehouseId, setWarehouseId] = useState(o?.warehouse_id ?? (warehouses.data?.length === 1 ? warehouses.data[0].id : ''));
  const [orderDate, setOrderDate] = useState(o?.order_date ?? isoDate(new Date(), fmt.timeZone));
  const [validUntil, setValidUntil] = useState(o ? (o.valid_until ?? '') : defaultValid());
  const [notes, setNotes] = useState(o?.notes ?? '');
  const [lines, setLines] = useState<DocLine[]>(initial.lines);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = (p: PickedVariant) => {
    if (lines.some((l) => l.variant_id === p.variant_id)) {
      toast.error(`${p.name} ya está en el presupuesto: ajustá la cantidad del renglón.`);
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        key: p.variant_id,
        variant_id: p.variant_id,
        label: p.name,
        sublabel: p.sku,
        quantity: '1',
        price: String(p.sale_price),
        discount_pct: '0',
        tax_rate: String(p.tax_rate),
        available: p.available,
      },
    ]);
  };

  const changeWarehouse = (id: string) => {
    setWarehouseId(id);
    // La disponibilidad mostrada corresponde al depósito anterior: se recalcula al guardar y confirmar.
    setLines((prev) => prev.map((l) => ({ ...l, available: undefined })));
  };

  const short = lines.filter((l) => l.available !== undefined && toNumber(l.quantity) > l.available);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customer) return setError('Elegí el cliente.');
    if (!warehouseId) return setError('Elegí el depósito desde el que se entrega.');
    if (validUntil && validUntil < orderDate) return setError('La validez no puede ser anterior a la fecha del presupuesto.');
    const problem = validateLines(lines);
    if (problem) return setError(problem);

    setSaving(true);
    const { data, error: rpcError } = await supabase.rpc('save_sales_order', {
      p_organization_id: orgId,
      p_sales_order_id: o?.id,
      p_header: { customer_id: customer.id, warehouse_id: warehouseId, order_date: orderDate, valid_until: validUntil || null, notes },
      p_items: lines.map((l) => ({
        id: l.id ?? null,
        variant_id: l.variant_id,
        quantity: toNumber(l.quantity),
        unit_price: toNumber(l.price),
        discount_pct: toNumber(l.discount_pct),
        tax_rate: toNumber(l.tax_rate),
      })),
    });
    setSaving(false);
    if (rpcError) return setError(errorMessage(rpcError));
    toast.success(o ? `Presupuesto ${data.number} guardado.` : `Presupuesto ${data.number} creado.`);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['sales-orders', orgId] }),
      qc.invalidateQueries({ queryKey: ['sales-order', data.id] }),
      qc.invalidateQueries({ queryKey: ['sales-order-edit', data.id] }),
    ]);
    navigate(`/ventas/pedidos/${data.id}`, { replace: true });
  };

  return (
    <>
      <PageHeader
        title={o ? `Editar presupuesto ${o.number}` : 'Nuevo presupuesto'}
        description="El presupuesto no mueve stock. Al confirmarlo se reservan las cantidades en el depósito elegido."
      />
      <form onSubmit={submit} noValidate className="space-y-5">
        <Panel title="Cliente y condiciones" bodyClassName="p-4">
          <FormGrid>
            <Field label="Cliente" required className="sm:col-span-2">
              {(f) => <CustomerPicker inputId={f.id} value={customer} onChange={setCustomer} />}
            </Field>
            <Field label="Depósito de entrega" required>
              {(f) => (
                <Select {...f} value={warehouseId} onChange={(e) => changeWarehouse(e.target.value)}>
                  <option value="">Elegí un depósito</option>
                  {warehouses.data?.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Fecha" required>
              {(f) => <Input {...f} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />}
            </Field>
            <Field label="Válido hasta">
              {(f) => <Input {...f} type="date" min={orderDate} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />}
            </Field>
          </FormGrid>
          <Field label="Notas para el cliente" className="mt-4">
            {(f) => <Textarea {...f} rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </Panel>

        <Panel title="Productos" description="Precios sin IVA. El precio sugerido es el de lista del producto.">
          <div className="border-b border-line p-4">
            <ProductPicker onSelect={add} warehouseId={warehouseId || undefined} disabled={!warehouseId} label={warehouseId ? 'Agregar producto' : 'Elegí primero el depósito'} />
          </div>
          <DocumentLinesEditor lines={lines} onChange={setLines} priceLabel="Precio unit." withDiscount showAvailable />
          {lines.length > 0 && <TotalsSummary totals={totalsOf(lines)} currency={o?.currency ?? org?.currency ?? fmt.currency} withDiscount />}
        </Panel>

        {short.length > 0 && (
          <Callout tone="warn" title="Stock insuficiente para confirmar">
            {short.map((l) => `${l.label} (disponible ${formatNumber(l.available, fmt)})`).join('; ')}. Podés guardar el presupuesto igual, pero no se va a poder
            confirmar hasta que haya stock.
          </Callout>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <FormActions>
          <ButtonLink to={o ? `/ventas/pedidos/${o.id}` : '/ventas/pedidos'} variant="secondary">
            Cancelar
          </ButtonLink>
          <Button type="submit" loading={saving}>
            {o ? 'Guardar cambios' : 'Crear presupuesto'}
          </Button>
        </FormActions>
      </form>
    </>
  );
}
