import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Check, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatDateTime, formatMoney, formatRelative, toNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { CUSTOMER_STATUS, INTERACTION_KIND, SALES_STATUS } from '@/features/shared/labels';
import { Attachments } from '@/features/shared/Attachments';
import { DetailList, PageHeader, Panel, Stat, Tabs } from '@/components/ui/layout';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Badge, Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Enums, Tables } from '@/types/database';
import { CustomerDialog } from './CustomerDialog';

type Tab = 'resumen' | 'actividad' | 'contactos' | 'pedidos' | 'documentos';

export default function CustomerDetailPage() {
  const { customerId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('seccion') as Tab | null) ?? 'resumen';
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<'archive' | 'anonymize' | null>(null);

  const customer = useQuery({
    queryKey: ['customer', customerId],
    queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('id', customerId).single()),
  });
  const stats = useQuery({
    queryKey: ['customer-stats', customerId],
    enabled: can('sales.read'),
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('sales_orders').select('total, status, order_date, currency').eq('customer_id', customerId).in('status', ['confirmed', 'partially_shipped', 'shipped']),
      );
      const total = rows.reduce((a, r) => a + toNumber(r.total), 0);
      const last = rows.map((r) => r.order_date).sort().at(-1) ?? null;
      return { orders: rows.length, total, last, avg: rows.length ? total / rows.length : 0 };
    },
  });

  const anonymize = useMutation({
    mutationFn: async () => {
      unwrap(await supabase.rpc('anonymize_customer', { p_customer_id: customerId }));
      // Los adjuntos pueden contener datos personales: se eliminan si hay permiso.
      if (can('customers.write')) {
        const prefix = `${orgId}/crm/${customerId}`;
        const { data } = await supabase.storage.from('documents').list(prefix, { limit: 1000 });
        const files = (data ?? []).filter((f) => f.id).map((f) => `${prefix}/${f.name}`);
        if (files.length) {
          const { error } = await supabase.storage.from('documents').remove(files);
          if (error) return 'files_left' as const;
        }
        return 'done' as const;
      }
      return 'files_unchecked' as const;
    },
    onSuccess: async (result) => {
      if (result === 'done') toast.success('Datos personales anonimizados y documentos adjuntos eliminados.');
      else toast.success('Datos anonimizados. Revisá los documentos adjuntos: pueden contener datos personales y no se pudieron eliminar con tus permisos.');
      await qc.invalidateQueries({ queryKey: ['customer', customerId] });
      await qc.invalidateQueries({ queryKey: ['customers', orgId] });
    },
    onError: (e) => toast.error(e),
  });
  const archive = useMutation({
    mutationFn: async () => unwrap(await supabase.from('customers').update({ deleted_at: new Date().toISOString() }).eq('id', customerId)),
    onSuccess: async () => {
      toast.success('Cliente dado de baja.');
      await qc.invalidateQueries({ queryKey: ['customers', orgId] });
      navigate('/clientes', { replace: true });
    },
    onError: (e) => toast.error(e),
  });

  if (customer.isPending) return <LoadingBlock />;
  if (customer.isError) return <ErrorState message={errorMessage(customer.error)} onRetry={() => void customer.refetch()} />;
  const c = customer.data;
  if (c.deleted_at) return <ErrorState message="Este cliente fue dado de baja." />;
  const anonymized = Boolean(c.anonymized_at);
  const canWrite = can('customers.write') && !anonymized;
  const setTab = (t: Tab) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (t === 'resumen') next.delete('seccion');
        else next.set('seccion', t);
        return next;
      },
      { replace: true },
    );

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'resumen', label: 'Resumen' },
    { key: 'actividad', label: 'Actividad' },
    { key: 'contactos', label: 'Contactos' },
    ...(can('sales.read') ? [{ key: 'pedidos' as const, label: 'Pedidos' }] : []),
    { key: 'documentos', label: 'Documentos' },
  ];

  return (
    <>
      <PageHeader
        title={c.name}
        description={c.legal_name ?? undefined}
        meta={
          <>
            {anonymized ? <Badge>Anonimizado</Badge> : <Badge tone={CUSTOMER_STATUS[c.status].tone}>{CUSTOMER_STATUS[c.status].label}</Badge>}
            {c.segment && <Badge tone="dark">{c.segment}</Badge>}
          </>
        }
        actions={
          <>
            {can('sales.write') && !anonymized && c.status !== 'inactive' && (
              <ButtonLink to={`/ventas/pedidos/nuevo?cliente=${c.id}`} variant="primary" icon={<Plus className="size-4" aria-hidden />}>
                Nuevo presupuesto
              </ButtonLink>
            )}
            {canWrite && (
              <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(true)}>
                Editar
              </Button>
            )}
            {can('privacy.manage') && !anonymized && (
              <Button variant="secondary" icon={<EyeOff className="size-4" aria-hidden />} onClick={() => setConfirming('anonymize')}>
                Anonimizar
              </Button>
            )}
            {can('customers.write') && (
              <Button variant="danger" icon={<Archive className="size-4" aria-hidden />} onClick={() => setConfirming('archive')}>
                Dar de baja
              </Button>
            )}
          </>
        }
      />

      {anonymized && (
        <Callout className="mb-4" title="Datos personales anonimizados">
          Se eliminaron los datos de contacto el {formatDate(c.anonymized_at, fmt)}. Los pedidos se conservan con fines contables, sin datos identificatorios.
        </Callout>
      )}

      <Tabs label="Secciones del cliente" tabs={tabs} value={tab} onChange={setTab} />

      <div role="tabpanel" aria-label={tabs.find((t) => t.key === tab)?.label}>
        {tab === 'resumen' && (
          <div className="space-y-5">
            {can('sales.read') && (
              <Panel>
                <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 lg:grid-cols-4 [&>*]:bg-white">
                  <Stat label="Pedidos" value={stats.isPending ? '…' : (stats.data?.orders ?? 0)} />
                  <Stat label="Total comprado" value={stats.isPending ? '…' : formatMoney(stats.data?.total ?? 0, fmt)} />
                  <Stat label="Ticket promedio" value={stats.isPending ? '…' : formatMoney(stats.data?.avg ?? 0, fmt)} />
                  <Stat label="Última compra" value={stats.isPending ? '…' : stats.data?.last ? formatDate(stats.data.last, fmt) : '—'} />
                </div>
              </Panel>
            )}
            <Panel title="Datos">
              <DetailList
                columns={3}
                items={[
                  { label: 'Tipo', value: c.kind === 'company' ? 'Empresa' : 'Persona' },
                  { label: 'CUIT / DNI', value: c.tax_id || '—' },
                  { label: 'Email', value: c.email ? <a href={`mailto:${c.email}`} className="text-wine hover:underline">{c.email}</a> : '—' },
                  { label: 'Teléfono', value: c.phone ? <a href={`tel:${c.phone}`} className="text-wine hover:underline">{c.phone}</a> : '—' },
                  { label: 'Dirección', value: [c.address, c.city, c.province].filter(Boolean).join(', ') || '—' },
                  { label: 'Límite de crédito', value: c.credit_limit != null ? formatMoney(c.credit_limit, fmt) : '—' },
                  { label: 'Responsable', value: c.assigned_to ? (members.data?.get(c.assigned_to) ?? '—') : 'Sin asignar' },
                  { label: 'Alta', value: formatDate(c.created_at, fmt) },
                  { label: 'Notas', value: c.notes || '—' },
                ]}
              />
            </Panel>
          </div>
        )}
        {tab === 'actividad' && <Interactions customerId={c.id} canWrite={canWrite} />}
        {tab === 'contactos' && <Contacts customerId={c.id} canWrite={canWrite} />}
        {tab === 'pedidos' && <Orders customerId={c.id} />}
        {tab === 'documentos' && <Attachments area="crm" entityId={c.id} title="Documentos del cliente" />}
      </div>

      {editing && <CustomerDialog row={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirming === 'anonymize'}
        onClose={() => setConfirming(null)}
        onConfirm={() => anonymize.mutateAsync()}
        title={`Anonimizar ${c.name}`}
        description={
          <>
            <p>
              Se borran nombre, CUIT, email, teléfono, dirección, notas, contactos y el detalle de las interacciones. Los pedidos quedan con un identificador genérico. Es
              irreversible.
            </p>
            <p className="mt-2">Usalo para atender una solicitud de supresión (Ley 25.326) cuando no haya obligación legal de conservar los datos.</p>
          </>
        }
        confirmLabel="Anonimizar"
      />
      <ConfirmDialog
        open={confirming === 'archive'}
        onClose={() => setConfirming(null)}
        onConfirm={() => archive.mutateAsync()}
        title={`Dar de baja ${c.name}`}
        description="El cliente deja de aparecer en listados y búsquedas. Sus pedidos se conservan. Para borrar datos personales usá Anonimizar."
        confirmLabel="Dar de baja"
      />
    </>
  );
}

const subjectProblem = (subject: string) => (subject.trim().length < 2 ? 'Ingresá un asunto de al menos 2 caracteres.' : null);

function Interactions({ customerId, canWrite }: { customerId: string; canWrite: boolean }) {
  const { orgId, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [kind, setKind] = useState<Enums<'interaction_kind'>>('note');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Tables<'customer_interactions'> | null>(null);

  const list = useQuery({
    queryKey: ['interactions', customerId],
    queryFn: async () =>
      unwrap(await supabase.from('customer_interactions').select('*').eq('customer_id', customerId).order('created_at', { ascending: false }).limit(100)),
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['interactions', customerId] });

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = subjectProblem(subject);
    if (problem) return setError(problem);
    setSaving(true);
    const { error: err } = await supabase.from('customer_interactions').insert({
      organization_id: orgId,
      customer_id: customerId,
      kind,
      subject: subject.trim(),
      body: body.trim() || null,
      due_at: kind === 'task' && due ? new Date(`${due}T09:00:00`).toISOString() : null,
    });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    setSubject('');
    setBody('');
    setDue('');
    toast.success(kind === 'task' ? 'Tarea agendada.' : 'Actividad registrada.');
    await invalidate();
  };

  const complete = useMutation({
    mutationFn: async (i: Tables<'customer_interactions'>) =>
      unwrap(await supabase.from('customer_interactions').update({ completed_at: i.completed_at ? null : new Date().toISOString() }).eq('id', i.id)),
    onSuccess: invalidate,
    onError: (e) => toast.error(e),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('customer_interactions').delete().eq('id', id)),
    onSuccess: async () => {
      toast.success('Actividad eliminada.');
      await invalidate();
    },
    onError: (e) => toast.error(e),
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <Panel title="Historial">
        {list.isPending ? (
          <LoadingBlock height="h-24" />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title="Sin actividad registrada" description="Registrá llamadas, reuniones, emails, notas o tareas de seguimiento." className="py-8" />
        ) : (
          <ol className="divide-y divide-line">
            {list.data.map((i) => {
              const overdue = i.kind === 'task' && !i.completed_at && i.due_at && new Date(i.due_at) < new Date();
              return (
                <li key={i.id} className="flex gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge tone={i.kind === 'task' ? (i.completed_at ? 'ok' : overdue ? 'danger' : 'warn') : 'neutral'}>{INTERACTION_KIND[i.kind]}</Badge>
                      <span className={cn('font-medium text-ink [overflow-wrap:anywhere]', i.completed_at && 'text-zinc-500 line-through')}>{i.subject}</span>
                    </p>
                    {i.body && <p className="mt-1 text-sm whitespace-pre-line text-graphite [overflow-wrap:anywhere]">{i.body}</p>}
                    <p className="mt-1 text-xs text-zinc-500">
                      {formatRelative(i.created_at, fmt)}
                      {i.created_by ? `, ${members.data?.get(i.created_by) ?? 'Usuario'}` : ''}
                      {i.due_at ? `. Vence ${formatDateTime(i.due_at, fmt)}` : ''}
                    </p>
                  </div>
                  {canWrite && (
                    <span className="flex shrink-0 gap-1">
                      {i.kind === 'task' && (
                        <IconButton
                          label={i.completed_at ? `Reabrir tarea ${i.subject}` : `Marcar como hecha: ${i.subject}`}
                          onClick={() => complete.mutate(i)}
                          className={i.completed_at ? 'text-ok' : undefined}
                        >
                          <Check className="size-4" aria-hidden />
                        </IconButton>
                      )}
                      <IconButton label={`Eliminar ${i.subject}`} onClick={() => setToDelete(i)}>
                        <Trash2 className="size-4" aria-hidden />
                      </IconButton>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Panel>
      {canWrite && (
        <Panel title="Registrar actividad" bodyClassName="p-4">
          <form onSubmit={add} noValidate className="space-y-3">
            <Field label="Tipo">
              {(f) => (
                <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as Enums<'interaction_kind'>)}>
                  {Object.entries(INTERACTION_KIND).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Asunto" required>
              {(f) => <Input {...f} maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} />}
            </Field>
            <Field label="Detalle" hint="Evitá registrar datos sensibles.">
              {(f) => <Textarea {...f} rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />}
            </Field>
            {kind === 'task' && (
              <Field label="Vence el">
                {(f) => <Input {...f} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
              </Field>
            )}
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" loading={saving} className="w-full">
              Guardar
            </Button>
          </form>
        </Panel>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => (toDelete ? remove.mutateAsync(toDelete.id) : undefined)}
        title="Eliminar actividad"
        description={`Se elimina "${toDelete?.subject ?? ''}" del historial.`}
        confirmLabel="Eliminar"
      />
    </div>
  );
}

interface ContactDraft {
  id?: string;
  name: string;
  role: string;
  email: string;
  phone: string;
  is_primary: boolean;
}

function Contacts({ customerId, canWrite }: { customerId: string; canWrite: boolean }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<ContactDraft | null>(null);
  const [toDelete, setToDelete] = useState<Tables<'customer_contacts'> | null>(null);
  const list = useQuery({
    queryKey: ['contacts', customerId],
    queryFn: async () => unwrap(await supabase.from('customer_contacts').select('*').eq('customer_id', customerId).order('is_primary', { ascending: false }).order('name')),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from('customer_contacts').delete().eq('id', id)),
    onSuccess: async () => {
      toast.success('Contacto eliminado.');
      await qc.invalidateQueries({ queryKey: ['contacts', customerId] });
    },
    onError: (e) => toast.error(e),
  });

  return (
    <Panel
      title="Personas de contacto"
      actions={
        canWrite && (
          <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setDraft({ name: '', role: '', email: '', phone: '', is_primary: false })}>
            Agregar contacto
          </Button>
        )
      }
    >
      {list.isPending ? (
        <LoadingBlock height="h-24" />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState title="Sin contactos" description="Agregá las personas con las que tratás en este cliente." className="py-8" />
      ) : (
        <ul className="divide-y divide-line">
          {list.data.map((ct) => (
            <li key={ct.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{ct.name}</span>
                  {ct.role && <span className="text-[13px] text-zinc-600">{ct.role}</span>}
                  {ct.is_primary && <Badge tone="wine">Principal</Badge>}
                </p>
                <p className="text-[13px] text-zinc-600 [overflow-wrap:anywhere]">
                  {ct.email && (
                    <a href={`mailto:${ct.email}`} className="hover:underline">
                      {ct.email}
                    </a>
                  )}
                  {ct.email && ct.phone && ', '}
                  {ct.phone && (
                    <a href={`tel:${ct.phone}`} className="hover:underline">
                      {ct.phone}
                    </a>
                  )}
                </p>
              </div>
              {canWrite && (
                <span className="flex gap-1">
                  <IconButton
                    label={`Editar contacto ${ct.name}`}
                    onClick={() => setDraft({ id: ct.id, name: ct.name, role: ct.role ?? '', email: ct.email ?? '', phone: ct.phone ?? '', is_primary: ct.is_primary })}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label={`Eliminar contacto ${ct.name}`} onClick={() => setToDelete(ct)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {draft && <ContactDialog customerId={customerId} orgId={orgId} value={draft} onClose={() => setDraft(null)} />}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => (toDelete ? remove.mutateAsync(toDelete.id) : undefined)}
        title={`Eliminar ${toDelete?.name ?? 'contacto'}`}
        description="Se borran los datos de este contacto."
        confirmLabel="Eliminar"
      />
    </Panel>
  );
}

function ContactDialog({ customerId, orgId, value, onClose }: { customerId: string; orgId: string; value: ContactDraft; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (v.name.trim().length < 2) return setError('Ingresá el nombre del contacto.');
    if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) return setError('Revisá el email.');
    setSaving(true);
    const payload = { name: v.name.trim(), role: v.role.trim() || null, email: v.email.trim().toLowerCase() || null, phone: v.phone.trim() || null, is_primary: v.is_primary };
    const result = v.id
      ? await supabase.from('customer_contacts').update(payload).eq('id', v.id)
      : await supabase.from('customer_contacts').insert({ ...payload, organization_id: orgId, customer_id: customerId });
    setSaving(false);
    if (result.error) return setError(errorMessage(result.error));
    toast.success(v.id ? 'Contacto actualizado.' : 'Contacto agregado.');
    await qc.invalidateQueries({ queryKey: ['contacts', customerId] });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={v.id ? `Editar ${value.name}` : 'Nuevo contacto'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="contact-form" loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="contact-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Nombre" required>
            {(f) => <Input {...f} maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}
          </Field>
          <Field label="Cargo">
            {(f) => <Input {...f} maxLength={80} value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} />}
          </Field>
          <Field label="Email">
            {(f) => <Input {...f} type="email" maxLength={254} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}
          </Field>
          <Field label="Teléfono">
            {(f) => <Input {...f} type="tel" maxLength={40} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />}
          </Field>
        </FormGrid>
        <Checkbox checked={v.is_primary} onChange={(e) => setV({ ...v, is_primary: e.target.checked })} label="Contacto principal" />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function Orders({ customerId }: { customerId: string }) {
  const { fmt } = useOrg();
  const list = useQuery({
    queryKey: ['customer-orders', customerId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('sales_orders')
          .select('id, number, status, order_date, total, currency')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(50),
      ),
  });
  return (
    <Panel
      title="Pedidos y presupuestos"
      actions={
        <Link to={`/ventas/pedidos?cliente=${customerId}`} className="text-[13px] font-medium text-wine hover:underline">
          Ver en Ventas
        </Link>
      }
    >
      {list.isPending ? (
        <LoadingBlock height="h-24" />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState title="Sin pedidos" description="Todavía no hay presupuestos ni pedidos para este cliente." className="py-8" />
      ) : (
        <ul className="divide-y divide-line">
          {list.data.map((o) => (
            <li key={o.id} className="relative flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-zinc-50">
              <Link to={`/ventas/pedidos/${o.id}`} className="stretched-link min-w-0 flex-1 font-medium text-ink">
                {o.number}
              </Link>
              <span className="text-[13px] text-zinc-600">{formatDate(o.order_date, fmt)}</span>
              <span className="num w-28 text-right text-sm">{formatMoney(o.total, { ...fmt, currency: o.currency })}</span>
              <Badge tone={SALES_STATUS[o.status].tone}>{SALES_STATUS[o.status].label}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
