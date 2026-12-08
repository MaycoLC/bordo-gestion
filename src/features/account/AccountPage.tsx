import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Download, KeyRound, LogOut, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { downloadJson } from '@/lib/csv';
import { formatDate, formatDateTime } from '@/lib/format';
import { optionalText } from '@/lib/zod';
import { passwordSchema } from '@/features/auth/password';
import { useOrg } from '@/features/org/OrgProvider';
import { DSR_STATUS, DSR_TYPE } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, FormActions, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';
import { useProfile, type MyProfile } from './useProfile';

const DOC_LABELS: Record<string, { label: string; href: string }> = {
  privacy_policy: { label: 'Política de privacidad', href: '/legal/privacidad' },
  terms: { label: 'Términos de uso', href: '/legal/terminos' },
};

export default function AccountPage() {
  const profile = useProfile();
  return (
    <>
      <PageHeader title="Mi cuenta" description="Tus datos, tu acceso y tus derechos sobre la información personal que guarda el sistema." />
      {profile.isPending ? (
        <LoadingBlock height="h-96" />
      ) : profile.isError || !profile.data ? (
        <ErrorState message={profile.isError ? errorMessage(profile.error) : 'No se encontró tu perfil.'} onRetry={() => void profile.refetch()} />
      ) : (
        <div className="space-y-5">
          <ProfilePanel key={profile.data.id} profile={profile.data} />
          <EmailPanel current={profile.data.email} />
          <PasswordPanel />
          <SessionsPanel />
          <PrivacyPanel profile={profile.data} />
        </div>
      )}
    </>
  );
}

/* --------------------------------- Perfil ---------------------------------- */

const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Ingresá tu nombre.').max(120),
  phone: optionalText(40),
  default_organization_id: z.string().transform((v) => (v === '' ? null : v)),
});

function ProfilePanel({ profile }: { profile: MyProfile }) {
  const { orgs } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const form = useForm<z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      full_name: profile.full_name ?? '',
      phone: profile.phone ?? '',
      default_organization_id: profile.default_organization_id ?? '',
    },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (v) => {
    const { error } = await supabase.from('user_profiles').update(v).eq('id', profile.id);
    if (error) return toast.error(error);
    toast.success('Perfil guardado.');
    form.reset(form.getValues());
    await Promise.all([qc.invalidateQueries({ queryKey: ['my-profile'] }), qc.invalidateQueries({ queryKey: ['member-names'] })]);
  });

  return (
    <Panel title="Perfil" description="Tu nombre aparece en los registros que creás. El teléfono solo lo ven quienes administran usuarios." bodyClassName="p-4">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre y apellido" required error={errors.full_name?.message}>
            {(f) => <Input {...f} autoComplete="name" {...form.register('full_name')} />}
          </Field>
          <Field label="Teléfono" error={errors.phone?.message}>
            {(f) => <Input {...f} type="tel" autoComplete="tel" {...form.register('phone')} />}
          </Field>
          {orgs.length > 1 && (
            <Field label="Organización al ingresar">
              {(f) => (
                <Select {...f} {...form.register('default_organization_id')}>
                  <option value="">La última que usé</option>
                  {orgs.map((o) => (
                    <option key={o.organization_id} value={o.organization_id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </FormGrid>
        <FormActions>
          <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
            Guardar perfil
          </Button>
        </FormActions>
      </form>
    </Panel>
  );
}

/* ---------------------------------- Email ---------------------------------- */

function EmailPanel({ current }: { current: string }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const next = email.trim().toLowerCase();
    if (!z.email().safeParse(next).success) return setError('Ingresá un email válido.');
    if (next === current.toLowerCase()) return setError('Es el mismo email que ya usás.');
    setSaving(true);
    const { error: err } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/mi-cuenta` });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    setSent(next);
    setEmail('');
  };

  return (
    <Panel title="Email" description={`Ingresás con ${current}.`} bodyClassName="p-4">
      {sent ? (
        <Callout tone="ok" title="Revisá tu correo">
          Te enviamos un enlace de confirmación a {sent} (y, según la configuración, también a tu email actual). El cambio se aplica cuando lo confirmes.
        </Callout>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <Field label="Nuevo email" error={error ?? undefined} className="min-w-64 flex-1">
            {(f) => <Input {...f} type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Button type="submit" variant="secondary" loading={saving} disabled={!email.trim()}>
            Cambiar email
          </Button>
        </form>
      )}
    </Panel>
  );
}

/* ------------------------------- Contraseña -------------------------------- */

const passwordForm = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden.' });

function PasswordPanel() {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof passwordForm>>({ resolver: zodResolver(passwordForm), defaultValues: { password: '', confirm: '' } });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      // Con "cambio seguro de contraseña" activo, Supabase pide haber ingresado hace poco.
      return setError(
        /reauth|recent/i.test(err.message)
          ? 'Por seguridad, cerrá sesión, volvé a ingresar y cambiá la contraseña enseguida.'
          : errorMessage(err),
      );
    }
    form.reset();
    toast.success('Contraseña actualizada.');
  });

  return (
    <Panel title="Contraseña" description="Al menos 10 caracteres, con letras y números. No la reutilices en otros servicios." bodyClassName="p-4">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nueva contraseña" error={errors.password?.message}>
            {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('password')} />}
          </Field>
          <Field label="Repetila" error={errors.confirm?.message}>
            {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('confirm')} />}
          </Field>
        </FormGrid>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <FormActions>
          <Button type="submit" variant="secondary" icon={<KeyRound className="size-4" aria-hidden />} loading={form.formState.isSubmitting}>
            Cambiar contraseña
          </Button>
        </FormActions>
      </form>
    </Panel>
  );
}

/* --------------------------------- Sesiones -------------------------------- */

function SessionsPanel() {
  const navigate = useNavigate();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  return (
    <Panel title="Sesiones" bodyClassName="p-4">
      <p className="mb-3 text-sm text-zinc-600">
        Si usaste el sistema en una computadora compartida o perdiste un dispositivo, cerrá todas las sesiones. Vas a tener que volver a ingresar en todos lados.
      </p>
      <Button variant="secondary" icon={<LogOut className="size-4" aria-hidden />} onClick={() => setConfirming(true)}>
        Cerrar sesión en todos los dispositivos
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        tone="danger"
        onConfirm={async () => {
          const { error } = await supabase.auth.signOut({ scope: 'global' });
          if (error) throw error;
          toast.success('Cerraste sesión en todos los dispositivos.');
          navigate('/ingresar', { replace: true });
        }}
        title="Cerrar todas las sesiones"
        description="Se cierran tus sesiones en todos los navegadores y dispositivos, incluida esta."
        confirmLabel="Cerrar todas"
      />
    </Panel>
  );
}

/* ---------------------------- Privacidad y datos --------------------------- */

function PrivacyPanel({ profile }: { profile: MyProfile }) {
  const { org, fmt } = useOrg();
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const requests = useQuery({
    queryKey: ['my-dsr', profile.id],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('data_subject_requests')
          .select('id, number, request_type, status, received_at, due_at, resolved_at, resolution_notes')
          .eq('created_by', profile.id)
          .eq('subject_type', 'user')
          .order('received_at', { ascending: false }),
      ),
  });
  const acceptances = useQuery({
    queryKey: ['my-acceptances', profile.id],
    queryFn: async () =>
      unwrap(await supabase.from('policy_acceptances').select('id, document_key, document_version, accepted_at').order('accepted_at', { ascending: false })),
  });

  const download = async () => {
    setDownloading(true);
    try {
      const data = unwrap(await supabase.rpc('export_my_data'));
      downloadJson(`mis-datos-${new Date().toISOString().slice(0, 10)}.json`, data);
      toast.success('Descargaste tus datos.');
    } catch (e) {
      toast.error(e);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Panel title="Tus datos personales" description="Derechos de acceso, rectificación, actualización y supresión (Ley 25.326)." bodyClassName="p-4 space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={downloading} onClick={download}>
          Descargar mis datos
        </Button>
        {org && (
          <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setRequesting(true)}>
            Hacer una solicitud
          </Button>
        )}
      </div>
      <p className="text-sm text-zinc-600">
        La descarga incluye tu perfil, tus organizaciones, las políticas que aceptaste y tus solicitudes. Para corregir o suprimir datos, hacé una solicitud: la
        recibe quien gestiona la privacidad en {org?.name ?? 'tu organización'}.
      </p>

      <section aria-labelledby="my-dsr-title">
        <h3 id="my-dsr-title" className="mb-2 text-sm font-semibold">
          Mis solicitudes
        </h3>
        {requests.isPending ? (
          <LoadingBlock height="h-20" />
        ) : requests.isError ? (
          <ErrorState message={errorMessage(requests.error)} onRetry={() => void requests.refetch()} />
        ) : requests.data.length === 0 ? (
          <EmptyState title="No hiciste solicitudes" className="py-6" />
        ) : (
          <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line">
            {requests.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                <span className="font-mono text-xs text-zinc-500">{r.number}</span>
                <span className="font-medium">{DSR_TYPE[r.request_type]}</span>
                <span className="text-zinc-600">
                  {formatDate(r.received_at, fmt)} · respuesta hasta el {formatDate(r.due_at, fmt)}
                </span>
                <Badge tone={DSR_STATUS[r.status].tone} className="ml-auto">
                  {DSR_STATUS[r.status].label}
                </Badge>
                {r.resolution_notes && <p className="w-full text-xs text-zinc-600">{r.resolution_notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="my-acceptances-title">
        <h3 id="my-acceptances-title" className="mb-2 text-sm font-semibold">
          Documentos aceptados
        </h3>
        {acceptances.isPending ? (
          <LoadingBlock height="h-16" />
        ) : acceptances.isError ? (
          <ErrorState message={errorMessage(acceptances.error)} onRetry={() => void acceptances.refetch()} />
        ) : (
          <ul className="space-y-1 text-sm">
            {acceptances.data.map((a) => (
              <li key={a.id}>
                <Link to={DOC_LABELS[a.document_key]?.href ?? '/legal/privacidad'} className="text-wine hover:underline">
                  {DOC_LABELS[a.document_key]?.label ?? a.document_key}
                </Link>{' '}
                <span className="text-zinc-600">
                  versión {a.document_version}, aceptada el {formatDateTime(a.accepted_at, fmt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {requesting && <MyRequestDialog profile={profile} onClose={() => setRequesting(false)} />}
    </Panel>
  );
}

function MyRequestDialog({ profile, onClose }: { profile: MyProfile; onClose: () => void }) {
  const { orgId, org } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState<Enums<'dsr_type'>>('rectification');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (details.trim().length < 5) return setError('Contanos qué necesitás, para poder resolverlo.');
    setSaving(true);
    const { error: err } = await supabase.from('data_subject_requests').insert({
      organization_id: orgId,
      subject_type: 'user',
      subject_name: profile.full_name || profile.email,
      subject_email: profile.email,
      subject_reference_id: profile.id,
      request_type: type,
      status: 'received',
      details: details.trim(),
    });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    toast.success('Solicitud enviada. Vas a ver la respuesta en esta página.');
    await qc.invalidateQueries({ queryKey: ['my-dsr', profile.id] });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Solicitud sobre tus datos"
      description={`La recibe quien gestiona la privacidad en ${org?.name ?? 'tu organización'}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="my-dsr-form" loading={saving}>
            Enviar solicitud
          </Button>
        </>
      }
    >
      <form id="my-dsr-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Qué querés hacer" required>
          {(f) => (
            <Select {...f} value={type} onChange={(e) => setType(e.target.value as Enums<'dsr_type'>)}>
              {Object.entries(DSR_TYPE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Detalle" required hint="Qué dato corregir, qué querés que se suprima, etc. No incluyas contraseñas.">
          {(f) => <Textarea {...f} rows={4} maxLength={4000} value={details} onChange={(e) => setDetails(e.target.value)} />}
        </Field>
        {type === 'access' && <Callout>Para ver tus datos al instante podés usar «Descargar mis datos».</Callout>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
