import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus, Power, Star, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatMoney, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { PURCHASE_STATUS } from '@/features/shared/labels';
import { ProductPicker, type PickedVariant } from '@/features/shared/ProductPicker';
import { variantLabel } from '@/features/inventory/shared';
import { DetailList, PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { SupplierDialog } from './SupplierDialog';

interface LinkEditing {
  id?: string;
  variant_id: string;
  label: string;
  supplier_sku: string;
  cost_price: string;
  lead_time_days: string;
  is_preferred: boolean;
}

export default function SupplierDetailPage() {
  const { supplierId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState<LinkEditing | null>(null);
  const [archiving, setArchiving] = useState(false);
  const canWrite = can('suppliers.write');

  const supplier = useQuery({
    queryKey: ['supplier', supplierId],
    queryFn: async () => unwrap(await supabase.from('suppliers').select('*').eq('id', supplierId).single()),
  });
  const products = useQuery({
    queryKey: ['supplier-products', supplierId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('supplier_products')
          .select('*, product_variants(id, sku, name, is_default, product_id, cost_price, products(name, cost_price))')
          .eq('supplier_id', supplierId)
          .order('created_at'),
      ),
  });
  const orders = useQuery({
    queryKey: ['supplier-orders', supplierId],
    enabled: can('purchases.read'),
    queryFn: async () =>
      unwrap(
        await supabase
          .from('purchase_orders')
          .select('id, number, status, order_date, total, currency')
          .eq('supplier_id', supplierId)
          .order('created_at', { ascending: false })
          .limit(10),
      ),
  });

  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['supplier', supplierId] }),
      qc.invalidateQueries({ queryKey: ['suppliers', orgId] }),
      qc.invalidateQueries({ queryKey: ['supplier-options', orgId] }),
    ]);

  const toggle = useMutation({
    mutationFn: async (active: boolean) => unwrap(await supabase.from('suppliers').update({ is_active: active }).eq('id', supplierId)),
    onSuccess: async (_d, active) => {
      toast.success(active ? 'Proveedor activado.' : 'Proveedor desactivado: no aparece al crear órdenes.');
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });
  const archive = useMutation({
    mutationFn: async () => unwrap(await supabase.from('suppliers').update({ deleted_at: new Date().toISOString() }).eq('id', supplierId)),
    onSuccess: async () => {
      toast.success('Proveedor dado de baja.');
      await invalidate();
      navigate('/compras/proveedores', { replace: true });
    },
    onError: (e) => toast.error(e),
  });
  const unlink = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('supplier_products').delete().eq('id', id)),
    onSuccess: async () => {
      toast.success('Producto desvinculado del proveedor.');
      await qc.invalidateQueries({ queryKey: ['supplier-products', supplierId] });
    },
    onError: (e) => toast.error(e),
  });

  if (supplier.isPending) return <LoadingBlock />;
  if (supplier.isError) return <ErrorState message={errorMessage(supplier.error)} onRetry={() => void supplier.refetch()} />;
  const s = supplier.data;
  if (s.deleted_at) {
    return <ErrorState message="Este proveedor fue dado de baja." />;
  }

  const startLink = (p: PickedVariant) => {
    const existing = products.data?.find((x) => x.variant_id === p.variant_id);
    if (existing) {
      toast.error(`${p.name} ya está vinculado a este proveedor.`);
      return;
    }
    setLinking({ variant_id: p.variant_id, label: p.name, supplier_sku: '', cost_price: String(p.cost_price), lead_time_days: '', is_preferred: false });
  };

  return (
    <>
      <PageHeader
        title={s.name}
        description={s.legal_name ?? undefined}
        meta={s.is_active ? <Badge tone="ok">Activo</Badge> : <Badge>Inactivo</Badge>}
        actions={
          <>
            {can('purchases.write') && s.is_active && (
              <ButtonLink to={`/compras/ordenes/nueva?proveedor=${s.id}`} icon={<Plus className="size-4" aria-hidden />}>
                Nueva orden
              </ButtonLink>
            )}
            {canWrite && (
              <>
                <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(true)}>
                  Editar
                </Button>
                <Button variant="secondary" icon={<Power className="size-4" aria-hidden />} loading={toggle.isPending} onClick={() => toggle.mutate(!s.is_active)}>
                  {s.is_active ? 'Desactivar' : 'Activar'}
                </Button>
                <Button variant="danger" icon={<Archive className="size-4" aria-hidden />} onClick={() => setArchiving(true)}>
                  Dar de baja
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="space-y-5">
        <Panel title="Datos">
          <DetailList
            columns={3}
            items={[
              { label: 'CUIT', value: s.tax_id || '—' },
              { label: 'Contacto', value: s.contact_name || '—' },
              { label: 'Teléfono', value: s.phone ? <a href={`tel:${s.phone}`} className="text-wine hover:underline">{s.phone}</a> : '—' },
              { label: 'Email', value: s.email ? <a href={`mailto:${s.email}`} className="text-wine hover:underline">{s.email}</a> : '—' },
              { label: 'Dirección', value: [s.address, s.city].filter(Boolean).join(', ') || '—' },
              { label: 'Condición de pago', value: s.payment_terms || '—' },
              { label: 'Demora de entrega', value: s.lead_time_days != null ? `${s.lead_time_days} días` : '—' },
              { label: 'Alta', value: formatDate(s.created_at, fmt) },
              { label: 'Notas', value: s.notes || '—' },
            ]}
          />
        </Panel>

        <Panel title="Productos que provee" description="Costo y código acordados. El preferido se usa en la reposición sugerida.">
          {canWrite && (
            <div className="border-b border-line p-4">
              <ProductPicker onSelect={startLink} onlyActive={false} label="Vincular producto" />
            </div>
          )}
          {products.isPending ? (
            <LoadingBlock height="h-24" />
          ) : products.isError ? (
            <ErrorState message={errorMessage(products.error)} onRetry={() => void products.refetch()} />
          ) : products.data.length === 0 ? (
            <EmptyState title="Sin productos vinculados" description="Vinculá productos para precargar costos al armar órdenes." className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {products.data.map((sp) => {
                const label = variantLabel(sp.product_variants);
                return (
                  <li key={sp.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        {sp.product_variants ? (
                          <Link to={`/productos/${sp.product_variants.product_id}`} className="font-medium text-ink hover:underline">
                            {label}
                          </Link>
                        ) : (
                          label
                        )}
                        {sp.is_preferred && (
                          <Badge tone="wine">
                            <Star className="size-3" aria-hidden /> Preferido
                          </Badge>
                        )}
                      </p>
                      <p className="text-[13px] text-zinc-600">
                        {[sp.product_variants?.sku, sp.supplier_sku && `código proveedor ${sp.supplier_sku}`, sp.lead_time_days != null && `${sp.lead_time_days} días`]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    </div>
                    <span className="num text-sm font-medium">{sp.cost_price != null ? formatMoney(sp.cost_price, fmt) : 'Sin costo acordado'}</span>
                    {canWrite && (
                      <span className="flex gap-1">
                        <IconButton
                          label={`Editar condiciones de ${label}`}
                          onClick={() =>
                            setLinking({
                              id: sp.id,
                              variant_id: sp.variant_id,
                              label,
                              supplier_sku: sp.supplier_sku ?? '',
                              cost_price: sp.cost_price == null ? '' : String(sp.cost_price),
                              lead_time_days: sp.lead_time_days == null ? '' : String(sp.lead_time_days),
                              is_preferred: sp.is_preferred,
                            })
                          }
                        >
                          <Pencil className="size-4" aria-hidden />
                        </IconButton>
                        <IconButton label={`Desvincular ${label}`} onClick={() => unlink.mutate(sp.id)} disabled={unlink.isPending}>
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {can('purchases.read') && (
          <Panel
            title="Últimas órdenes"
            actions={
              <Link to={`/compras/ordenes?proveedor=${s.id}`} className="text-[13px] font-medium text-wine hover:underline">
                Ver todas
              </Link>
            }
          >
            {orders.isPending ? (
              <LoadingBlock height="h-20" />
            ) : orders.isError ? (
              <ErrorState message={errorMessage(orders.error)} onRetry={() => void orders.refetch()} />
            ) : orders.data.length === 0 ? (
              <p className="p-4 text-sm text-zinc-600">Todavía no hay órdenes a este proveedor.</p>
            ) : (
              <ul className="divide-y divide-line">
                {orders.data.map((o) => (
                  <li key={o.id} className="relative flex items-center gap-3 px-4 py-3 hover:bg-zinc-50">
                    <Link to={`/compras/ordenes/${o.id}`} className="stretched-link min-w-0 flex-1 font-medium text-ink">
                      {o.number}
                    </Link>
                    <span className="text-[13px] text-zinc-600">{formatDate(o.order_date, fmt)}</span>
                    <span className="num w-28 text-right text-sm">{formatMoney(toNumber(o.total), { ...fmt, currency: o.currency })}</span>
                    <Badge tone={PURCHASE_STATUS[o.status].tone}>{PURCHASE_STATUS[o.status].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>

      {editing && <SupplierDialog row={s} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {linking && <LinkDialog supplierId={s.id} value={linking} onClose={() => setLinking(null)} />}
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        onConfirm={() => archive.mutateAsync()}
        title={`Dar de baja ${s.name}`}
        description="El proveedor deja de aparecer en listados y órdenes nuevas. Sus órdenes anteriores se conservan."
        confirmLabel="Dar de baja"
      />
    </>
  );
}

function LinkDialog({ supplierId, value, onClose }: { supplierId: string; value: LinkEditing; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setError(null);
    const cost = v.cost_price === '' ? null : Number(v.cost_price);
    const lead = v.lead_time_days === '' ? null : Number(v.lead_time_days);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return setError('Revisá el costo.');
    if (lead !== null && (!Number.isInteger(lead) || lead < 0 || lead > 365)) return setError('La demora debe ser un número entero de 0 a 365 días.');
    if (v.supplier_sku.length > 60) return setError('El código del proveedor admite hasta 60 caracteres.');
    setSaving(true);
    const payload = { supplier_sku: v.supplier_sku.trim() || null, cost_price: cost, lead_time_days: lead, is_preferred: v.is_preferred };
    const result = v.id
      ? await supabase.from('supplier_products').update(payload).eq('id', v.id)
      : await supabase.from('supplier_products').insert({ ...payload, organization_id: orgId, supplier_id: supplierId, variant_id: v.variant_id });
    setSaving(false);
    if (result.error) return setError(errorMessage(result.error));
    toast.success(v.id ? 'Condiciones actualizadas.' : `${v.label} vinculado.`);
    await qc.invalidateQueries({ queryKey: ['supplier-products', supplierId] });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={v.id ? `Condiciones de ${v.label}` : `Vincular ${v.label}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid>
          <Field label="Código del proveedor">
            {(f) => <Input {...f} maxLength={60} value={v.supplier_sku} onChange={(e) => setV({ ...v, supplier_sku: e.target.value })} />}
          </Field>
          <Field label="Costo acordado (sin IVA)">
            {(f) => <Input {...f} type="number" min={0} step="0.01" value={v.cost_price} onChange={(e) => setV({ ...v, cost_price: e.target.value })} />}
          </Field>
          <Field label="Demora (días)">
            {(f) => <Input {...f} type="number" min={0} max={365} step={1} value={v.lead_time_days} onChange={(e) => setV({ ...v, lead_time_days: e.target.value })} />}
          </Field>
        </FormGrid>
        <Checkbox checked={v.is_preferred} onChange={(e) => setV({ ...v, is_preferred: e.target.checked })} label="Proveedor preferido para este producto" />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
