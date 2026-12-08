import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Mail, Pencil, UserPlus, Users, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { env } from '@/lib/env';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDate, formatRelative } from '@/lib/format';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBranches, useRoles } from '@/features/shared/lookups';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, Callout, EmptyState } from '@/components/ui/feedback';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, FormGrid, Input, Select } from '@/components/ui/form';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';
import { exceedsMine, useMembers, useRolePermissions, USERS_TABS } from './shared';

const FILTERS = ['q', 'estado', 'rol'] as const;
type Member = NonNullable<ReturnType<typeof useMembers>['data']>[number];

export default function UsersPage() {
  const { orgId, fmt, can } = useOrg();
  const { user } = useAuth();
  const members = useMembers();
  const branches = useBranches();
  const roles = useRoles();
  const { values: f, set, clear } = useUrlFilters(FILTERS);
  const [editing, setEditing] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);
  const canManage = can('users.manage');

  const branchName = new Map((branches.data ?? []).map((b) => [b.id, b.name]));
  const q = f.q.trim().toLowerCase();
  const rows = (members.data ?? []).filter(
    (m) =>
      (!q || `${m.full_name ?? ''} ${m.email ?? ''} ${m.job_title ?? ''}`.toLowerCase().includes(q)) &&
      (!f.estado || m.status === f.estado) &&
      (!f.rol || m.role_id === f.rol),
  );

  const columns: Column<Member>[] = [
    {
      key: 'name',
      header: 'Usuario',
      mobile: 'title',
      cell: (m) => (
        <span className="block min-w-0">
          <span className="block font-medium [overflow-wrap:anywhere]">
            {m.full_name || m.email}
            {m.user_id === user?.id && <span className="ml-1.5 text-xs font-normal text-zinc-500">(vos)</span>}
          </span>
          <span className="block text-xs text-zinc-500 [overflow-wrap:anywhere]">{m.email}</span>
        </span>
      ),
    },
    { key: 'role', header: 'Rol', mobile: 'subtitle', cell: (m) => [m.role_name, m.job_title].filter(Boolean).join(' · ') },
    {
      key: 'branches',
      header: 'Sucursales',
      mobile: 'meta',
      cell: (m) => (m.all_branches ? 'Todas' : (m.branch_ids ?? []).map((id) => branchName.get(id) ?? '—').join(', ') || '—'),
    },
    { key: 'access', header: 'Último acceso', mobile: 'meta', cell: (m) => (m.last_access_at ? formatRelative(m.last_access_at, fmt) : 'Nunca') },
    {
      key: 'status',
      header: 'Estado',
      mobile: 'badge',
      cell: (m) => (m.status === 'active' ? <Badge tone="ok">Activo</Badge> : <Badge tone="danger">Suspendido</Badge>),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Acciones',
            align: 'right' as const,
            mobile: 'meta' as const,
            cell: (m: Member) => (
              <IconButton label={`Editar ${m.full_name || m.email}`} onClick={() => setEditing(m)}>
                <Pencil className="size-4" aria-hidden />
              </IconButton>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Usuarios"
        description="Personas con acceso a la organización, su rol y las sucursales que pueden operar."
        actions={
          canManage && (
            <Button icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setInviting(true)}>
              Invitar usuario
            </Button>
          )
        }
      />
      <TabNav label="Secciones de usuarios" items={USERS_TABS} />
      <div className="space-y-5">
        <Panel>
          <Toolbar>
            <SearchBox label="Buscar usuario" placeholder="Nombre, email o puesto" value={f.q} onChange={(v) => set('q', v)} />
            <FilterSelect label="Rol" value={f.rol} onChange={(v) => set('rol', v)}>
              <option value="">Todos los roles</option>
              {roles.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
              <option value="">Activos y suspendidos</option>
              <option value="active">Activos</option>
              <option value="suspended">Suspendidos</option>
            </FilterSelect>
          </Toolbar>
          <DataTable
            caption="Usuarios de la organización"
            rows={members.data ? rows : undefined}
            columns={columns}
            rowKey={(m) => m.member_id}
            loading={members.isPending}
            error={members.isError ? errorMessage(members.error) : null}
            onRetry={() => void members.refetch()}
            empty={
              <EmptyState
                icon={<Users />}
                title="Ningún usuario coincide con los filtros"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            }
          />
        </Panel>
        {canManage && <InvitationsPanel orgId={orgId} />}
      </div>
      {editing && <MemberDialog member={editing} isSelf={editing.user_id === user?.id} onClose={() => setEditing(null)} />}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </>
  );
}

/* ----------------------------- Invitaciones -------------------------------- */

function InvitationsPanel({ orgId }: { orgId: string }) {
  const { fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [toRevoke, setToRevoke] = useState<{ id: string; email: string } | null>(null);
  const list = useQuery({
    queryKey: ['invitations', orgId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('invitations')
          .select('id, email, expires_at, created_at, all_branches, roles(name)')
          .eq('organization_id', orgId)
          .is('accepted_at', null)
          .is('revoked_at', null)
          .order('created_at', { ascending: false }),
      ),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('revoke_invitation', { p_invitation_id: id })),
    onSuccess: async () => {
      toast.success('Invitación revocada.');
      await qc.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
  });
  type Row = NonNullable<typeof list.data>[number];
  const now = Date.now();
  const columns: Column<Row>[] = [
    { key: 'email', header: 'Email', mobile: 'title', cell: (r) => <span className="[overflow-wrap:anywhere]">{r.email}</span> },
    { key: 'role', header: 'Rol', mobile: 'subtitle', cell: (r) => r.roles?.name ?? '—' },
    { key: 'sent', header: 'Enviada', mobile: 'meta', cell: (r) => formatDate(r.created_at, fmt) },
    {
      key: 'expires',
      header: 'Vence',
      mobile: 'badge',
      cell: (r) => (Date.parse(r.expires_at) < now ? <Badge tone="warn">Vencida</Badge> : formatDate(r.expires_at, fmt)),
    },
    {
      key: 'actions',
      header: 'Acciones',
      align: 'right',
      mobile: 'meta',
      cell: (r) => (
        <IconButton label={`Revocar invitación de ${r.email}`} onClick={() => setToRevoke({ id: r.id, email: r.email })}>
          <X className="size-4" aria-hidden />
        </IconButton>
      ),
    },
  ];
  return (
    <Panel title="Invitaciones pendientes" description="Cada enlace sirve una sola vez, solo para ese email, y vence a los 7 días.">
      <DataTable
        caption="Invitaciones pendientes"
        rows={list.data}
        columns={columns}
        rowKey={(r) => r.id}
        loading={list.isPending}
        error={list.isError ? errorMessage(list.error) : null}
        onRetry={() => void list.refetch()}
        empty={<EmptyState title="No hay invitaciones pendientes" />}
      />
      <ConfirmDialog
        open={toRevoke !== null}
        onClose={() => setToRevoke(null)}
        onConfirm={() => (toRevoke ? revoke.mutateAsync(toRevoke.id) : undefined)}
        title="Revocar invitación"
        description={`El enlace enviado a ${toRevoke?.email ?? ''} deja de funcionar.`}
        confirmLabel="Revocar"
      />
    </Panel>
  );
}

/* ---------------------------- Rol y sucursales ----------------------------- */

function RoleSelect({ value, onChange, id, disabled }: { value: string; onChange: (v: string) => void; id?: string; disabled?: boolean }) {
  const { permissions } = useOrg();
  const roles = useRoles();
  const rolePerms = useRolePermissions();
  return (
    <Select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>
        Elegí un rol
      </option>
      {roles.data?.map((r) => {
        const blocked = exceedsMine(rolePerms.data?.get(r.id), permissions);
        return (
          <option key={r.id} value={r.id} disabled={blocked && r.id !== value}>
            {r.name}
            {blocked ? ' (incluye permisos que no tenés)' : ''}
          </option>
        );
      })}
    </Select>
  );
}

function BranchAccess({
  all,
  ids,
  onChange,
}: {
  all: boolean;
  ids: string[];
  onChange: (next: { all: boolean; ids: string[] }) => void;
}) {
  const branches = useBranches();
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-medium text-graphite">Sucursales</legend>
      <Checkbox
        checked={all}
        onChange={(e) => onChange({ all: e.target.checked, ids })}
        label="Todas las sucursales"
        description="Incluye las que se creen más adelante."
      />
      {!all && (
        <div className="ml-6 grid gap-1.5 sm:grid-cols-2">
          {branches.data?.map((b) => (
            <Checkbox
              key={b.id}
              checked={ids.includes(b.id)}
              onChange={(e) => onChange({ all, ids: e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id) })}
              label={b.name}
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}

function MemberDialog({ member, isSelf, onClose }: { member: Member; isSelf: boolean; onClose: () => void }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [roleId, setRoleId] = useState(member.role_id);
  const [status, setStatus] = useState<Enums<'member_status'>>(member.status);
  const [jobTitle, setJobTitle] = useState(member.job_title ?? '');
  const [access, setAccess] = useState({ all: member.all_branches, ids: member.branch_ids ?? [] });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!access.all && access.ids.length === 0) return setError('Elegí al menos una sucursal o habilitá todas.');
    setSaving(true);
    const { error: err } = await supabase.rpc('update_member', {
      p_member_id: member.member_id,
      p_role_id: roleId,
      p_status: status,
      p_all_branches: access.all,
      p_branch_ids: access.all ? [] : access.ids,
      p_job_title: jobTitle,
    });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    toast.success(status === 'suspended' && member.status === 'active' ? 'Usuario suspendido.' : 'Usuario actualizado.');
    await Promise.all([qc.invalidateQueries({ queryKey: ['members', orgId] }), qc.invalidateQueries({ queryKey: ['member-names', orgId] })]);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Editar a ${member.full_name || member.email}`}
      description={member.email}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="member-form" loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="member-form" onSubmit={submit} noValidate className="space-y-4">
        {isSelf && <Callout>No podés cambiar tu propio rol ni suspenderte. Pedíselo a otro administrador.</Callout>}
        <FormGrid>
          <Field label="Rol" required>
            {(fp) => <RoleSelect id={fp.id} value={roleId} onChange={setRoleId} disabled={isSelf} />}
          </Field>
          <Field label="Puesto" hint="Opcional. Ej.: Encargado de turno.">
            {(fp) => <Input {...fp} maxLength={80} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />}
          </Field>
        </FormGrid>
        <fieldset disabled={isSelf}>
          <legend className="text-[13px] font-medium text-graphite">Estado</legend>
          <div className="mt-2 flex gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="member-status" className="size-4 accent-wine" checked={status === 'active'} onChange={() => setStatus('active')} />
              Activo
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="member-status" className="size-4 accent-wine" checked={status === 'suspended'} onChange={() => setStatus('suspended')} />
              Suspendido
            </label>
          </div>
          {status === 'suspended' && member.status === 'active' && (
            <p className="mt-2 text-xs text-zinc-600">Pierde el acceso a esta organización de inmediato. Sus registros y su historial se conservan.</p>
          )}
        </fieldset>
        <BranchAccess all={access.all} ids={access.ids} onChange={setAccess} />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/* -------------------------------- Invitar ---------------------------------- */

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { orgId, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [access, setAccess] = useState<{ all: boolean; ids: string[] }>({ all: true, ids: [] });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ id: string; token: string; expires: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const link = result ? `${window.location.origin}/invitacion/${result.token}` : '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Ingresá un email válido.');
    if (!roleId) return setError('Elegí un rol.');
    if (!access.all && access.ids.length === 0) return setError('Elegí al menos una sucursal o habilitá todas.');
    setSaving(true);
    const { data, error: err } = await supabase.rpc('create_invitation', {
      p_organization_id: orgId,
      p_email: email.trim(),
      p_role_id: roleId,
      p_all_branches: access.all,
      p_branch_ids: access.all ? [] : access.ids,
    });
    setSaving(false);
    if (err || !data?.[0]) return setError(errorMessage(err ?? new Error('No se pudo crear la invitación.')));
    setResult({ id: data[0].invitation_id, token: data[0].token, expires: data[0].expires_at, email: email.trim().toLowerCase() });
    await qc.invalidateQueries({ queryKey: ['invitations', orgId] });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      toast.error('No se pudo copiar. Seleccioná el enlace y copialo manualmente.');
    }
  };

  const sendEmail = async () => {
    if (!result) return;
    setSending(true);
    const { error: err } = await supabase.functions.invoke('send-invitation', { body: { invitation_id: result.id, token: result.token } });
    setSending(false);
    if (err) return toast.error('No se pudo enviar el email. Copiá el enlace y compartilo por otro medio.');
    setSent(true);
    toast.success(`Invitación enviada a ${result.email}.`);
  };

  if (result) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="Invitación creada"
        description={`Para ${result.email}. Vence el ${formatDate(result.expires, fmt)}.`}
        footer={<Button onClick={onClose}>Listo</Button>}
      >
        <div className="space-y-4">
          <Field label="Enlace de invitación" hint="Compartilo por un canal confiable. Solo funciona al iniciar sesión con ese email y se usa una vez.">
            {(fp) => <Input {...fp} readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} onClick={copy}>
              {copied ? 'Copiado' : 'Copiar enlace'}
            </Button>
            {env.inviteEmails && (
              <Button variant="secondary" icon={<Mail className="size-4" aria-hidden />} loading={sending} disabled={sent} onClick={sendEmail}>
                {sent ? 'Email enviado' : 'Enviar por email'}
              </Button>
            )}
          </div>
          <p role="status" className="sr-only">
            {copied ? 'Enlace copiado.' : ''}
          </p>
          <Callout tone="warn">Por seguridad, el enlace no se vuelve a mostrar. Si se pierde, revocá la invitación y creá otra.</Callout>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Invitar usuario"
      description="La persona crea su cuenta (o ingresa con la que tiene) usando el mismo email."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="invite-form" loading={saving}>
            Crear invitación
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid>
          <Field label="Email" required>
            {(fp) => <Input {...fp} type="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field label="Rol" required>
            {(fp) => <RoleSelect id={fp.id} value={roleId} onChange={setRoleId} />}
          </Field>
        </FormGrid>
        <BranchAccess all={access.all} ids={access.ids} onChange={setAccess} />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
