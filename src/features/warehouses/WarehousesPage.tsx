import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, MapPin, Pencil, Plus, Power, Trash2, Warehouse } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatMoney, formatNumber, toNumber } from '@/lib/format';
import { optionalText } from '@/lib/zod';
import { fetchAllPages } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useBranches, useLocations, useWarehouses } from '@/features/shared/lookups';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, FormGrid, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';

type Branch = Tables<'branches'>;
type WarehouseRow = Tables<'warehouses'>;
type Location = Tables<'warehouse_locations'>;

const code = (max: number, extra = '') =>
  z
    .string()
    .trim()
    .min(1, 'Ingresá un código.')
    .max(max, `Máximo ${max} caracteres.`)
    .regex(new RegExp(`^[A-Za-z0-9_${extra}-]+$`), `Solo letras, números, guion${extra ? ', punto' : ''} y guion bajo.`)
    .transform((v) => v.toUpperCase());
const name = z.string().trim().min(2, 'Ingresá al menos 2 caracteres.').max(120, 'Máximo 120 caracteres.');

type Retiring = { kind: 'branch' | 'warehouse'; id: string; name: string };

export default function WarehousesPage() {
  const { orgId, can, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const branches = useBranches();
  const warehouses = useWarehouses({ includeInactive: true });
  const canManage = can('warehouses.manage');
  const [branchForm, setBranchForm] = useState<Branch | 'new' | null>(null);
  const [warehouseForm, setWarehouseForm] = useState<{ row?: WarehouseRow; branchId?: string } | null>(null);
  const [locationsOf, setLocationsOf] = useState<WarehouseRow | null>(null);
  const [retiring, setRetiring] = useState<Retiring | null>(null);

  // Resumen de stock por depósito (solo si puede ver inventario).
  const stock = useQuery({
    queryKey: ['warehouse-stock', orgId],
    enabled: can('inventory.read'),
    queryFn: async () => {
      // Paginado: la API corta cada respuesta en max_rows y el resumen quedaría incompleto.
      const { rows } = await fetchAllPages((a, b) =>
        supabase.rpc('report_inventory_valuation', { p_organization_id: orgId }).order('sku').order('warehouse_id').range(a, b),
      );
      const map = new Map<string, { products: number; units: number; value: number }>();
      for (const r of rows) {
        const acc = map.get(r.warehouse_id) ?? { products: 0, units: 0, value: 0 };
        if (toNumber(r.on_hand) > 0) acc.products += 1;
        acc.units += toNumber(r.on_hand);
        acc.value += toNumber(r.stock_value);
        map.set(r.warehouse_id, acc);
      }
      return map;
    },
  });

  const invalidate = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['warehouses', orgId] }), qc.invalidateQueries({ queryKey: ['branches', orgId] })]);

  const toggle = useMutation({
    mutationFn: async (w: WarehouseRow) => unwrap(await supabase.from('warehouses').update({ is_active: !w.is_active }).eq('id', w.id)),
    onSuccess: async (_d, w) => {
      toast.success(w.is_active ? `${w.name} quedó inactivo.` : `${w.name} quedó activo.`);
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });

  const retire = useMutation({
    mutationFn: async (r: Retiring) =>
      unwrap(await supabase.from(r.kind === 'branch' ? 'branches' : 'warehouses').update({ deleted_at: new Date().toISOString() }).eq('id', r.id)),
    onSuccess: async (_d, r) => {
      toast.success(`${r.name} se dio de baja.`);
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });

  const grouped = useMemo(() => {
    const list = warehouses.data ?? [];
    return (branches.data ?? []).map((b) => ({ branch: b, warehouses: list.filter((w) => w.branch_id === b.id) }));
  }, [branches.data, warehouses.data]);

  const loading = branches.isPending || warehouses.isPending;
  const failed = branches.error ?? warehouses.error;

  return (
    <>
      <PageHeader
        title="Depósitos y sucursales"
        description="Cada depósito pertenece a una sucursal. El acceso de cada persona se puede limitar a ciertas sucursales desde Usuarios."
        actions={
          canManage && (
            <>
              <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setBranchForm('new')}>
                Nueva sucursal
              </Button>
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setWarehouseForm({})} disabled={!branches.data?.length}>
                Nuevo depósito
              </Button>
            </>
          )
        }
      />

      {loading ? (
        <LoadingBlock />
      ) : failed ? (
        <ErrorState message={errorMessage(failed)} onRetry={() => void Promise.all([branches.refetch(), warehouses.refetch()])} />
      ) : grouped.length === 0 ? (
        <Panel>
          <EmptyState icon={<Warehouse />} title="No hay sucursales" description="Creá una sucursal para poder agregar depósitos." />
        </Panel>
      ) : (
        <div className="space-y-5">
          {grouped.map(({ branch: b, warehouses: list }) => (
            <Panel
              key={b.id}
              title={b.name}
              description={[b.code, b.address, b.city, b.province].filter(Boolean).join(', ')}
              actions={
                <>
                  {!b.is_active && <Badge>Inactiva</Badge>}
                  {canManage && (
                    <>
                      <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setWarehouseForm({ branchId: b.id })}>
                        Agregar depósito
                      </Button>
                      <IconButton label={`Editar sucursal ${b.name}`} onClick={() => setBranchForm(b)}>
                        <Pencil className="size-4" aria-hidden />
                      </IconButton>
                      <IconButton label={`Dar de baja la sucursal ${b.name}`} onClick={() => setRetiring({ kind: 'branch', id: b.id, name: b.name })}>
                        <Archive className="size-4" aria-hidden />
                      </IconButton>
                    </>
                  )}
                </>
              }
            >
              {list.length === 0 ? (
                <p className="px-4 py-6 text-sm text-zinc-600">Esta sucursal todavía no tiene depósitos.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {list.map((w) => {
                    const s = stock.data?.get(w.id);
                    return (
                      <li key={w.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-ink [overflow-wrap:anywhere]">{w.name}</span>
                            <span className="text-xs text-zinc-500">{w.code}</span>
                            {!w.is_active && <Badge>Inactivo</Badge>}
                          </p>
                          {w.address && <p className="mt-0.5 text-[13px] text-zinc-600 [overflow-wrap:anywhere]">{w.address}</p>}
                        </div>
                        {can('inventory.read') && (
                          <dl className="flex gap-6 text-[13px] sm:text-right">
                            <div>
                              <dt className="text-xs text-zinc-500">Productos con stock</dt>
                              <dd className="num">{stock.isPending ? '…' : formatNumber(s?.products ?? 0, fmt)}</dd>
                            </div>
                            <div>
                              <dt className="text-xs text-zinc-500">Valor a costo</dt>
                              <dd className="num">{stock.isPending ? '…' : formatMoney(s?.value ?? 0, fmt)}</dd>
                            </div>
                          </dl>
                        )}
                        <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                          {can('inventory.read') && (
                            <Link to={`/inventario?deposito=${w.id}`} className="rounded px-2 py-1 text-[13px] font-medium text-wine hover:underline">
                              Ver stock
                            </Link>
                          )}
                          <IconButton label={`Ubicaciones de ${w.name}`} onClick={() => setLocationsOf(w)}>
                            <MapPin className="size-4" aria-hidden />
                          </IconButton>
                          {canManage && (
                            <>
                              <IconButton label={`Editar ${w.name}`} onClick={() => setWarehouseForm({ row: w })}>
                                <Pencil className="size-4" aria-hidden />
                              </IconButton>
                              <IconButton
                                label={w.is_active ? `Desactivar ${w.name}` : `Activar ${w.name}`}
                                onClick={() => toggle.mutate(w)}
                                disabled={toggle.isPending}
                              >
                                <Power className="size-4" aria-hidden />
                              </IconButton>
                              <IconButton label={`Dar de baja ${w.name}`} onClick={() => setRetiring({ kind: 'warehouse', id: w.id, name: w.name })}>
                                <Trash2 className="size-4" aria-hidden />
                              </IconButton>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          ))}
        </div>
      )}

      {branchForm && <BranchDialog row={branchForm === 'new' ? undefined : branchForm} onClose={() => setBranchForm(null)} onSaved={invalidate} />}
      {warehouseForm && (
        <WarehouseDialog
          row={warehouseForm.row}
          branchId={warehouseForm.branchId}
          branches={branches.data ?? []}
          onClose={() => setWarehouseForm(null)}
          onSaved={invalidate}
        />
      )}
      {locationsOf && <LocationsDialog warehouse={locationsOf} canManage={canManage} onClose={() => setLocationsOf(null)} />}
      <ConfirmDialog
        open={retiring !== null}
        onClose={() => setRetiring(null)}
        onConfirm={() => (retiring ? retire.mutateAsync(retiring) : undefined)}
        title={retiring ? `Dar de baja ${retiring.name}` : ''}
        description={
          retiring?.kind === 'branch'
            ? 'La sucursal deja de aparecer. Solo es posible si no tiene depósitos vigentes.'
            : 'El depósito deja de aparecer. Solo es posible si no tiene stock ni documentos abiertos; el historial de movimientos se conserva.'
        }
        confirmLabel="Dar de baja"
      />
    </>
  );
}

const branchSchema = z.object({
  name,
  code: code(20),
  address: optionalText(200),
  city: optionalText(100),
  province: optionalText(100),
  phone: optionalText(40),
  is_active: z.boolean(),
});

function BranchDialog({ row, onClose, onSaved }: { row?: Branch; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { orgId } = useOrg();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof branchSchema>, unknown, z.output<typeof branchSchema>>({
    resolver: zodResolver(branchSchema),
    defaultValues: {
      name: row?.name ?? '',
      code: row?.code ?? '',
      address: row?.address ?? '',
      city: row?.city ?? '',
      province: row?.province ?? '',
      phone: row?.phone ?? '',
      is_active: row?.is_active ?? true,
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const result = row
      ? await supabase.from('branches').update(v).eq('id', row.id)
      : await supabase.from('branches').insert({ ...v, organization_id: orgId });
    if (result.error) return setError(errorMessage(result.error));
    toast.success(row ? 'Sucursal actualizada.' : 'Sucursal creada.');
    await onSaved();
    onClose();
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? `Editar ${row.name}` : 'Nueva sucursal'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="branch-form" loading={isSubmitting}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="branch-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre" error={errors.name?.message} required>
            {(f) => <Input {...f} {...form.register('name')} />}
          </Field>
          <Field label="Código" error={errors.code?.message} hint="Corto y único, por ejemplo CENTRO." required>
            {(f) => <Input {...f} autoCapitalize="characters" {...form.register('code')} />}
          </Field>
          <Field label="Dirección" error={errors.address?.message} className="sm:col-span-2">
            {(f) => <Input {...f} autoComplete="street-address" {...form.register('address')} />}
          </Field>
          <Field label="Ciudad" error={errors.city?.message}>
            {(f) => <Input {...f} autoComplete="address-level2" {...form.register('city')} />}
          </Field>
          <Field label="Provincia" error={errors.province?.message}>
            {(f) => <Input {...f} autoComplete="address-level1" {...form.register('province')} />}
          </Field>
          <Field label="Teléfono" error={errors.phone?.message}>
            {(f) => <Input {...f} type="tel" autoComplete="tel" {...form.register('phone')} />}
          </Field>
        </FormGrid>
        {row && (
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" className="size-4 accent-wine" {...form.register('is_active')} />
            Sucursal activa
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

const warehouseSchema = z.object({
  branch_id: z.string().min(1, 'Elegí la sucursal.'),
  name,
  code: code(20),
  address: optionalText(200),
});

function WarehouseDialog({
  row,
  branchId,
  branches,
  onClose,
  onSaved,
}: {
  row?: WarehouseRow;
  branchId?: string;
  branches: Branch[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const { orgId } = useOrg();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof warehouseSchema>, unknown, z.output<typeof warehouseSchema>>({
    resolver: zodResolver(warehouseSchema),
    defaultValues: {
      branch_id: row?.branch_id ?? branchId ?? (branches.length === 1 ? branches[0].id : ''),
      name: row?.name ?? '',
      code: row?.code ?? '',
      address: row?.address ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const result = row
      ? await supabase.from('warehouses').update(v).eq('id', row.id)
      : await supabase.from('warehouses').insert({ ...v, organization_id: orgId });
    if (result.error) return setError(errorMessage(result.error));
    toast.success(row ? 'Depósito actualizado.' : 'Depósito creado.');
    await onSaved();
    onClose();
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? `Editar ${row.name}` : 'Nuevo depósito'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="warehouse-form" loading={isSubmitting}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="warehouse-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Sucursal" error={errors.branch_id?.message} required>
          {(f) => (
            <Select {...f} {...form.register('branch_id')}>
              <option value="">Elegí una sucursal</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <FormGrid>
          <Field label="Nombre" error={errors.name?.message} required>
            {(f) => <Input {...f} {...form.register('name')} />}
          </Field>
          <Field label="Código" error={errors.code?.message} required>
            {(f) => <Input {...f} autoCapitalize="characters" {...form.register('code')} />}
          </Field>
        </FormGrid>
        <Field label="Dirección" error={errors.address?.message}>
          {(f) => <Input {...f} {...form.register('address')} />}
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

const locationSchema = z.object({
  code: code(30, '.'),
  sector: optionalText(60),
  aisle: optionalText(30),
  shelf: optionalText(30),
  level: optionalText(30),
  description: optionalText(200),
});
type LocationInput = z.input<typeof locationSchema>;
const emptyLocation: LocationInput = { code: '', sector: '', aisle: '', shelf: '', level: '', description: '' };

function LocationsDialog({ warehouse, canManage, onClose }: { warehouse: WarehouseRow; canManage: boolean; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const locations = useLocations(warehouse.id);
  const [editing, setEditing] = useState<Location | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<LocationInput, unknown, z.output<typeof locationSchema>>({ resolver: zodResolver(locationSchema), defaultValues: emptyLocation });
  const { errors, isSubmitting } = form.formState;

  const invalidate = () => qc.invalidateQueries({ queryKey: ['locations', orgId, warehouse.id] });

  const open = (l: Location | 'new') => {
    setError(null);
    setEditing(l);
    form.reset(
      l === 'new'
        ? emptyLocation
        : { code: l.code, sector: l.sector ?? '', aisle: l.aisle ?? '', shelf: l.shelf ?? '', level: l.level ?? '', description: l.description ?? '' },
    );
  };

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const result =
      editing && editing !== 'new'
        ? await supabase.from('warehouse_locations').update(v).eq('id', editing.id)
        : await supabase.from('warehouse_locations').insert({ ...v, organization_id: orgId, warehouse_id: warehouse.id });
    if (result.error) return setError(errorMessage(result.error));
    toast.success(editing === 'new' ? `Ubicación ${v.code} agregada.` : `Ubicación ${v.code} actualizada.`);
    setEditing(null);
    await invalidate();
  });

  const remove = useMutation({
    mutationFn: async (l: Location) =>
      unwrap(await supabase.from('warehouse_locations').update({ deleted_at: new Date().toISOString() }).eq('id', l.id)),
    onSuccess: async (_d, l) => {
      toast.success(`Ubicación ${l.code} eliminada.`);
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });

  const describe = (l: Location) =>
    [l.sector && `Sector ${l.sector}`, l.aisle && `pasillo ${l.aisle}`, l.shelf && `estante ${l.shelf}`, l.level && `nivel ${l.level}`].filter(Boolean).join(', ');

  return (
    <Dialog
      open
      onClose={onClose}
      variant="sheet"
      size="lg"
      title={`Ubicaciones de ${warehouse.name}`}
      description="Sector, pasillo, estante y nivel donde se guarda la mercadería. Se eligen al registrar movimientos."
    >
      {canManage && editing === null && (
        <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => open('new')} className="mb-4">
          Agregar ubicación
        </Button>
      )}
      {editing !== null && (
        <form onSubmit={submit} noValidate className="mb-5 space-y-4 rounded-[var(--radius-panel)] border border-line p-4">
          <p className="text-sm font-semibold">{editing === 'new' ? 'Nueva ubicación' : `Editar ${editing.code}`}</p>
          <FormGrid className="sm:grid-cols-3">
            <Field label="Código" error={errors.code?.message} hint="Por ejemplo A-01-3." required>
              {(f) => <Input {...f} autoCapitalize="characters" {...form.register('code')} />}
            </Field>
            <Field label="Sector" error={errors.sector?.message}>
              {(f) => <Input {...f} {...form.register('sector')} />}
            </Field>
            <Field label="Pasillo" error={errors.aisle?.message}>
              {(f) => <Input {...f} {...form.register('aisle')} />}
            </Field>
            <Field label="Estante" error={errors.shelf?.message}>
              {(f) => <Input {...f} {...form.register('shelf')} />}
            </Field>
            <Field label="Nivel" error={errors.level?.message}>
              {(f) => <Input {...f} {...form.register('level')} />}
            </Field>
            <Field label="Descripción" error={errors.description?.message}>
              {(f) => <Input {...f} {...form.register('description')} />}
            </Field>
          </FormGrid>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" loading={isSubmitting}>
              Guardar ubicación
            </Button>
          </div>
        </form>
      )}
      {locations.isPending ? (
        <LoadingBlock height="h-24" />
      ) : locations.isError ? (
        <ErrorState message={errorMessage(locations.error)} onRetry={() => void locations.refetch()} />
      ) : locations.data.length === 0 ? (
        <EmptyState icon={<MapPin />} title="Sin ubicaciones" description="Sin ubicaciones el stock se maneja a nivel depósito." className="py-8" />
      ) : (
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line">
          {locations.data.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{l.code}</p>
                <p className="text-[13px] text-zinc-600 [overflow-wrap:anywhere]">{[describe(l), l.description].filter(Boolean).join('. ') || 'Sin detalle'}</p>
              </div>
              {canManage && (
                <span className="flex shrink-0 gap-1">
                  <IconButton label={`Editar ubicación ${l.code}`} onClick={() => open(l)}>
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label={`Eliminar ubicación ${l.code}`} onClick={() => remove.mutate(l)} disabled={remove.isPending}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
