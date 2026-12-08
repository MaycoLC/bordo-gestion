import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { optionalId, optionalText } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useBrands, useCategories, useUnits } from '@/features/shared/lookups';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';

type Kind = 'category' | 'brand' | 'unit';
const TABLE = { category: 'product_categories', brand: 'brands', unit: 'units_of_measure' } as const;
const LABEL = { category: 'categoría', brand: 'marca', unit: 'unidad' } as const;
const KEY = { category: 'categories', brand: 'brands', unit: 'units' } as const;

interface Editing {
  kind: Kind;
  id?: string;
  values?: Record<string, unknown>;
}

export default function CatalogPage() {
  const { can } = useOrg();
  const categories = useCategories();
  const brands = useBrands();
  const units = useUnits();
  const qc = useQueryClient();
  const toast = useToast();
  const { orgId } = useOrg();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<{ kind: Kind; id: string; name: string } | null>(null);
  const canWrite = can('products.write');

  const remove = useMutation({
    mutationFn: async ({ kind, id }: { kind: Kind; id: string }) =>
      unwrap(await supabase.from(TABLE[kind]).update({ deleted_at: new Date().toISOString() }).eq('id', id)),
    onSuccess: (_d, v) => {
      toast.success('Eliminado.');
      void qc.invalidateQueries({ queryKey: [KEY[v.kind], orgId] });
    },
    onError: (e) => toast.error(e),
  });

  const actions = (kind: Kind, id: string, name: string, values: Record<string, unknown>) =>
    canWrite && (
      <span className="flex shrink-0 gap-1">
        <IconButton label={`Editar ${name}`} onClick={() => setEditing({ kind, id, values })}>
          <Pencil className="size-4" aria-hidden />
        </IconButton>
        <IconButton label={`Eliminar ${name}`} onClick={() => setDeleting({ kind, id, name })}>
          <Trash2 className="size-4" aria-hidden />
        </IconButton>
      </span>
    );

  const addButton = (kind: Kind) =>
    canWrite && (
      <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing({ kind })}>
        Agregar
      </Button>
    );

  return (
    <>
      <PageHeader title="Categorías, marcas y unidades" description="Clasificación del catálogo. Eliminar un elemento no borra los productos que lo usan." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Categorías" actions={addButton('category')}>
          {categories.isPending ? (
            <LoadingBlock height="h-32" />
          ) : categories.isError ? (
            <ErrorState message={errorMessage(categories.error)} onRetry={() => void categories.refetch()} />
          ) : categories.data.length === 0 ? (
            <EmptyState title="Sin categorías" className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {[...categories.data]
                .sort((a, b) => categoryPath(a.id, categories.data).localeCompare(categoryPath(b.id, categories.data)))
                .map((c) => (
                  <li key={c.id} className="flex items-center gap-2 px-4 py-2">
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate text-ink">{categoryPath(c.id, categories.data)}</span>
                      {c.description && <span className="block truncate text-xs text-zinc-500">{c.description}</span>}
                    </span>
                    {actions('category', c.id, c.name, { name: c.name, parent_id: c.parent_id ?? '', description: c.description ?? '' })}
                  </li>
                ))}
            </ul>
          )}
        </Panel>

        <Panel title="Marcas" actions={addButton('brand')}>
          {brands.isPending ? (
            <LoadingBlock height="h-32" />
          ) : brands.isError ? (
            <ErrorState message={errorMessage(brands.error)} onRetry={() => void brands.refetch()} />
          ) : brands.data.length === 0 ? (
            <EmptyState title="Sin marcas" className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {brands.data.map((b) => (
                <li key={b.id} className="flex items-center gap-2 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{b.name}</span>
                  {actions('brand', b.id, b.name, { name: b.name })}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Unidades de medida" actions={addButton('unit')}>
          {units.isPending ? (
            <LoadingBlock height="h-32" />
          ) : units.isError ? (
            <ErrorState message={errorMessage(units.error)} onRetry={() => void units.refetch()} />
          ) : units.data.length === 0 ? (
            <EmptyState title="Sin unidades" className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {units.data.map((u) => (
                <li key={u.id} className="flex items-center gap-2 px-4 py-2">
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium text-ink">{u.code}</span> <span className="text-zinc-600">· {u.name}</span>
                    <span className="block text-xs text-zinc-500">{u.allows_decimals ? 'Admite decimales' : 'Solo enteros'}</span>
                  </span>
                  {actions('unit', u.id, u.name, { code: u.code, name: u.name, allows_decimals: u.allows_decimals })}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {editing && <CatalogDialog editing={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => remove.mutateAsync({ kind: deleting!.kind, id: deleting!.id })}
        title={`Eliminar ${deleting ? LABEL[deleting.kind] : ''}`}
        description={`Se va a eliminar “${deleting?.name}”. Los productos que la usan la conservan en su historial pero ya no se podrá elegir.`}
        confirmLabel="Eliminar"
      />
    </>
  );
}

const schemas = {
  category: z.object({ name: z.string().trim().min(1, 'Ingresá el nombre.').max(120), parent_id: optionalId, description: optionalText(500) }),
  brand: z.object({ name: z.string().trim().min(1, 'Ingresá el nombre.').max(120) }),
  unit: z.object({
    code: z.string().trim().min(1, 'Ingresá el código.').max(10).toUpperCase(),
    name: z.string().trim().min(1, 'Ingresá el nombre.').max(60),
    allows_decimals: z.boolean(),
  }),
};

function CatalogDialog({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const categories = useCategories();
  const [error, setError] = useState<string | null>(null);
  const { kind, id } = editing;
  const defaults: Record<Kind, Record<string, unknown>> = {
    category: { name: '', parent_id: '', description: '' },
    brand: { name: '' },
    unit: { code: '', name: '', allows_decimals: false },
  };
  const form = useForm<Record<string, unknown>>({
    resolver: zodResolver(schemas[kind] as unknown as z.ZodType<Record<string, unknown>, Record<string, unknown>>),
    defaultValues: editing.values ?? defaults[kind],
  });
  const { errors, isSubmitting } = form.formState;
  const err = (name: string) => errors[name]?.message as string | undefined;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    if (kind === 'category' && id && values.parent_id === id) {
      setError('Una categoría no puede ser su propia categoría padre.');
      return;
    }
    const table = TABLE[kind];
    const result = id
      ? await supabase.from(table).update(values as never).eq('id', id)
      : await supabase.from(table).insert({ ...values, organization_id: orgId } as never);
    if (result.error) return setError(errorMessage(result.error));
    toast.success(id ? 'Cambios guardados.' : 'Agregado.');
    await qc.invalidateQueries({ queryKey: [KEY[kind], orgId] });
    onClose();
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${id ? 'Editar' : 'Nueva'} ${LABEL[kind]}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="catalog-form" loading={isSubmitting}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="catalog-form" onSubmit={submit} noValidate className="space-y-4">
        {kind === 'unit' && (
          <Field label="Código" error={err('code')} hint="Por ejemplo: UN, KG, LT." required>
            {(f) => <Input {...f} autoCapitalize="characters" {...form.register('code')} />}
          </Field>
        )}
        <Field label="Nombre" error={err('name')} required>
          {(f) => <Input {...f} {...form.register('name')} />}
        </Field>
        {kind === 'category' && (
          <>
            <Field label="Categoría padre" error={err('parent_id')} hint="Dejalo vacío para una categoría principal.">
              {(f) => (
                <Select {...f} {...form.register('parent_id')}>
                  <option value="">Ninguna (principal)</option>
                  {categories.data
                    ?.filter((c) => c.id !== id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryPath(c.id, categories.data)}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label="Descripción" error={err('description')}>
              {(f) => <Textarea {...f} {...form.register('description')} />}
            </Field>
          </>
        )}
        {kind === 'unit' && <Checkbox {...form.register('allows_decimals')} label="Admite cantidades con decimales" />}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
