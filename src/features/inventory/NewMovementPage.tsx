import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatNumber, isoDate, toNumber } from '@/lib/format';
import { idempotencyKey } from '@/lib/utils';
import { optionalNumber, optionalText, quantity } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { useLocations, useWarehouses } from '@/features/shared/lookups';
import { MOVEMENT_TYPES } from '@/features/shared/labels';
import { ProductPicker, searchVariants, type PickedVariant } from '@/features/shared/ProductPicker';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Callout } from '@/components/ui/feedback';
import { Field, FormActions, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';

type ManualType = Extract<Enums<'movement_type'>, 'initial' | 'manual_in' | 'manual_out' | 'adjustment_in' | 'adjustment_out' | 'loss'>;
const TYPES: Array<{ value: ManualType; permission: 'inventory.move' | 'inventory.adjust'; hint: string }> = [
  { value: 'manual_in', permission: 'inventory.move', hint: 'Ingreso sin orden de compra (por ejemplo, producción propia o donación).' },
  { value: 'manual_out', permission: 'inventory.move', hint: 'Salida sin pedido de venta (por ejemplo, consumo interno o muestra).' },
  { value: 'initial', permission: 'inventory.move', hint: 'Carga del stock existente al empezar a usar el sistema.' },
  { value: 'adjustment_in', permission: 'inventory.adjust', hint: 'Corrección a favor cuando el stock real es mayor al registrado.' },
  { value: 'adjustment_out', permission: 'inventory.adjust', hint: 'Corrección en contra cuando el stock real es menor al registrado.' },
  { value: 'loss', permission: 'inventory.adjust', hint: 'Rotura, robo, vencimiento o merma.' },
];
const REASON_REQUIRED: ManualType[] = ['manual_out', 'adjustment_in', 'adjustment_out', 'loss'];
const IS_ENTRY: ManualType[] = ['initial', 'manual_in', 'adjustment_in'];

const schema = z
  .object({
    type: z.enum(['initial', 'manual_in', 'manual_out', 'adjustment_in', 'adjustment_out', 'loss']),
    warehouse_id: z.string().min(1, 'Elegí un depósito.'),
    quantity,
    unit_cost: optionalNumber,
    location_id: z.string().optional(),
    lot_code: optionalText(60),
    expires_at: z.string().optional(),
    reason: optionalText(500),
    occurred_on: z.string().optional(),
  })
  .refine((v) => !REASON_REQUIRED.includes(v.type) || Boolean(v.reason), { path: ['reason'], message: 'Indicá el motivo: queda en el historial.' });

type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;

export default function NewMovementPage() {
  const { orgId, fmt, can } = useOrg();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const warehouses = useWarehouses();
  const allowed = TYPES.filter((t) => can(t.permission));
  const [product, setProduct] = useState<PickedVariant | null>(null);
  const [key, setKey] = useState(() => idempotencyKey('mov'));
  const [done, setDone] = useState<{ label: string; balance: number; productId: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: allowed[0]?.value ?? 'manual_in',
      warehouse_id: params.get('deposito') ?? '',
      quantity: '',
      unit_cost: '',
      location_id: '',
      lot_code: '',
      expires_at: '',
      reason: '',
      occurred_on: '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const type = form.watch('type');
  const warehouseId = form.watch('warehouse_id');
  const locations = useLocations(warehouseId || undefined);
  const isEntry = IS_ENTRY.includes(type);

  // Producto precargado desde la ficha (?variante=).
  const preset = params.get('variante');
  const presetQuery = useQuery({
    queryKey: ['variant-preset', preset],
    enabled: Boolean(preset) && !product,
    queryFn: async () => {
      const v = unwrap(await supabase.from('product_variants').select('sku').eq('id', preset!).single());
      const items = await searchVariants(orgId, v.sku, { onlyActive: false });
      return items.find((i) => i.variant_id === preset) ?? null;
    },
  });
  useEffect(() => {
    if (presetQuery.data && !product) setProduct(presetQuery.data);
  }, [presetQuery.data, product]);

  // Saldo actual del producto en el depósito elegido.
  const balance = useQuery({
    queryKey: ['balance', product?.variant_id, warehouseId],
    enabled: Boolean(product && warehouseId),
    queryFn: async () =>
      (
        await supabase
          .from('inventory_balances')
          .select('on_hand, available, avg_cost')
          .eq('variant_id', product!.variant_id)
          .eq('warehouse_id', warehouseId)
          .maybeSingle()
      ).data,
  });

  useEffect(() => {
    if (product && isEntry && !form.getValues('unit_cost')) form.setValue('unit_cost', String(product.cost_price));
  }, [product, isEntry, form]);

  const onSubmit = form.handleSubmit(async (v) => {
    setSubmitError(null);
    if (!product) {
      setSubmitError('Elegí el producto.');
      return;
    }
    if (product.track_expiry && isEntry && !v.lot_code) {
      setSubmitError('Este producto controla lotes: indicá el lote.');
      return;
    }
    const occurred = v.occurred_on && v.occurred_on !== isoDate(new Date(), fmt.timeZone) ? new Date(`${v.occurred_on}T12:00:00`).toISOString() : undefined;
    const { data, error } = await supabase.rpc('register_stock_movement', {
      p_organization_id: orgId,
      p_variant_id: product.variant_id,
      p_warehouse_id: v.warehouse_id,
      p_movement_type: v.type,
      p_quantity: v.quantity,
      p_idempotency_key: key,
      p_unit_cost: isEntry && v.unit_cost !== null ? v.unit_cost : undefined,
      p_location_id: v.location_id || undefined,
      p_lot_code: v.lot_code ?? undefined,
      p_expires_at: v.expires_at || undefined,
      p_reason: v.reason ?? undefined,
      p_occurred_at: occurred,
    });
    if (error) {
      setSubmitError(errorMessage(error));
      return;
    }
    toast.success('Movimiento registrado.');
    setDone({ label: `${MOVEMENT_TYPES[v.type].label} de ${formatNumber(v.quantity, fmt)} · ${product.name}`, balance: toNumber(data.balance_after), productId: product.product_id });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['stock', orgId] }),
      qc.invalidateQueries({ queryKey: ['movements', orgId] }),
      qc.invalidateQueries({ queryKey: ['products', orgId] }),
      qc.invalidateQueries({ queryKey: ['balance'] }),
    ]);
  });

  const again = () => {
    setDone(null);
    setProduct(null);
    setKey(idempotencyKey('mov'));
    form.reset({ ...form.getValues(), quantity: '', unit_cost: '', lot_code: '', expires_at: '', reason: '' });
  };

  if (allowed.length === 0) {
    return <Callout tone="warn">Tu rol no permite registrar movimientos de stock.</Callout>;
  }

  if (done) {
    return (
      <div className="mx-auto max-w-lg">
        <Panel bodyClassName="p-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-ok" aria-hidden />
          <h1 className="mt-3 text-lg font-semibold text-ink">Movimiento registrado</h1>
          <p className="mt-1 text-sm text-graphite">{done.label}</p>
          <p className="mt-1 text-sm text-zinc-600">
            Saldo en el depósito: <strong className="num">{formatNumber(done.balance, fmt)}</strong>
          </p>
          <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
            <Button onClick={again}>Registrar otro</Button>
            <ButtonLink to={`/productos/${done.productId}`}>Ver producto</ButtonLink>
            <ButtonLink to="/inventario/movimientos" variant="ghost">
              Ir al historial
            </ButtonLink>
          </div>
        </Panel>
      </div>
    );
  }

  const typeHint = TYPES.find((t) => t.value === type)?.hint;

  return (
    <>
      <PageHeader title="Registrar movimiento" description="Toda variación de stock queda en el historial con tu usuario, la fecha y el motivo." />
      <form onSubmit={onSubmit} noValidate className="mx-auto max-w-3xl space-y-5">
        <Panel title="Qué pasó" bodyClassName="space-y-4 p-4">
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium text-graphite">Tipo de movimiento</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {allowed.map((t) => (
                <label
                  key={t.value}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line px-3 py-2 text-sm has-[:checked]:border-wine has-[:checked]:bg-wine-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-wine/30"
                >
                  <input type="radio" value={t.value} className="accent-wine" {...form.register('type')} />
                  <span>{MOVEMENT_TYPES[t.value].label}</span>
                </label>
              ))}
            </div>
            {typeHint && <p className="mt-2 text-xs text-zinc-500">{typeHint}</p>}
          </fieldset>
          <FormGrid>
            <Field label="Depósito" error={errors.warehouse_id?.message} required>
              {(f) => (
                <Select {...f} {...form.register('warehouse_id')}>
                  <option value="">Elegí un depósito</option>
                  {warehouses.data?.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Fecha de la operación" error={errors.occurred_on?.message} hint="Vacío = ahora. Hasta 30 días atrás.">
              {(f) => <Input {...f} type="date" max={isoDate(new Date(), fmt.timeZone)} {...form.register('occurred_on')} />}
            </Field>
          </FormGrid>
        </Panel>

        <Panel title="Producto" bodyClassName="space-y-4 p-4">
          {product ? (
            <div className="flex items-start gap-3 rounded-[var(--radius-control)] border border-line bg-mist px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">{product.name}</span>
                <span className="block text-xs text-zinc-500">
                  {product.sku}
                  {product.barcode ? ` · ${product.barcode}` : ''}
                </span>
                {warehouseId && (
                  <span className="mt-1 block text-xs text-zinc-600">
                    {balance.isPending
                      ? 'Consultando stock…'
                      : `En este depósito: ${formatNumber(balance.data?.on_hand ?? 0, fmt)} en stock · ${formatNumber(balance.data?.available ?? 0, fmt)} disponible`}
                  </span>
                )}
              </span>
              <IconButton label={`Quitar ${product.name}`} onClick={() => setProduct(null)}>
                <X className="size-4" aria-hidden />
              </IconButton>
            </div>
          ) : (
            <ProductPicker label="Buscar producto" onSelect={setProduct} warehouseId={warehouseId || undefined} onlyActive={false} />
          )}
          <FormGrid>
            <Field label={`Cantidad${product?.unit ? ` (${product.unit})` : ''}`} error={errors.quantity?.message} required>
              {(f) => <Input {...f} type="number" step="any" min="0" inputMode="decimal" {...form.register('quantity')} />}
            </Field>
            {isEntry && (
              <Field label="Costo unitario" error={errors.unit_cost?.message} hint="Actualiza el costo promedio del depósito.">
                {(f) => <Input {...f} type="number" step="0.01" min="0" inputMode="decimal" {...form.register('unit_cost')} />}
              </Field>
            )}
            {(locations.data?.length ?? 0) > 0 && (
              <Field label="Ubicación" error={errors.location_id?.message}>
                {(f) => (
                  <Select {...f} {...form.register('location_id')}>
                    <option value="">Sin ubicación específica</option>
                    {locations.data?.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code}
                        {l.description ? ` · ${l.description}` : ''}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {(product?.track_expiry || form.watch('lot_code')) && (
              <>
                <Field label="Lote" error={errors.lot_code?.message} required={Boolean(product?.track_expiry && isEntry)}>
                  {(f) => <Input {...f} {...form.register('lot_code')} />}
                </Field>
                {isEntry && (
                  <Field label="Vencimiento" error={errors.expires_at?.message}>
                    {(f) => <Input {...f} type="date" {...form.register('expires_at')} />}
                  </Field>
                )}
              </>
            )}
          </FormGrid>
          <Field label="Motivo" error={errors.reason?.message} required={REASON_REQUIRED.includes(type)}>
            {(f) => <Textarea {...f} rows={2} placeholder="Por ejemplo: rotura en la descarga del 12/11" {...form.register('reason')} />}
          </Field>
        </Panel>

        {submitError && <Callout tone="danger">{submitError}</Callout>}
        <FormActions>
          <Link to="/inventario/movimientos" className="inline-flex h-10 items-center justify-center rounded-[var(--radius-control)] px-4 text-sm font-medium text-graphite hover:bg-zinc-100">
            Cancelar
          </Link>
          <Button type="submit" loading={isSubmitting}>
            Registrar movimiento
          </Button>
        </FormActions>
      </form>
    </>
  );
}
