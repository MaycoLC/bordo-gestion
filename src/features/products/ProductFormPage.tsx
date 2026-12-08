import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { idempotencyKey } from '@/lib/utils';
import { useObjectUrl } from '@/lib/hooks';
import { money, optionalId, optionalNumber, optionalText, percent } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useBrands, useCategories, useUnits, useWarehouses } from '@/features/shared/lookups';
import { PRODUCT_STATUS } from '@/features/shared/labels';
import { ACCEPT, safeFileName, uploadFile, useSignedUrl, validateFile } from '@/features/shared/storage';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Checkbox, Field, FormActions, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/Toast';

const schema = z
  .object({
    name: z.string().trim().min(2, 'Ingresá el nombre.').max(200),
    sku: z
      .string()
      .trim()
      .min(1, 'Ingresá el SKU.')
      .max(64)
      .regex(/^[A-Za-z0-9._\-/]+$/, 'Usá letras, números, punto, guion o barra (sin espacios).'),
    barcode: optionalText(64),
    description: optionalText(2000),
    category_id: optionalId,
    brand_id: optionalId,
    unit_id: optionalId,
    cost_price: money,
    sale_price: money,
    tax_rate: percent,
    min_stock: optionalNumber,
    max_stock: optionalNumber,
    reorder_qty: optionalNumber,
    track_expiry: z.boolean(),
    status: z.enum(['active', 'inactive', 'discontinued']),
    initial_warehouse: z.string().optional(),
    initial_qty: optionalNumber,
  })
  .refine((v) => v.max_stock === null || v.min_stock === null || v.max_stock >= v.min_stock, {
    path: ['max_stock'],
    message: 'El máximo no puede ser menor que el mínimo.',
  })
  .refine((v) => !v.initial_qty || Boolean(v.initial_warehouse), { path: ['initial_warehouse'], message: 'Elegí el depósito del stock inicial.' });

type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;

export default function ProductFormPage() {
  const { productId } = useParams();
  const editing = Boolean(productId);
  const { orgId, can, settings } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useCategories();
  const brands = useBrands();
  const units = useUnits();
  const warehouses = useWarehouses();
  const [image, setImage] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const preview = useObjectUrl(image);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const product = useQuery({
    queryKey: ['product', productId],
    enabled: editing,
    queryFn: async () => unwrap(await supabase.from('products').select('*').eq('id', productId!).is('deleted_at', null).single()),
  });
  const currentImage = useSignedUrl('product-images', product.data?.image_path);

  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      description: '',
      category_id: '',
      brand_id: '',
      unit_id: '',
      cost_price: '0',
      sale_price: '0',
      tax_rate: String(settings?.default_tax_rate ?? 21),
      min_stock: '',
      max_stock: '',
      reorder_qty: '',
      track_expiry: false,
      status: 'active',
      initial_warehouse: '',
      initial_qty: '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    const p = product.data;
    if (!p) return;
    form.reset({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode ?? '',
      description: p.description ?? '',
      category_id: p.category_id ?? '',
      brand_id: p.brand_id ?? '',
      unit_id: p.unit_id ?? '',
      cost_price: String(p.cost_price),
      sale_price: String(p.sale_price),
      tax_rate: String(p.tax_rate),
      min_stock: p.min_stock ? String(p.min_stock) : '',
      max_stock: p.max_stock != null ? String(p.max_stock) : '',
      reorder_qty: p.reorder_qty != null ? String(p.reorder_qty) : '',
      track_expiry: p.track_expiry,
      status: p.status,
      initial_warehouse: '',
      initial_qty: '',
    });
  }, [product.data, form]);

  const onSubmit = form.handleSubmit(async (v) => {
    setSubmitError(null);
    const payload = {
      name: v.name,
      sku: v.sku,
      barcode: v.barcode ?? null,
      description: v.description ?? null,
      category_id: v.category_id ?? null,
      brand_id: v.brand_id ?? null,
      unit_id: v.unit_id ?? null,
      cost_price: v.cost_price,
      sale_price: v.sale_price,
      tax_rate: v.tax_rate,
      min_stock: v.min_stock ?? 0,
      max_stock: v.max_stock,
      reorder_qty: v.reorder_qty,
      track_expiry: v.track_expiry,
      status: v.status,
    };
    try {
      const saved = editing
        ? unwrap(await supabase.from('products').update(payload).eq('id', productId!).select('id').single())
        : unwrap(await supabase.from('products').insert({ ...payload, organization_id: orgId }).select('id').single());

      if (image) {
        const path = await uploadFile('product-images', `${orgId}/${saved.id}/${safeFileName(image.name)}`, image);
        unwrap(await supabase.from('products').update({ image_path: path }).eq('id', saved.id));
      }

      if (!editing && v.initial_qty && v.initial_warehouse) {
        const variant = unwrap(
          await supabase.from('product_variants').select('id').eq('product_id', saved.id).eq('is_default', true).single(),
        );
        const { error } = await supabase.rpc('register_stock_movement', {
          p_organization_id: orgId,
          p_variant_id: variant.id,
          p_warehouse_id: v.initial_warehouse,
          p_movement_type: 'initial',
          p_quantity: v.initial_qty,
          p_unit_cost: v.cost_price,
          p_idempotency_key: idempotencyKey('initial'),
          p_reason: 'Stock inicial al dar de alta el producto',
        });
        if (error) {
          toast.error(`El producto se creó, pero no se pudo registrar el stock inicial: ${errorMessage(error)}`);
        }
      }

      await qc.invalidateQueries({ queryKey: ['products', orgId] });
      await qc.invalidateQueries({ queryKey: ['product', saved.id] });
      toast.success(editing ? 'Producto actualizado.' : 'Producto creado.');
      navigate(`/productos/${saved.id}`, { replace: true });
    } catch (e) {
      setSubmitError(errorMessage(e));
    }
  });

  if (editing && product.isPending) return <LoadingBlock />;
  if (editing && product.isError) return <ErrorState message={errorMessage(product.error)} onRetry={() => void product.refetch()} />;

  return (
    <>
      <PageHeader
        title={editing ? `Editar ${product.data?.name ?? 'producto'}` : 'Nuevo producto'}
        description={editing ? 'Los cambios de precio no modifican pedidos ya confirmados.' : 'Los campos con * son obligatorios.'}
      />
      <form onSubmit={onSubmit} noValidate className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel title="Datos generales" bodyClassName="space-y-4 p-4">
            <Field label="Nombre" error={errors.name?.message} required>
              {(f) => <Input {...f} {...form.register('name')} />}
            </Field>
            <FormGrid>
              <Field label="SKU (código interno)" error={errors.sku?.message} required>
                {(f) => <Input {...f} autoCapitalize="characters" spellCheck={false} {...form.register('sku')} />}
              </Field>
              <Field label="Código de barras" error={errors.barcode?.message} hint="EAN, UPC u otro.">
                {(f) => <Input {...f} inputMode="numeric" spellCheck={false} {...form.register('barcode')} />}
              </Field>
              <Field label="Categoría" error={errors.category_id?.message}>
                {(f) => (
                  <Select {...f} {...form.register('category_id')}>
                    <option value="">Sin categoría</option>
                    {categories.data?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryPath(c.id, categories.data)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Marca" error={errors.brand_id?.message}>
                {(f) => (
                  <Select {...f} {...form.register('brand_id')}>
                    <option value="">Sin marca</option>
                    {brands.data?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Unidad de medida" error={errors.unit_id?.message}>
                {(f) => (
                  <Select {...f} {...form.register('unit_id')}>
                    <option value="">Sin unidad</option>
                    {units.data?.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} · {u.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Estado" error={errors.status?.message} required>
                {(f) => (
                  <Select {...f} {...form.register('status')}>
                    {Object.entries(PRODUCT_STATUS).map(([k, s]) => (
                      <option key={k} value={k}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </FormGrid>
            <Field label="Descripción" error={errors.description?.message}>
              {(f) => <Textarea {...f} rows={3} {...form.register('description')} />}
            </Field>
          </Panel>

          <Panel title="Precios" bodyClassName="p-4">
            <FormGrid className="sm:grid-cols-3">
              <Field label="Costo unitario" error={errors.cost_price?.message} hint="Sin impuestos." required>
                {(f) => <Input {...f} type="number" step="0.01" min="0" inputMode="decimal" {...form.register('cost_price')} />}
              </Field>
              <Field label="Precio de venta" error={errors.sale_price?.message} hint="Sin impuestos." required>
                {(f) => <Input {...f} type="number" step="0.01" min="0" inputMode="decimal" {...form.register('sale_price')} />}
              </Field>
              <Field label="IVA (%)" error={errors.tax_rate?.message} required>
                {(f) => <Input {...f} type="number" step="0.5" min="0" max="100" inputMode="decimal" {...form.register('tax_rate')} />}
              </Field>
            </FormGrid>
          </Panel>

          <Panel title="Control de stock" bodyClassName="space-y-4 p-4">
            <FormGrid className="sm:grid-cols-3">
              <Field label="Stock mínimo" error={errors.min_stock?.message} hint="Debajo de este valor se genera una alerta.">
                {(f) => <Input {...f} type="number" step="any" min="0" inputMode="decimal" {...form.register('min_stock')} />}
              </Field>
              <Field label="Stock máximo" error={errors.max_stock?.message}>
                {(f) => <Input {...f} type="number" step="any" min="0" inputMode="decimal" {...form.register('max_stock')} />}
              </Field>
              <Field label="Cantidad de reposición" error={errors.reorder_qty?.message}>
                {(f) => <Input {...f} type="number" step="any" min="0" inputMode="decimal" {...form.register('reorder_qty')} />}
              </Field>
            </FormGrid>
            <Checkbox
              {...form.register('track_expiry')}
              label="Controla lotes y vencimientos"
              description="Pide lote y fecha de vencimiento al recibir mercadería y genera alertas antes de vencer."
            />
          </Panel>

          {!editing && can('inventory.move') && (
            <Panel title="Stock inicial (opcional)" description="Se registra como un movimiento de stock inicial al costo indicado." bodyClassName="p-4">
              <FormGrid>
                <Field label="Depósito" error={errors.initial_warehouse?.message}>
                  {(f) => (
                    <Select {...f} {...form.register('initial_warehouse')}>
                      <option value="">Elegí un depósito</option>
                      {warehouses.data?.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Cantidad" error={errors.initial_qty?.message}>
                  {(f) => <Input {...f} type="number" step="any" min="0" inputMode="decimal" {...form.register('initial_qty')} />}
                </Field>
              </FormGrid>
            </Panel>
          )}
        </div>

        <div className="space-y-5">
          <Panel title="Imagen" bodyClassName="p-4">
            <div className="grid aspect-square place-items-center overflow-hidden rounded-[var(--radius-control)] border border-dashed border-zinc-300 bg-zinc-50">
              {preview ? (
                <img src={preview} alt="Vista previa de la imagen nueva" className="size-full object-contain" width={320} height={320} />
              ) : currentImage.data ? (
                <img src={currentImage.data} alt={`Imagen actual de ${product.data?.name}`} className="size-full object-contain" width={320} height={320} />
              ) : (
                <ImagePlus className="size-8 text-zinc-400" aria-hidden />
              )}
            </div>
            <label className="mt-3 block">
              <span className="sr-only">Elegir imagen del producto</span>
              <input
                type="file"
                accept={ACCEPT['product-images']}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  const problem = file ? validateFile('product-images', file) : null;
                  setImageError(problem);
                  setImage(problem ? null : file);
                }}
                className="block w-full text-sm text-zinc-600 file:mr-3 file:h-9 file:rounded-[var(--radius-control)] file:border file:border-line file:bg-white file:px-3 file:text-sm file:font-medium file:text-ink hover:file:bg-zinc-50"
              />
            </label>
            <p className="mt-1.5 text-xs text-zinc-500">JPG, PNG o WebP de hasta 5 MB. Se guarda en almacenamiento privado.</p>
            {imageError && <p className="mt-1 text-xs font-medium text-danger">{imageError}</p>}
          </Panel>
        </div>

        <div className="lg:col-span-2">
          {submitError && (
            <Callout tone="danger" className="mb-4">
              {submitError}
            </Callout>
          )}
          <FormActions>
            <Button variant="secondary" onClick={() => navigate(-1)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {editing ? 'Guardar cambios' : 'Crear producto'}
            </Button>
          </FormActions>
        </div>
      </form>
    </>
  );
}
