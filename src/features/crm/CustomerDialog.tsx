import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { optionalEmail, optionalNumber, optionalText } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { CUSTOMER_STATUS } from '@/features/shared/labels';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';

export const customerSchema = z.object({
  kind: z.enum(['company', 'person']),
  name: z.string().trim().min(2, 'Ingresá al menos 2 caracteres.').max(160),
  legal_name: optionalText(200),
  tax_id: optionalText(30),
  email: optionalEmail,
  phone: optionalText(40),
  address: optionalText(200),
  city: optionalText(100),
  province: optionalText(100),
  status: z.enum(['lead', 'active', 'inactive']),
  segment: optionalText(60),
  credit_limit: optionalNumber,
  assigned_to: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  notes: optionalText(2000),
});

type CustomerRow = Tables<'customers'>;

/** Alta y edición de clientes. `compact` muestra solo lo esencial (alta rápida desde un pedido). */
export function CustomerDialog({
  row,
  compact = false,
  onClose,
  onSaved,
}: {
  row?: CustomerRow;
  compact?: boolean;
  onClose: () => void;
  onSaved: (customer: { id: string; name: string }) => void;
}) {
  const { orgId, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof customerSchema>, unknown, z.output<typeof customerSchema>>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      kind: row?.kind ?? 'company',
      name: row?.name ?? '',
      legal_name: row?.legal_name ?? '',
      tax_id: row?.tax_id ?? '',
      email: row?.email ?? '',
      phone: row?.phone ?? '',
      address: row?.address ?? '',
      city: row?.city ?? '',
      province: row?.province ?? '',
      status: row?.status ?? 'active',
      segment: row?.segment ?? '',
      credit_limit: row?.credit_limit ?? '',
      assigned_to: row?.assigned_to ?? '',
      notes: row?.notes ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const result = row
      ? await supabase.from('customers').update(v).eq('id', row.id).select('id, name').single()
      : await supabase.from('customers').insert({ ...v, organization_id: orgId }).select('id, name').single();
    if (result.error) return setError(errorMessage(result.error));
    toast.success(row ? 'Cliente actualizado.' : `Cliente ${result.data.name} creado.`);
    await Promise.all([qc.invalidateQueries({ queryKey: ['customers', orgId] }), qc.invalidateQueries({ queryKey: ['customer', result.data.id] })]);
    onSaved(result.data);
  });

  return (
    <Dialog
      open
      onClose={onClose}
      size={compact ? 'md' : 'lg'}
      title={row ? `Editar ${row.name}` : 'Nuevo cliente'}
      description={row ? undefined : 'Los datos personales se tratan según la política de privacidad de la organización.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="customer-form" loading={isSubmitting}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} noValidate className="space-y-4">
        <fieldset>
          <legend className="text-[13px] font-medium text-graphite">Tipo</legend>
          <div className="mt-2 flex gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="company" className="size-4 accent-wine" {...form.register('kind')} />
              Empresa
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="person" className="size-4 accent-wine" {...form.register('kind')} />
              Persona
            </label>
          </div>
        </fieldset>
        <FormGrid>
          <Field label="Nombre" error={errors.name?.message} required>
            {(f) => <Input {...f} autoComplete="off" {...form.register('name')} />}
          </Field>
          <Field label="CUIT / DNI" error={errors.tax_id?.message}>
            {(f) => <Input {...f} {...form.register('tax_id')} />}
          </Field>
          <Field label="Email" error={errors.email?.message}>
            {(f) => <Input {...f} type="email" autoComplete="off" {...form.register('email')} />}
          </Field>
          <Field label="Teléfono" error={errors.phone?.message}>
            {(f) => <Input {...f} type="tel" autoComplete="off" {...form.register('phone')} />}
          </Field>
          {!compact && (
            <>
              <Field label="Razón social" error={errors.legal_name?.message}>
                {(f) => <Input {...f} {...form.register('legal_name')} />}
              </Field>
              <Field label="Estado" error={errors.status?.message}>
                {(f) => (
                  <Select {...f} {...form.register('status')}>
                    {Object.entries(CUSTOMER_STATUS).map(([k, s]) => (
                      <option key={k} value={k}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Dirección" error={errors.address?.message}>
                {(f) => <Input {...f} {...form.register('address')} />}
              </Field>
              <Field label="Ciudad" error={errors.city?.message}>
                {(f) => <Input {...f} {...form.register('city')} />}
              </Field>
              <Field label="Provincia" error={errors.province?.message}>
                {(f) => <Input {...f} {...form.register('province')} />}
              </Field>
              <Field label="Segmento" error={errors.segment?.message} hint="Por ejemplo: mayorista, minorista.">
                {(f) => <Input {...f} {...form.register('segment')} />}
              </Field>
              <Field label="Límite de crédito" error={errors.credit_limit?.message}>
                {(f) => <Input {...f} type="number" min={0} step="0.01" {...form.register('credit_limit')} />}
              </Field>
              <Field label="Responsable" error={errors.assigned_to?.message}>
                {(f) => (
                  <Select {...f} {...form.register('assigned_to')} disabled={!can('users.read') && !members.data}>
                    <option value="">Sin asignar</option>
                    {[...(members.data ?? new Map<string, string>())].map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </>
          )}
        </FormGrid>
        {!compact && (
          <Field label="Notas" error={errors.notes?.message} hint="No registres datos sensibles (salud, religión, opiniones políticas).">
            {(f) => <Textarea {...f} {...form.register('notes')} />}
          </Field>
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
