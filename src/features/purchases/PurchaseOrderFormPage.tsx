import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { isoDate, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { useSupplierOptions, useWarehouses } from '@/features/shared/lookups';
import { ProductPicker, type PickedVariant } from '@/features/shared/ProductPicker';
import { DocumentLinesEditor, TotalsSummary, totalsOf, validateLines, type DocLine } from '@/features/shared/DocumentLines';
import { VARIANT_EMBED, variantLabel } from '@/features/inventory/shared';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Field, FormActions, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';

interface Initial {
  order?: Tables<'purchase_orders'>;
  lines: DocLine[];
}

export default function PurchaseOrderFormPage() {
  const { orderId } = useParams();
  const existing = useQuery({
    queryKey: ['purchase-order-edit', orderId],
    enabled: Boolean(orderId),
    queryFn: async () => {
      const order = unwrap(await supabase.from('purchase_orders').select('*').eq('id', orderId!).single());
      const items = unwrap(
        await supabase.from('purchase_order_items').select(`id, variant_id, quantity, unit_cost, tax_rate, ${VARIANT_EMBED}`).eq('purchase_order_id', orderId!).order('created_at'),
      );
      const lines: DocLine[] = items.map((i) => ({
        key: i.id,
        id: i.id,
        variant_id: i.variant_id,
        label: variantLabel(i.product_variants),
        sublabel: i.product_variants?.sku ?? '',
        quantity: String(i.quantity),
        price: String(i.unit_cost),
        discount_pct: '0',
        tax_rate: String(i.tax_rate),
      }));
      return { order, lines } satisfies Initial;
    },
  });

  if (!orderId) return <PurchaseOrderForm initial={{ lines: [] }} />;
  if (existing.isPending) return <LoadingBlock />;
  if (existing.isError) return <ErrorState message={errorMessage(existing.error)} onRetry={() => void existing.refetch()} />;
  const { order } = existing.data;
  if (order && !['quote_requested', 'draft'].includes(order.status)) {
    return (
      <>
        <PageHeader title={`Orden ${order.number}`} />
        <Callout tone="warn" title="Esta orden ya no se puede editar">
          Las órdenes emitidas, recibidas o canceladas quedan cerradas para mantener la trazabilidad.{' '}
          <Link to={`/compras/ordenes/${order.id}`} className="font-medium underline">
            Volver a la orden
          </Link>
        </Callout>
      </>
    );
  }
  return <PurchaseOrderForm initial={existing.data} />;
}

function PurchaseOrderForm({ initial }: { initial: Initial }) {
  const { orgId, org, fmt } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const suppliers = useSupplierOptions();
  const warehouses = useWarehouses();
  const o = initial.order;

  const [supplierId, setSupplierId] = useState(o?.supplier_id ?? params.get('proveedor') ?? '');
  const [warehouseId, setWarehouseId] = useState(o?.warehouse_id ?? '');
  const [status, setStatus] = useState<'draft' | 'quote_requested'>(o?.status === 'quote_requested' ? 'quote_requested' : 'draft');
  const [orderDate, setOrderDate] = useState(o?.order_date ?? isoDate(new Date(), fmt.timeZone));
  const [expectedDate, setExpectedDate] = useState(o?.expected_date ?? '');
  const [notes, setNotes] = useState(o?.notes ?? '');
  const [lines, setLines] = useState<DocLine[]>(initial.lines);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Costos y códigos acordados con el proveedor elegido.
  const supplierCosts = useQuery({
    queryKey: ['supplier-costs', supplierId],
    enabled: Boolean(supplierId),
    queryFn: async () => {
      const rows = unwrap(await supabase.from('supplier_products').select('variant_id, cost_price, supplier_sku').eq('supplier_id', supplierId));
      return new Map(rows.map((r) => [r.variant_id, r]));
    },
  });

  const supplier = suppliers.data?.find((s) => s.id === supplierId);
  const chooseSupplier = (id: string) => {
    setSupplierId(id);
    const s = suppliers.data?.find((x) => x.id === id);
    if (s?.lead_time_days != null && !expectedDate) {
      const d = new Date(`${orderDate}T12:00:00`);
      d.setDate(d.getDate() + s.lead_time_days);
      setExpectedDate(isoDate(d, fmt.timeZone));
    }
  };

  const add = (p: PickedVariant) => {
    if (lines.some((l) => l.variant_id === p.variant_id)) {
      toast.error(`${p.name} ya está en la orden: ajustá la cantidad del renglón.`);
      return;
    }
    const agreed = supplierCosts.data?.get(p.variant_id);
    setLines((prev) => [
      ...prev,
      {
        key: p.variant_id,
        variant_id: p.variant_id,
        label: p.name,
        sublabel: agreed?.supplier_sku ? `${p.sku} · código proveedor ${agreed.supplier_sku}` : p.sku,
        quantity: '1',
        price: String(agreed?.cost_price ?? p.cost_price),
        discount_pct: '0',
        tax_rate: String(p.tax_rate),
      },
    ]);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supplierId) return setError('Elegí el proveedor.');
    if (!warehouseId) return setError('Elegí el depósito donde se recibe la mercadería.');
    if (expectedDate && expectedDate < orderDate) return setError('La entrega estimada no puede ser anterior a la fecha de la orden.');
    const problem = validateLines(lines);
    if (problem) return setError(problem);

    setSaving(true);
    const { data, error: rpcError } = await supabase.rpc('save_purchase_order', {
      p_organization_id: orgId,
      p_purchase_order_id: o?.id,
      p_header: { supplier_id: supplierId, warehouse_id: warehouseId, status, order_date: orderDate, expected_date: expectedDate || null, notes },
      p_items: lines.map((l) => ({ id: l.id ?? null, variant_id: l.variant_id, quantity: toNumber(l.quantity), unit_cost: toNumber(l.price), tax_rate: toNumber(l.tax_rate) })),
    });
    setSaving(false);
    if (rpcError) return setError(errorMessage(rpcError));
    toast.success(o ? `Orden ${data.number} guardada.` : `Orden ${data.number} creada.`);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['purchase-orders', orgId] }),
      qc.invalidateQueries({ queryKey: ['purchase-order', data.id] }),
      qc.invalidateQueries({ queryKey: ['purchase-order-edit', data.id] }),
    ]);
    navigate(`/compras/ordenes/${data.id}`, { replace: true });
  };

  const currency = o?.currency ?? org?.currency ?? fmt.currency;

  return (
    <>
      <PageHeader
        title={o ? `Editar orden ${o.number}` : 'Nueva orden de compra'}
        description="Se guarda como borrador o como pedido de cotización. Se emite al proveedor desde la orden, con permiso de aprobación."
      />
      {suppliers.data && suppliers.data.length === 0 && (
        <Callout tone="warn" className="mb-4" title="No hay proveedores activos">
          <Link to="/compras/proveedores" className="font-medium underline">
            Cargá un proveedor
          </Link>{' '}
          antes de crear una orden.
        </Callout>
      )}
      <form onSubmit={submit} noValidate className="space-y-5">
        <Panel title="Datos de la orden" bodyClassName="p-4">
          <FormGrid>
            <Field label="Proveedor" required hint={supplier?.payment_terms ? `Condición de pago: ${supplier.payment_terms}` : undefined}>
              {(f) => (
                <Select {...f} value={supplierId} onChange={(e) => chooseSupplier(e.target.value)}>
                  <option value="">Elegí un proveedor</option>
                  {suppliers.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Depósito de recepción" required>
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
            <Field label="Fecha" required>
              {(f) => <Input {...f} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />}
            </Field>
            <Field label="Entrega estimada" hint={supplier?.lead_time_days != null ? `Demora habitual: ${supplier.lead_time_days} días.` : undefined}>
              {(f) => <Input {...f} type="date" min={orderDate} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />}
            </Field>
          </FormGrid>
          <fieldset className="mt-4">
            <legend className="text-[13px] font-medium text-graphite">Tipo</legend>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="po-status" className="size-4 accent-wine" checked={status === 'draft'} onChange={() => setStatus('draft')} />
                Borrador de orden
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="po-status" className="size-4 accent-wine" checked={status === 'quote_requested'} onChange={() => setStatus('quote_requested')} />
                Solicitud de cotización
              </label>
            </div>
          </fieldset>
          <Field label="Notas" className="mt-4">
            {(f) => <Textarea {...f} rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </Panel>

        <Panel title="Productos" description="Costos sin IVA. Si el proveedor tiene un costo acordado para el producto, se usa ese.">
          <div className="border-b border-line p-4">
            <ProductPicker onSelect={add} onlyActive={false} />
          </div>
          <DocumentLinesEditor lines={lines} onChange={setLines} priceLabel="Costo unit." />
          {lines.length > 0 && <TotalsSummary totals={totalsOf(lines)} currency={currency} />}
        </Panel>

        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <FormActions>
          <ButtonLink to={o ? `/compras/ordenes/${o.id}` : '/compras/ordenes'} variant="secondary">
            Cancelar
          </ButtonLink>
          <Button type="submit" loading={saving}>
            {o ? 'Guardar cambios' : 'Crear orden'}
          </Button>
        </FormActions>
      </form>
    </>
  );
}
