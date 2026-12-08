import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImageOff, PackagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent, toNumber } from '@/lib/format';
import { optionalNumber, optionalText } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useCategories, useMemberNames, useSupplierOptions, useWarehouses } from '@/features/shared/lookups';
import { MOVEMENT_TYPES, PRODUCT_STATUS } from '@/features/shared/labels';
import { useSignedUrl } from '@/features/shared/storage';
import { DetailList, PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

export default function ProductDetailPage() {
  const { productId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useCategories();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [variantOpen, setVariantOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);

  const product = useQuery({
    queryKey: ['product', productId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('products')
          .select('*, brands(name), units_of_measure(code, name)')
          .eq('id', productId)
          .is('deleted_at', null)
          .single(),
      ),
  });
  const variants = useQuery({
    queryKey: ['product-variants', productId],
    queryFn: async () =>
      unwrap(
        await supabase.from('product_variants').select('*').eq('product_id', productId).is('deleted_at', null).order('is_default', { ascending: false }).order('name'),
      ),
  });
  const variantIds = variants.data?.map((v) => v.id) ?? [];
  const balances = useQuery({
    queryKey: ['product-balances', productId, variantIds],
    enabled: can('inventory.read') && variantIds.length > 0,
    queryFn: async () =>
      unwrap(await supabase.from('inventory_balances').select('*, warehouses(name, code)').in('variant_id', variantIds).order('on_hand', { ascending: false })),
  });
  const movements = useQuery({
    queryKey: ['product-movements', productId, variantIds],
    enabled: can('inventory.read') && variantIds.length > 0,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('inventory_movements')
          .select('id, movement_type, quantity, balance_after, unit_cost, occurred_at, reason, lot_code, created_by, variant_id, warehouses(name)')
          .in('variant_id', variantIds)
          .order('occurred_at', { ascending: false })
          .limit(15),
      ),
  });
  const lots = useQuery({
    queryKey: ['product-lots', productId, variantIds],
    enabled: can('inventory.read') && Boolean(product.data?.track_expiry) && variantIds.length > 0,
    queryFn: async () =>
      unwrap(await supabase.from('v_lot_stock').select('*').in('variant_id', variantIds).gt('quantity', 0).order('expires_at', { ascending: true })),
  });
  const suppliers = useQuery({
    queryKey: ['product-suppliers', productId, variantIds],
    enabled: can('suppliers.read') && variantIds.length > 0,
    queryFn: async () => unwrap(await supabase.from('supplier_products').select('*, suppliers(name)').in('variant_id', variantIds)),
  });
  const warehouses = useWarehouses({ includeInactive: true });
  const members = useMemberNames();
  const image = useSignedUrl('product-images', product.data?.image_path);

  const remove = useMutation({
    mutationFn: async () => unwrap(await supabase.from('products').update({ deleted_at: new Date().toISOString() }).eq('id', productId)),
    onSuccess: async () => {
      toast.success('Producto eliminado.');
      await qc.invalidateQueries({ queryKey: ['products', orgId] });
      navigate('/productos', { replace: true });
    },
    onError: (e) => toast.error(e),
  });

  if (product.isPending) return <LoadingBlock />;
  if (product.isError) return <ErrorState message={errorMessage(product.error)} onRetry={() => void product.refetch()} />;
  const p = product.data;
  // En puntos porcentuales, como espera formatPercent.
  const margin = toNumber(p.sale_price) > 0 ? ((toNumber(p.sale_price) - toNumber(p.cost_price)) / toNumber(p.sale_price)) * 100 : null;
  const totalOnHand = (balances.data ?? []).reduce((a, b) => a + toNumber(b.on_hand), 0);
  const variantName = (id: string) => variants.data?.find((v) => v.id === id);
  const whName = (id: string | null) => warehouses.data?.find((w) => w.id === id)?.name ?? '—';
  const defaultVariant = variants.data?.find((v) => v.is_default);

  return (
    <>
      <PageHeader
        title={p.name}
        meta={
          <>
            <Badge tone={PRODUCT_STATUS[p.status].tone}>{PRODUCT_STATUS[p.status].label}</Badge>
            <span className="text-sm text-zinc-500">SKU {p.sku}</span>
            {p.barcode && <span className="text-sm text-zinc-500">· {p.barcode}</span>}
          </>
        }
        actions={
          <>
            {can('inventory.move') && defaultVariant && (
              <ButtonLink to={`/inventario/movimientos/nuevo?variante=${defaultVariant.id}`} icon={<PackagePlus className="size-4" aria-hidden />}>
                Registrar movimiento
              </ButtonLink>
            )}
            {can('products.write') && (
              <ButtonLink to={`/productos/${p.id}/editar`} variant="primary" icon={<Pencil className="size-4" aria-hidden />}>
                Editar
              </ButtonLink>
            )}
            {can('products.delete') && (
              <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmDelete(true)}>
                Eliminar
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel title="Ficha">
            <DetailList
              columns={3}
              items={[
                { label: 'Categoría', value: categoryPath(p.category_id, categories.data) || '—' },
                { label: 'Marca', value: p.brands?.name ?? '—' },
                { label: 'Unidad', value: p.units_of_measure ? `${p.units_of_measure.code} · ${p.units_of_measure.name}` : '—' },
                { label: 'Costo', value: formatMoney(p.cost_price, fmt) },
                { label: 'Precio de venta', value: formatMoney(p.sale_price, fmt) },
                { label: 'Margen sobre precio', value: margin === null ? '—' : formatPercent(margin, fmt) },
                { label: 'IVA', value: `${formatNumber(p.tax_rate, fmt)} %` },
                { label: 'Stock mínimo / máximo', value: `${formatNumber(p.min_stock, fmt)} / ${p.max_stock != null ? formatNumber(p.max_stock, fmt) : '—'}` },
                { label: 'Lotes y vencimientos', value: p.track_expiry ? 'Sí' : 'No' },
              ]}
            />
            {p.description && <p className="border-t border-line px-4 py-3 text-sm whitespace-pre-line text-graphite">{p.description}</p>}
          </Panel>

          {can('inventory.read') && (
            <Panel title="Stock por depósito" description={`Total: ${formatNumber(totalOnHand, fmt)} ${p.units_of_measure?.code ?? ''}`}>
              {balances.isPending ? (
                <LoadingBlock height="h-24" />
              ) : balances.isError ? (
                <ErrorState message="No se pudo cargar el stock." onRetry={() => void balances.refetch()} />
              ) : balances.data.length === 0 ? (
                <EmptyState title="Sin stock registrado" description="Registrá un ingreso o recibí una compra para tener stock." className="py-6" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Stock por depósito</caption>
                    <thead>
                      <tr className="border-b border-line text-left text-xs text-zinc-500">
                        <th scope="col" className="px-4 py-2 font-medium">Depósito</th>
                        {(variants.data?.length ?? 0) > 1 && <th scope="col" className="px-4 py-2 font-medium">Variante</th>}
                        <th scope="col" className="px-4 py-2 text-right font-medium">En stock</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Reservado</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Disponible</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">En tránsito</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Costo prom.</th>
                      </tr>
                    </thead>
                    <tbody className="num">
                      {balances.data.map((b) => (
                        <tr key={b.id} className="border-b border-line last:border-0">
                          <td className="px-4 py-2 font-medium text-ink">{b.warehouses?.name}</td>
                          {(variants.data?.length ?? 0) > 1 && <td className="px-4 py-2">{variantName(b.variant_id)?.name}</td>}
                          <td className="px-4 py-2 text-right">{formatNumber(b.on_hand, fmt)}</td>
                          <td className="px-4 py-2 text-right">{formatNumber(toNumber(b.reserved) + toNumber(b.committed), fmt)}</td>
                          <td className={cn('px-4 py-2 text-right font-medium', toNumber(b.available) <= 0 && 'text-danger')}>{formatNumber(b.available, fmt)}</td>
                          <td className="px-4 py-2 text-right">{formatNumber(b.in_transit, fmt)}</td>
                          <td className="px-4 py-2 text-right">{formatMoney(b.avg_cost, fmt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          )}

          {can('inventory.read') && (
            <Panel
              title="Últimos movimientos"
              actions={
                <Link to={`/inventario/movimientos?producto=${p.id}`} className="text-sm font-medium text-wine hover:underline">
                  Ver historial completo
                </Link>
              }
            >
              {movements.isPending ? (
                <LoadingBlock height="h-24" />
              ) : movements.isError ? (
                <ErrorState message="No se pudieron cargar los movimientos." onRetry={() => void movements.refetch()} />
              ) : movements.data.length === 0 ? (
                <EmptyState title="Sin movimientos" className="py-6" />
              ) : (
                <ul className="divide-y divide-line">
                  {movements.data.map((m) => (
                    <li key={m.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-ink">
                          {MOVEMENT_TYPES[m.movement_type].label} · {m.warehouses?.name}
                          {m.lot_code ? ` · lote ${m.lot_code}` : ''}
                        </span>
                        <span className="block text-xs text-zinc-500">
                          {formatDateTime(m.occurred_at, fmt)}
                          {m.created_by && members.data?.get(m.created_by) ? ` · ${members.data.get(m.created_by)}` : ''}
                          {m.reason ? ` · ${m.reason}` : ''}
                        </span>
                      </span>
                      <span className="num text-right text-sm">
                        <span className={cn('block font-semibold', toNumber(m.quantity) >= 0 ? 'text-ok' : 'text-danger')}>
                          {toNumber(m.quantity) > 0 ? '+' : ''}
                          {formatNumber(m.quantity, fmt)}
                        </span>
                        <span className="block text-xs text-zinc-500">queda {formatNumber(m.balance_after, fmt)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {p.track_expiry && can('inventory.read') && (
            <Panel title="Lotes con stock">
              {lots.isPending ? (
                <LoadingBlock height="h-20" />
              ) : lots.isError ? (
                <ErrorState message="No se pudieron cargar los lotes." onRetry={() => void lots.refetch()} />
              ) : lots.data.length === 0 ? (
                <EmptyState title="Sin lotes con stock" className="py-6" />
              ) : (
                <ul className="divide-y divide-line">
                  {lots.data.map((l) => (
                    <li key={`${l.warehouse_id}-${l.variant_id}-${l.lot_code}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span>
                        <span className="font-medium text-ink">Lote {l.lot_code ?? 'sin código'}</span>
                        <span className="block text-xs text-zinc-500">{whName(l.warehouse_id)}</span>
                      </span>
                      <span className="num text-right">
                        {formatNumber(l.quantity, fmt)}
                        <span className="block text-xs text-zinc-500">vence {l.expires_at ? formatDate(l.expires_at, fmt) : '—'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-5">
          <Panel bodyClassName="p-4">
            <div className="grid aspect-square place-items-center overflow-hidden rounded-[var(--radius-control)] bg-zinc-50">
              {image.data ? (
                <img src={image.data} alt={`Imagen de ${p.name}`} className="size-full object-contain" width={320} height={320} />
              ) : (
                <span className="flex flex-col items-center gap-2 text-sm text-zinc-400">
                  <ImageOff className="size-7" aria-hidden />
                  Sin imagen
                </span>
              )}
            </div>
          </Panel>

          <Panel
            title="Variantes"
            actions={
              can('products.write') && (
                <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setVariantOpen(true)}>
                  Agregar
                </Button>
              )
            }
          >
            {variants.isPending ? (
              <LoadingBlock height="h-20" />
            ) : variants.isError ? (
              <ErrorState message="No se pudieron cargar las variantes." onRetry={() => void variants.refetch()} />
            ) : (
              <ul className="divide-y divide-line">
                {variants.data.map((v) => (
                  <li key={v.id} className="px-4 py-2.5 text-sm">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">{v.is_default ? 'Principal' : v.name}</span>
                      {!v.is_active && <Badge>Inactiva</Badge>}
                    </span>
                    <span className="block text-xs text-zinc-500">
                      {v.sku}
                      {v.barcode ? ` · ${v.barcode}` : ''}
                      {v.sale_price != null ? ` · ${formatMoney(v.sale_price, fmt)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {can('suppliers.read') && (
            <Panel
              title="Proveedores"
              actions={
                can('suppliers.write') && (
                  <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setSupplierOpen(true)}>
                    Vincular
                  </Button>
                )
              }
            >
              {suppliers.isPending ? (
                <LoadingBlock height="h-16" />
              ) : suppliers.isError ? (
                <ErrorState message="No se pudieron cargar los proveedores." />
              ) : suppliers.data.length === 0 ? (
                <EmptyState title="Sin proveedores vinculados" description="Vincular proveedores mejora la reposición sugerida." className="py-6" />
              ) : (
                <SupplierLinks rows={suppliers.data} productId={productId} />
              )}
            </Panel>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutateAsync()}
        title={`Eliminar ${p.name}`}
        description="El producto deja de aparecer en listados y búsquedas. Su historial de movimientos, compras y ventas se conserva. Solo se puede revertir desde la base de datos."
        confirmLabel="Eliminar producto"
      />
      {variantOpen && <VariantDialog productId={productId} productName={p.name} onClose={() => setVariantOpen(false)} />}
      {supplierOpen && variants.data && <SupplierLinkDialog variants={variants.data} onClose={() => setSupplierOpen(false)} productId={productId} />}
    </>
  );
}

function SupplierLinks({ rows, productId }: { rows: Array<{ id: string; supplier_id: string; supplier_sku: string | null; cost_price: number | null; lead_time_days: number | null; is_preferred: boolean; suppliers: { name: string } | null }>; productId: string }) {
  const { fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const unlink = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('supplier_products').delete().eq('id', id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['product-suppliers', productId] }),
    onError: (e) => toast.error(e),
  });
  return (
    <ul className="divide-y divide-line">
      {rows.map((s) => (
        <li key={s.id} className="flex items-center gap-2 px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1">
            <Link to={`/compras/proveedores/${s.supplier_id}`} className="font-medium text-ink hover:underline">
              {s.suppliers?.name}
            </Link>
            {s.is_preferred && <Badge tone="wine" className="ml-2">Preferido</Badge>}
            <span className="block text-xs text-zinc-500">
              {s.supplier_sku ? `Cód. ${s.supplier_sku} · ` : ''}
              {s.cost_price != null ? formatMoney(s.cost_price, fmt) : 'Sin costo'}
              {s.lead_time_days != null ? ` · ${s.lead_time_days} días` : ''}
            </span>
          </span>
          {can('suppliers.write') && (
            <IconButton label={`Desvincular ${s.suppliers?.name ?? 'proveedor'}`} onClick={() => unlink.mutate(s.id)}>
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  );
}

const variantSchema = z.object({
  name: z.string().trim().min(1, 'Ingresá el nombre (por ejemplo, “Talle L”).').max(120),
  sku: z.string().trim().min(1, 'Ingresá el SKU.').max(64).regex(/^[A-Za-z0-9._\-/]+$/, 'Sin espacios ni símbolos especiales.'),
  barcode: optionalText(64),
  cost_price: optionalNumber,
  sale_price: optionalNumber,
});

function VariantDialog({ productId, productName, onClose }: { productId: string; productName: string; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof variantSchema>, unknown, z.output<typeof variantSchema>>({
    resolver: zodResolver(variantSchema),
    defaultValues: { name: '', sku: '', barcode: '', cost_price: '', sale_price: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const { error: e } = await supabase.from('product_variants').insert({
      organization_id: orgId,
      product_id: productId,
      name: v.name,
      sku: v.sku,
      barcode: v.barcode ?? null,
      cost_price: v.cost_price,
      sale_price: v.sale_price,
      is_default: false,
    });
    if (e) return setError(errorMessage(e));
    toast.success('Variante agregada.');
    await qc.invalidateQueries({ queryKey: ['product-variants', productId] });
    onClose();
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Nueva variante de ${productName}`}
      description="Si dejás los precios vacíos se usan los del producto."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="variant-form" loading={isSubmitting}>
            Agregar variante
          </Button>
        </>
      }
    >
      <form id="variant-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre" error={errors.name?.message} required>
            {(f) => <Input {...f} {...form.register('name')} />}
          </Field>
          <Field label="SKU" error={errors.sku?.message} required>
            {(f) => <Input {...f} {...form.register('sku')} />}
          </Field>
          <Field label="Código de barras" error={errors.barcode?.message}>
            {(f) => <Input {...f} {...form.register('barcode')} />}
          </Field>
          <span />
          <Field label="Costo" error={errors.cost_price?.message}>
            {(f) => <Input {...f} type="number" step="0.01" min="0" {...form.register('cost_price')} />}
          </Field>
          <Field label="Precio de venta" error={errors.sale_price?.message}>
            {(f) => <Input {...f} type="number" step="0.01" min="0" {...form.register('sale_price')} />}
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

const supplierLinkSchema = z.object({
  supplier_id: z.string().min(1, 'Elegí un proveedor.'),
  variant_id: z.string().min(1),
  supplier_sku: optionalText(64),
  cost_price: optionalNumber,
  lead_time_days: optionalNumber,
  is_preferred: z.boolean(),
});

function SupplierLinkDialog({ variants, productId, onClose }: { variants: Array<{ id: string; name: string; is_default: boolean }>; productId: string; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const supplierOptions = useSupplierOptions();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof supplierLinkSchema>, unknown, z.output<typeof supplierLinkSchema>>({
    resolver: zodResolver(supplierLinkSchema),
    defaultValues: { supplier_id: '', variant_id: variants[0]?.id ?? '', supplier_sku: '', cost_price: '', lead_time_days: '', is_preferred: false },
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const { error: e } = await supabase.from('supplier_products').insert({
      organization_id: orgId,
      supplier_id: v.supplier_id,
      variant_id: v.variant_id,
      supplier_sku: v.supplier_sku ?? null,
      cost_price: v.cost_price,
      lead_time_days: v.lead_time_days,
      is_preferred: v.is_preferred,
    });
    if (e) return setError(errorMessage(e));
    toast.success('Proveedor vinculado.');
    await qc.invalidateQueries({ queryKey: ['product-suppliers', productId] });
    onClose();
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Vincular proveedor"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="supplier-link-form" loading={isSubmitting}>
            Vincular
          </Button>
        </>
      }
    >
      <form id="supplier-link-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Proveedor" error={errors.supplier_id?.message} required>
          {(f) => (
            <Select {...f} {...form.register('supplier_id')}>
              <option value="">Elegí un proveedor</option>
              {supplierOptions.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {variants.length > 1 && (
          <Field label="Variante" error={errors.variant_id?.message} required>
            {(f) => (
              <Select {...f} {...form.register('variant_id')}>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.is_default ? 'Principal' : v.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <FormGrid>
          <Field label="Código del proveedor" error={errors.supplier_sku?.message}>
            {(f) => <Input {...f} {...form.register('supplier_sku')} />}
          </Field>
          <Field label="Costo del proveedor" error={errors.cost_price?.message}>
            {(f) => <Input {...f} type="number" step="0.01" min="0" {...form.register('cost_price')} />}
          </Field>
          <Field label="Demora de entrega (días)" error={errors.lead_time_days?.message}>
            {(f) => <Input {...f} type="number" step="1" min="0" {...form.register('lead_time_days')} />}
          </Field>
        </FormGrid>
        <Checkbox {...form.register('is_preferred')} label="Proveedor preferido para reposición" />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
