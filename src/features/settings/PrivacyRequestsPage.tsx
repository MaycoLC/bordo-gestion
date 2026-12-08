import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldCheck, UserX } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatDateTime, isoDate, startOfDayInZone } from '@/lib/format';
import { pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { DSR_STATUS, DSR_TYPE, SUBJECT_TYPES } from '@/features/shared/labels';
import { CustomerPicker, type PickedCustomer } from '@/features/shared/CustomerPicker';
import { PageHeader, Panel, TabNav, DetailList } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, Callout, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, FormGrid, Input, Select, Textarea } from '@/components/ui/form';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums, Tables } from '@/types/database';
import { useSettingsTabs } from './SettingsPage';

const FILTERS = ['estado', 'tipo'] as const;
type Request = Tables<'data_subject_requests'>;

const isOpen = (r: Pick<Request, 'status'>) => r.status === 'received' || r.status === 'in_progress';
const isOverdue = (r: Pick<Request, 'status' | 'due_at'>) => isOpen(r) && Date.parse(r.due_at) < Date.now();

export default function PrivacyRequestsPage() {
  const { orgId, fmt } = useOrg();
  const tabs = useSettingsTabs();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const [from, to] = pageRange(page);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Request | null>(null);

  const list = useQuery({
    queryKey: ['dsr', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase.from('data_subject_requests').select('*', { count: 'exact' }).eq('organization_id', orgId);
      if (f.estado === 'abiertas') q = q.in('status', ['received', 'in_progress']);
      else if (f.estado) q = q.eq('status', f.estado as Enums<'dsr_status'>);
      if (f.tipo) q = q.eq('request_type', f.tipo as Enums<'dsr_type'>);
      const { data, count, error } = await q.order('due_at', { ascending: true }).range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  const columns: Column<Request>[] = [
    { key: 'number', header: 'N.º', mobile: 'meta', cell: (r) => <span className="font-mono text-xs">{r.number}</span> },
    {
      key: 'subject',
      header: 'Titular',
      mobile: 'title',
      cell: (r) => (
        <button type="button" onClick={() => setOpen(r)} className="text-left text-ink hover:text-wine hover:underline">
          {r.subject_name}
          <span className="block text-xs text-zinc-500">{SUBJECT_TYPES[r.subject_type] ?? r.subject_type}</span>
        </button>
      ),
    },
    { key: 'type', header: 'Derecho', mobile: 'subtitle', cell: (r) => DSR_TYPE[r.request_type] },
    { key: 'received', header: 'Recibida', mobile: 'meta', cell: (r) => formatDate(r.received_at, fmt) },
    {
      key: 'due',
      header: 'Vence',
      mobile: 'meta',
      cell: (r) => (
        <span className={isOverdue(r) ? 'font-medium text-danger' : undefined}>
          {formatDate(r.due_at, fmt)}
          {isOverdue(r) && ' · vencida'}
        </span>
      ),
    },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => <Badge tone={DSR_STATUS[r.status].tone}>{DSR_STATUS[r.status].label}</Badge> },
  ];

  const filtered = Boolean(f.estado || f.tipo);

  return (
    <>
      <PageHeader
        title="Datos personales"
        description="Pedidos de acceso, rectificación, actualización, supresión o confidencialidad de datos (Ley 25.326). El vencimiento lo calcula el sistema."
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            Registrar solicitud
          </Button>
        }
      />
      <TabNav label="Secciones de configuración" items={tabs} />
      <div className="space-y-5">
        <Callout title="Plazos de respuesta">
          Acceso: 10 días corridos. Rectificación, actualización, supresión y confidencialidad: 5 días hábiles (sin contar feriados). Verificá la identidad del
          titular antes de entregar o borrar datos y revisá los plazos con tu asesor legal.
        </Callout>
        <Panel>
          <Toolbar>
            <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
              <option value="">Todas</option>
              <option value="abiertas">Pendientes</option>
              {Object.entries(DSR_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect label="Derecho" value={f.tipo} onChange={(v) => set('tipo', v)}>
              <option value="">Todos los derechos</option>
              {Object.entries(DSR_TYPE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </FilterSelect>
          </Toolbar>
          <DataTable
            caption="Solicitudes de datos personales"
            rows={list.data?.rows}
            columns={columns}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error) : null}
            onRetry={() => void list.refetch()}
            empty={
              filtered ? (
                <EmptyState
                  title="No hay solicitudes con esos filtros"
                  action={
                    <Button variant="secondary" size="sm" onClick={clear}>
                      Quitar filtros
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={<ShieldCheck />} title="No hay solicitudes registradas" description="Registrá cada pedido que llegue por email, en persona o por escrito." />
              )
            }
            footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
          />
        </Panel>
      </div>
      {creating && <NewRequestDialog onClose={() => setCreating(false)} />}
      {open && <RequestDialog key={open.id} request={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function NewRequestDialog({ onClose }: { onClose: () => void }) {
  const { orgId, fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [subjectType, setSubjectType] = useState('customer');
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [type, setType] = useState<Enums<'dsr_type'>>('access');
  const [details, setDetails] = useState('');
  const [received, setReceived] = useState(isoDate(new Date(), fmt.timeZone));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const today = isoDate(new Date(), fmt.timeZone);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const subjectName = subjectType === 'customer' && customer ? customer.name : name.trim();
    if (subjectName.length < 2) return setError('Indicá el nombre del titular de los datos.');
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('El email no es válido.');
    if (received > today) return setError('La fecha de recepción no puede ser futura.');
    setSaving(true);
    // Recibida "hoy" usa la hora actual; una fecha anterior, el comienzo de ese día
    // en la zona de la organización (el plazo más conservador).
    const receivedAt = received === today ? new Date().toISOString() : startOfDayInZone(received, fmt.timeZone);
    const { error: err } = await supabase.from('data_subject_requests').insert({
      organization_id: orgId,
      subject_type: subjectType,
      subject_name: subjectName,
      subject_email: email.trim().toLowerCase() || null,
      subject_reference_id: subjectType === 'customer' ? (customer?.id ?? null) : null,
      request_type: type,
      details: details.trim() || null,
      received_at: receivedAt,
    });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    toast.success('Solicitud registrada. El vencimiento se calculó según el tipo de derecho.');
    await qc.invalidateQueries({ queryKey: ['dsr', orgId] });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Registrar solicitud"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="dsr-form" loading={saving}>
            Registrar
          </Button>
        </>
      }
    >
      <form id="dsr-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Titular" required>
            {(fp) => (
              <Select {...fp} value={subjectType} onChange={(e) => setSubjectType(e.target.value)}>
                {Object.entries(SUBJECT_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Derecho que ejerce" required>
            {(fp) => (
              <Select {...fp} value={type} onChange={(e) => setType(e.target.value as Enums<'dsr_type'>)}>
                {Object.entries(DSR_TYPE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {subjectType === 'customer' && can('customers.read') ? (
            <Field label="Cliente" required hint="Vinculá el cliente para poder anonimizarlo desde la solicitud.">
              {(fp) => <CustomerPicker inputId={fp.id} value={customer} onChange={setCustomer} />}
            </Field>
          ) : (
            <Field label="Nombre del titular" required>
              {(fp) => <Input {...fp} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
          )}
          <Field label="Email de contacto">
            {(fp) => <Input {...fp} type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field label="Recibida el" required hint="El plazo se cuenta desde esta fecha.">
            {(fp) => <Input {...fp} type="date" max={today} value={received} onChange={(e) => setReceived(e.target.value)} />}
          </Field>
        </FormGrid>
        <Field label="Detalle del pedido" hint="Qué datos pide ver, corregir o suprimir y por qué medio llegó.">
          {(fp) => <Textarea {...fp} rows={3} maxLength={4000} value={details} onChange={(e) => setDetails(e.target.value)} />}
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

function RequestDialog({ request, onClose }: { request: Request; onClose: () => void }) {
  const { orgId, fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [status, setStatus] = useState(request.status);
  const [notes, setNotes] = useState(request.resolution_notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [anonymizing, setAnonymizing] = useState(false);
  const canAnonymize = request.subject_type === 'customer' && request.request_type === 'deletion' && request.subject_reference_id && isOpen(request);

  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ['dsr', orgId] }), qc.invalidateQueries({ queryKey: ['customers', orgId] })]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if ((status === 'completed' || status === 'rejected') && notes.trim().length < 3) {
      return setError('Anotá cómo se resolvió (o por qué se rechazó): queda como respaldo.');
    }
    setSaving(true);
    const { error: err } = await supabase
      .from('data_subject_requests')
      .update({ status, resolution_notes: notes.trim() || null })
      .eq('id', request.id);
    setSaving(false);
    if (err) return setError(errorMessage(err));
    toast.success('Solicitud actualizada.');
    await invalidate();
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      variant="sheet"
      title={`Solicitud ${request.number ?? ''}`}
      description={`${DSR_TYPE[request.request_type]} · ${request.subject_name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cerrar
          </Button>
          <Button type="submit" form="dsr-edit" loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {isOverdue(request) && <Callout tone="danger">El plazo legal venció el {formatDate(request.due_at, fmt)}.</Callout>}
        <DetailList
          items={[
            { label: 'Titular', value: `${request.subject_name} (${SUBJECT_TYPES[request.subject_type] ?? request.subject_type})` },
            { label: 'Email', value: request.subject_email || '—' },
            { label: 'Recibida', value: formatDateTime(request.received_at, fmt) },
            { label: 'Vence', value: formatDateTime(request.due_at, fmt) },
            { label: 'Resuelta', value: request.resolved_at ? formatDateTime(request.resolved_at, fmt) : '—' },
            { label: 'Atendida por', value: request.handled_by ? (members.data?.get(request.handled_by) ?? 'Usuario') : '—' },
            {
              label: 'Cliente vinculado',
              value:
                request.subject_type === 'customer' && request.subject_reference_id && can('customers.read') ? (
                  <Link to={`/clientes/${request.subject_reference_id}`} className="text-wine hover:underline">
                    Ver cliente
                  </Link>
                ) : (
                  '—'
                ),
            },
          ]}
        />
        {request.details && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">Detalle</h3>
            <p className="text-sm whitespace-pre-wrap text-zinc-700 [overflow-wrap:anywhere]">{request.details}</p>
          </div>
        )}
        {canAnonymize && (
          <div className="rounded-[var(--radius-panel)] border border-line p-3">
            <p className="mb-2 text-sm text-zinc-700">
              Supresión de un cliente: se borran sus datos personales y se conservan las operaciones comerciales (sin datos que lo identifiquen). La solicitud
              queda resuelta.
            </p>
            <Button variant="danger" size="sm" icon={<UserX className="size-4" aria-hidden />} onClick={() => setAnonymizing(true)}>
              Anonimizar cliente
            </Button>
          </div>
        )}
        <form id="dsr-edit" onSubmit={save} noValidate className="space-y-4">
          <Field label="Estado">
            {(fp) => (
              <Select {...fp} value={status} onChange={(e) => setStatus(e.target.value as Enums<'dsr_status'>)}>
                {Object.entries(DSR_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Resolución" hint="Qué se entregó, corrigió o suprimió, o el motivo del rechazo.">
            {(fp) => <Textarea {...fp} rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </form>
      </div>
      <ConfirmDialog
        open={anonymizing}
        onClose={() => setAnonymizing(false)}
        onConfirm={async () => {
          unwrap(await supabase.rpc('anonymize_customer', { p_customer_id: request.subject_reference_id!, p_request_id: request.id }));
          if (can('customers.write')) {
            const prefix = `${orgId}/crm/${request.subject_reference_id}`;
            const { data } = await supabase.storage.from('documents').list(prefix, { limit: 1000 });
            const files = (data ?? []).filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
            if (files.length) await supabase.storage.from('documents').remove(files);
          }
          toast.success('Cliente anonimizado y solicitud resuelta.');
          await invalidate();
          onClose();
        }}
        title="Anonimizar cliente"
        description="Se eliminan nombre, documento, contactos, dirección y notas del cliente. No se puede deshacer."
        confirmLabel="Anonimizar"
      />
    </Dialog>
  );
}
