import { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { FlaskConical, ImagePlus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { optionalText } from '@/lib/zod';
import { useOrg } from '@/features/org/OrgProvider';
import { CURRENCIES, LOCALES, TIMEZONES } from '@/features/org/options';
import { ACCEPT, removeFolder, safeFileName, uploadFile, useSignedUrl } from '@/features/shared/storage';
import { MODULES, MODULE_LABELS } from '@/app/permissions';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/feedback';
import { Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormActions, FormGrid, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';
import { SETTINGS_TABS } from './shared';

export function useSettingsTabs() {
  const { can } = useOrg();
  return SETTINGS_TABS.filter((t) => can(t.needs));
}

export default function SettingsPage() {
  const { can, org, settings } = useOrg();
  const tabs = useSettingsTabs();
  if (!can('settings.manage')) {
    // Llegó a /configuracion con permiso de auditoría o privacidad: se lo lleva a su sección.
    return <Navigate to={tabs[0]?.to ?? '/'} replace />;
  }
  return (
    <>
      <PageHeader title="Configuración" description="Datos de la empresa, módulos activos, reglas de operación, seguridad y privacidad." />
      <TabNav label="Secciones de configuración" items={tabs} />
      <div className="space-y-5">
        {org && <CompanyPanel key={`${org.organization_id}-company`} />}
        <LogoPanel />
        {settings && <SettingsForm key={`${settings.organization_id}-${settings.updated_at}`} settings={settings} />}
        <DemoPanel />
      </div>
    </>
  );
}

/* ------------------------------- Empresa ----------------------------------- */

const companySchema = z.object({
  name: z.string().trim().min(2, 'Ingresá al menos 2 caracteres.').max(120),
  legal_name: optionalText(200),
  tax_id: z
    .string()
    .trim()
    .max(20)
    .regex(/^$|^[0-9-]{8,20}$/, 'Usá solo números y guiones (por ejemplo, 30-12345678-9).')
    .transform((v) => (v === '' ? null : v)),
  currency: z.enum(CURRENCIES),
  timezone: z.string().min(3),
  locale: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/),
});

function CompanyPanel() {
  const { orgId, org, refresh } = useOrg();
  const toast = useToast();
  const qc = useQueryClient();
  // Razón social y CUIT no vienen en el resumen de organizaciones: se leen aparte.
  const legalQuery = useQuery({
    queryKey: ['org-legal', orgId],
    queryFn: async () => unwrap(await supabase.from('organizations').select('legal_name, tax_id').eq('id', orgId).single()),
  });
  const legal = legalQuery.data;
  const form = useForm<z.input<typeof companySchema>, unknown, z.output<typeof companySchema>>({
    resolver: zodResolver(companySchema),
    values: {
      name: org?.name ?? '',
      legal_name: legal?.legal_name ?? '',
      tax_id: legal?.tax_id ?? '',
      currency: (org?.currency as (typeof CURRENCIES)[number]) ?? 'ARS',
      timezone: org?.timezone ?? 'America/Argentina/Buenos_Aires',
      locale: org?.locale ?? 'es-AR',
    },
    resetOptions: { keepDirtyValues: true },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (v) => {
    const { error } = await supabase.from('organizations').update(v).eq('id', orgId);
    if (error) return toast.error(error);
    toast.success('Datos de la empresa guardados.');
    await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['org-legal', orgId] })]);
  });

  return (
    <Panel title="Empresa" description="Se usan en los documentos internos impresos y en los formatos de fechas e importes." bodyClassName="p-4">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre comercial" required error={errors.name?.message}>
            {(f) => <Input {...f} autoComplete="organization" {...form.register('name')} />}
          </Field>
          <Field label="Razón social" error={errors.legal_name?.message}>
            {(f) => <Input {...f} {...form.register('legal_name')} />}
          </Field>
          <Field label="CUIT" error={errors.tax_id?.message}>
            {(f) => <Input {...f} inputMode="numeric" {...form.register('tax_id')} />}
          </Field>
          <Field label="Moneda" hint="Los documentos ya creados conservan su moneda.">
            {(f) => (
              <Select {...f} {...form.register('currency')}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Zona horaria">
            {(f) => (
              <Select {...f} {...form.register('timezone')}>
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Formato regional">
            {(f) => (
              <Select {...f} {...form.register('locale')}>
                {LOCALES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </FormGrid>
        <FormActions>
          <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
            Guardar datos de la empresa
          </Button>
        </FormActions>
      </form>
    </Panel>
  );
}

/* --------------------------------- Logo ------------------------------------ */

function LogoPanel() {
  const { orgId, org, refresh } = useOrg();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const logo = useSignedUrl('org-assets', org?.logo_path);

  const replace = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const previous = org?.logo_path;
      const path = await uploadFile('org-assets', `${orgId}/logo/${safeFileName(file.name)}`, file);
      unwrap(await supabase.from('organizations').update({ logo_path: path }).eq('id', orgId));
      if (previous) await supabase.storage.from('org-assets').remove([previous]);
      toast.success('Logo actualizado.');
      await refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    if (!org?.logo_path) return;
    setBusy(true);
    try {
      unwrap(await supabase.from('organizations').update({ logo_path: null }).eq('id', orgId));
      await supabase.storage.from('org-assets').remove([org.logo_path]);
      toast.success('Logo quitado.');
      await refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Logo" description="JPG, PNG o WebP de hasta 2 MB. Usá solo un logo propio o que tengas autorización para usar." bodyClassName="p-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid size-20 place-items-center overflow-hidden rounded-[var(--radius-panel)] border border-line bg-zinc-50">
          {logo.data ? (
            <img src={logo.data} alt={`Logo de ${org?.name ?? 'la empresa'}`} width={80} height={80} className="size-full object-contain" />
          ) : (
            <span className="text-xs text-zinc-500">Sin logo</span>
          )}
        </div>
        <input ref={input} type="file" accept={ACCEPT['org-assets']} className="sr-only" id="logo-input" onChange={(e) => void replace(e.target.files?.[0])} />
        <Button variant="secondary" icon={<ImagePlus className="size-4" aria-hidden />} loading={busy} onClick={() => input.current?.click()}>
          {org?.logo_path ? 'Cambiar logo' : 'Subir logo'}
        </Button>
        {org?.logo_path && (
          <Button variant="ghost" icon={<Trash2 className="size-4" aria-hidden />} disabled={busy} onClick={remove}>
            Quitar
          </Button>
        )}
      </div>
    </Panel>
  );
}

/* ----------------------- Módulos, operación y seguridad -------------------- */

const settingsSchema = z.object({
  enabled_modules: z.array(z.enum(MODULES)).min(1, 'Dejá al menos un módulo activo.'),
  allow_negative_stock: z.boolean(),
  default_tax_rate: z.coerce.number({ error: 'Ingresá un porcentaje.' }).min(0).max(100),
  low_stock_alerts: z.boolean(),
  expiry_alert_days: z.coerce.number({ error: 'Ingresá un número de días.' }).int('Usá días enteros.').min(0).max(365, 'Máximo 365 días.'),
  suspicious_adjustment_value: z.coerce.number({ error: 'Ingresá un importe.' }).min(0),
  session_timeout_minutes: z.coerce.number({ error: 'Ingresá minutos.' }).int().min(5, 'Mínimo 5 minutos.').max(1440, 'Máximo 24 horas.'),
  data_controller_name: optionalText(200),
  data_controller_contact: optionalText(200),
  data_retention_months: z.coerce.number({ error: 'Ingresá meses.' }).int().min(12, 'Mínimo 12 meses.').max(600),
});

function SettingsForm({ settings }: { settings: Tables<'organization_settings'> }) {
  const { orgId, refresh } = useOrg();
  const toast = useToast();
  const form = useForm<z.input<typeof settingsSchema>, unknown, z.output<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      enabled_modules: settings.enabled_modules.filter((m): m is (typeof MODULES)[number] => (MODULES as readonly string[]).includes(m)),
      allow_negative_stock: settings.allow_negative_stock,
      default_tax_rate: settings.default_tax_rate,
      low_stock_alerts: settings.low_stock_alerts,
      expiry_alert_days: settings.expiry_alert_days,
      suspicious_adjustment_value: settings.suspicious_adjustment_value,
      session_timeout_minutes: settings.session_timeout_minutes,
      data_controller_name: settings.data_controller_name ?? '',
      data_controller_contact: settings.data_controller_contact ?? '',
      data_retention_months: settings.data_retention_months,
    },
  });
  const errors = form.formState.errors;
  const modules = form.watch('enabled_modules');
  const negative = form.watch('allow_negative_stock');

  const onSubmit = form.handleSubmit(async (v) => {
    const { error } = await supabase.from('organization_settings').update(v).eq('organization_id', orgId);
    if (error) return toast.error(error);
    toast.success('Configuración guardada.');
    await refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <Panel title="Módulos" description="Desactivar un módulo lo saca del menú y de las pantallas. No borra datos y se puede volver a activar." bodyClassName="p-4">
        <fieldset>
          <legend className="sr-only">Módulos activos</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <Checkbox
                key={m}
                label={MODULE_LABELS[m]}
                checked={modules.includes(m)}
                onChange={(e) =>
                  form.setValue('enabled_modules', e.target.checked ? [...modules, m] : modules.filter((x) => x !== m), { shouldDirty: true, shouldValidate: true })
                }
              />
            ))}
          </div>
          {errors.enabled_modules && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {errors.enabled_modules.message}
            </p>
          )}
        </fieldset>
      </Panel>

      <Panel title="Operación e inventario" bodyClassName="p-4 space-y-4">
        <FormGrid>
          <Field label="IVA por defecto (%)" error={errors.default_tax_rate?.message} hint="Se propone al crear productos.">
            {(f) => <Input {...f} type="number" min={0} max={100} step="0.01" inputMode="decimal" {...form.register('default_tax_rate')} />}
          </Field>
          <Field label="Avisar vencimientos con (días)" error={errors.expiry_alert_days?.message}>
            {(f) => <Input {...f} type="number" min={0} max={365} step={1} inputMode="numeric" {...form.register('expiry_alert_days')} />}
          </Field>
          <Field
            label="Ajuste que se considera inusual (importe)"
            error={errors.suspicious_adjustment_value?.message}
            hint="Un ajuste o pérdida que supere este valor genera una alerta para quienes ven la auditoría."
          >
            {(f) => <Input {...f} type="number" min={0} step="0.01" inputMode="decimal" {...form.register('suspicious_adjustment_value')} />}
          </Field>
        </FormGrid>
        <Checkbox label="Alertas de stock bajo" description="Avisa cuando un producto llega a su stock mínimo o se queda sin stock." {...form.register('low_stock_alerts')} />
        <Checkbox
          label="Permitir stock negativo"
          description="Deja registrar salidas aunque no haya stock disponible. Recomendado solo durante la carga inicial."
          {...form.register('allow_negative_stock')}
        />
        {negative && !settings.allow_negative_stock && (
          <Callout tone="warn">Con stock negativo, el sistema deja de bloquear ventas y salidas sin mercadería. Los movimientos siguen quedando registrados.</Callout>
        )}
      </Panel>

      <Panel title="Seguridad" bodyClassName="p-4 space-y-4">
        <FormGrid>
          <Field
            label="Cerrar sesión por inactividad (minutos)"
            error={errors.session_timeout_minutes?.message}
            hint="Entre 5 y 1440. Se avisa un minuto antes."
          >
            {(f) => <Input {...f} type="number" min={5} max={1440} step={1} inputMode="numeric" {...form.register('session_timeout_minutes')} />}
          </Field>
        </FormGrid>
        <p className="text-sm text-zinc-600">
          La política de contraseñas, la verificación en dos pasos y los proveedores de inicio de sesión se configuran en Supabase Authentication. Ver docs/seguridad.md.
        </p>
      </Panel>

      <Panel title="Privacidad" description="Datos del responsable de la base de datos (Ley 25.326). Revisalos con tu asesor legal." bodyClassName="p-4">
        <FormGrid>
          <Field label="Responsable del tratamiento" error={errors.data_controller_name?.message}>
            {(f) => <Input {...f} {...form.register('data_controller_name')} />}
          </Field>
          <Field label="Contacto para ejercer derechos" error={errors.data_controller_contact?.message} hint="Email o dirección para solicitudes.">
            {(f) => <Input {...f} {...form.register('data_controller_contact')} />}
          </Field>
          <Field label="Conservación de datos (meses)" error={errors.data_retention_months?.message} hint="Plazo que informás en tu política de privacidad.">
            {(f) => <Input {...f} type="number" min={12} max={600} step={1} inputMode="numeric" {...form.register('data_retention_months')} />}
          </Field>
        </FormGrid>
      </Panel>

      <FormActions>
        <Button type="button" variant="secondary" disabled={!form.formState.isDirty || form.formState.isSubmitting} onClick={() => form.reset()}>
          Descartar cambios
        </Button>
        <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
          Guardar configuración
        </Button>
      </FormActions>
    </form>
  );
}

/* ------------------------------ Demostración ------------------------------- */

function DemoPanel() {
  const { orgId, org, switchOrg, refresh } = useOrg();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createDemo = async () => {
    setBusy(true);
    const { data, error: err } = await supabase.rpc('create_demo_organization');
    setBusy(false);
    if (err || !data) return toast.error(err ?? 'No se pudo crear la demostración.');
    await refresh();
    switchOrg(data.id);
    toast.success('Organización de demostración creada. Sus datos son ficticios.');
    navigate('/panel');
  };

  const deleteDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      // Archivos subidos a la demo (lo que RLS permita); el resto lo limpia el script de servidor.
      await Promise.allSettled([removeFolder('org-assets', orgId), removeFolder('product-images', orgId), removeFolder('documents', orgId)]);
      unwrap(await supabase.rpc('delete_demo_organization', { p_organization_id: orgId }));
      localStorage.removeItem('bordo.org');
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'my-profile' });
      await refresh();
      toast.success('La organización de demostración y todos sus datos se eliminaron.');
      navigate('/', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  if (!org) return null;
  if (!org.is_demo) {
    return (
      <Panel title="Demostración" bodyClassName="p-4">
        <p className="mb-3 text-sm text-zinc-600">
          Podés crear una organización aparte con datos ficticios para probar el sistema sin tocar tus datos reales. Se puede borrar por completo cuando quieras.
        </p>
        <Button variant="secondary" icon={<FlaskConical className="size-4" aria-hidden />} loading={busy} onClick={createDemo}>
          Crear organización de demostración
        </Button>
      </Panel>
    );
  }

  return (
    <section id="demo" aria-labelledby="demo-title" className="scroll-mt-20">
      <Panel title="Eliminar la demostración" bodyClassName="p-4">
        <h2 id="demo-title" className="sr-only">
          Eliminar la demostración
        </h2>
        <p className="mb-3 text-sm text-zinc-600">
          Borra esta organización de demostración con todos sus productos, movimientos, clientes, pedidos, usuarios invitados y archivos. No afecta a otras
          organizaciones y no se puede deshacer.
        </p>
        <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirming(true)}>
          Eliminar la demostración
        </Button>
      </Panel>
      <Dialog
        open={confirming}
        onClose={() => !busy && setConfirming(false)}
        title="Eliminar la organización de demostración"
        description="Esta acción no se puede deshacer."
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button variant="danger" loading={busy} disabled={typed.trim() !== org.name} onClick={deleteDemo}>
              Eliminar definitivamente
            </Button>
          </>
        }
      >
        <Field label={`Escribí «${org.name}» para confirmar`}>
          {(f) => <Input {...f} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />}
        </Field>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
      </Dialog>
    </section>
  );
}
