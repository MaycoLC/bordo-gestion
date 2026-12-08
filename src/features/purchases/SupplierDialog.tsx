import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { optionalEmail, optionalText } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, FormGrid, Input, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';

const leadTime = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number({ error: 'Ingresá un número de días.' }).int('Debe ser un número entero.').min(0, 'Mínimo 0.').max(365, 'Máximo 365.').nullable(),
);

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá al menos 2 caracteres.').max(160),
  legal_name: optionalText(200),
  tax_id: optionalText(30),
  email: optionalEmail,
  phone: optionalText(40),
  contact_name: optionalText(120),
  address: optionalText(200),
  city: optionalText(100),
  payment_terms: optionalText(120),
  lead_time_days: leadTime,
  notes: optionalText(2000),
});

/** Alta y edición de proveedores. Devuelve el id guardado. */
export function SupplierDialog({ row, onClose, onSaved }: { row?: Tables<'suppliers'>; onClose: () => void; onSaved: (id: string) => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof supplierSchema>, unknown, z.output<typeof supplierSchema>>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: row?.name ?? '',
      legal_name: row?.legal_name ?? '',
      tax_id: row?.tax_id ?? '',
      email: row?.email ?? '',
      phone: row?.phone ?? '',
      contact_name: row?.contact_name ?? '',
      address: row?.address ?? '',
      city: row?.city ?? '',
      payment_terms: row?.payment_terms ?? '',
      lead_time_days: row?.lead_time_days ?? '',
      notes: row?.notes ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    const result = row
      ? await supabase.from('suppliers').update(v).eq('id', row.id).select('id').single()
      : await supabase.from('suppliers').insert({ ...v, organization_id: orgId }).select('id').single();
    if (result.error) return setError(errorMessage(result.error));
    toast.success(row ? 'Proveedor actualizado.' : 'Proveedor creado.');
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['suppliers', orgId] }),
      qc.invalidateQueries({ queryKey: ['supplier-options', orgId] }),
      qc.invalidateQueries({ queryKey: ['supplier', result.data.id] }),
    ]);
    onSaved(result.data.id);
  });

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={row ? `Editar ${row.name}` : 'Nuevo proveedor'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="supplier-form" loading={isSubmitting}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre comercial" error={errors.name?.message} required>
            {(f) => <Input {...f} autoComplete="organization" {...form.register('name')} />}
          </Field>
          <Field label="Razón social" error={errors.legal_name?.message}>
            {(f) => <Input {...f} {...form.register('legal_name')} />}
          </Field>
          <Field label="CUIT" error={errors.tax_id?.message}>
            {(f) => <Input {...f} inputMode="numeric" {...form.register('tax_id')} />}
          </Field>
          <Field label="Persona de contacto" error={errors.contact_name?.message}>
            {(f) => <Input {...f} {...form.register('contact_name')} />}
          </Field>
          <Field label="Email" error={errors.email?.message}>
            {(f) => <Input {...f} type="email" autoComplete="email" {...form.register('email')} />}
          </Field>
          <Field label="Teléfono" error={errors.phone?.message}>
            {(f) => <Input {...f} type="tel" autoComplete="tel" {...form.register('phone')} />}
          </Field>
          <Field label="Dirección" error={errors.address?.message}>
            {(f) => <Input {...f} autoComplete="street-address" {...form.register('address')} />}
          </Field>
          <Field label="Ciudad" error={errors.city?.message}>
            {(f) => <Input {...f} {...form.register('city')} />}
          </Field>
          <Field label="Condición de pago" error={errors.payment_terms?.message} hint="Por ejemplo: 30 días fecha factura.">
            {(f) => <Input {...f} {...form.register('payment_terms')} />}
          </Field>
          <Field label="Demora de entrega (días)" error={errors.lead_time_days?.message}>
            {(f) => <Input {...f} type="number" min={0} max={365} step={1} {...form.register('lead_time_days')} />}
          </Field>
        </FormGrid>
        <Field label="Notas" error={errors.notes?.message}>
          {(f) => <Textarea {...f} {...form.register('notes')} />}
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
