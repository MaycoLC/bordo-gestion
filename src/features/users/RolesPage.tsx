import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { useUrlFilters } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { useRoles } from '@/features/shared/lookups';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import type { Tables } from '@/types/database';
import { exceedsMine, PERMISSION_MODULE_LABELS, useMembers, usePermissionCatalog, useRolePermissions, USERS_TABS } from './shared';

type Role = Tables<'roles'>;

export default function RolesPage() {
  const { can } = useOrg();
  const roles = useRoles();
  const members = useMembers();
  const rolePerms = useRolePermissions();
  const { values, setMany } = useUrlFilters(['rol'] as const);
  const [creating, setCreating] = useState(false);
  const canManage = can('users.manage');

  const selected = roles.data?.find((r) => r.id === values.rol) ?? roles.data?.[0];
  const memberCount = (roleId: string) => (members.data ?? []).filter((m) => m.role_id === roleId).length;

  return (
    <>
      <PageHeader
        title="Roles y permisos"
        description="Cada usuario tiene un rol. Los permisos se controlan en la base de datos: ocultar un botón no alcanza para dar o quitar acceso."
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              Nuevo rol
            </Button>
          )
        }
      />
      <TabNav label="Secciones de usuarios" items={USERS_TABS} />
      {roles.isPending || rolePerms.isPending ? (
        <LoadingBlock height="h-96" />
      ) : roles.isError || rolePerms.isError ? (
        <ErrorState
          message={errorMessage(roles.error ?? rolePerms.error)}
          onRetry={() => {
            void roles.refetch();
            void rolePerms.refetch();
          }}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <Panel title="Roles" bodyClassName="p-2">
            <ul className="space-y-0.5">
              {roles.data.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={selected?.id === r.id ? 'true' : undefined}
                    onClick={() => setMany({ rol: r.id })}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-[var(--radius-control)] px-3 py-2 text-left text-sm',
                      selected?.id === r.id ? 'bg-wine-50 font-medium text-ink' : 'text-zinc-700 hover:bg-zinc-100',
                    )}
                  >
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.name}</span>
                    {r.is_system && <Lock className="size-3.5 shrink-0 text-zinc-400" aria-label="Rol del sistema" />}
                    <span className="num shrink-0 text-xs text-zinc-500" aria-label={`${memberCount(r.id)} usuarios`}>
                      {memberCount(r.id)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          {selected ? (
            <RoleEditor
              key={selected.id}
              role={selected}
              granted={rolePerms.data.get(selected.id) ?? new Set()}
              members={memberCount(selected.id)}
              onDeleted={() => setMany({ rol: '' })}
            />
          ) : (
            <Panel>
              <EmptyState title="Elegí un rol" />
            </Panel>
          )}
        </div>
      )}
      {creating && (
        <NewRoleDialog
          roles={roles.data ?? []}
          rolePerms={rolePerms.data}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setMany({ rol: id });
          }}
        />
      )}
    </>
  );
}

function RoleEditor({ role, granted, members, onDeleted }: { role: Role; granted: Set<string>; members: number; onDeleted: () => void }) {
  const { orgId, can, permissions: mine } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const catalog = usePermissionCatalog();
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? '');
  const [selection, setSelection] = useState<Set<string>>(() => new Set(granted));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isAdmin = role.is_system && role.key === 'admin';
  const tooHigh = exceedsMine(granted, mine);
  const editable = can('users.manage') && !isAdmin && !tooHigh;
  const dirty =
    name.trim() !== role.name ||
    description.trim() !== (role.description ?? '') ||
    selection.size !== granted.size ||
    [...selection].some((p) => !granted.has(p));

  const groups = new Map<string, NonNullable<typeof catalog.data>>();
  for (const p of catalog.data ?? []) {
    if (!groups.has(p.module)) groups.set(p.module, []);
    groups.get(p.module)!.push(p);
  }

  const toggle = (key: string, on: boolean) =>
    setSelection((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ['roles', orgId] }), qc.invalidateQueries({ queryKey: ['role-permissions', orgId] })]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('El nombre debe tener al menos 2 caracteres.');
    setSaving(true);
    const { error: err } = await supabase.rpc('save_role', {
      p_organization_id: orgId,
      p_name: name.trim(),
      p_description: description.trim(),
      p_permissions: [...selection],
      p_role_id: role.id,
    });
    setSaving(false);
    if (err) return setError(errorMessage(err));
    toast.success('Rol actualizado. Los cambios aplican de inmediato a sus usuarios.');
    await invalidate();
  };

  return (
    <Panel
      title={role.name}
      description={role.is_system ? 'Rol del sistema' : 'Rol propio'}
      actions={
        editable &&
        !role.is_system && (
          <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setDeleting(true)}>
            Eliminar
          </Button>
        )
      }
      bodyClassName="p-4"
    >
      <form onSubmit={save} noValidate className="space-y-5">
        {isAdmin && (
          <Callout title="Rol protegido">
            El Administrador conserva siempre todos los permisos, para que la organización nunca quede sin quien la gestione.
          </Callout>
        )}
        {!isAdmin && tooHigh && can('users.manage') && (
          <Callout tone="warn">Este rol tiene permisos que vos no tenés, por eso no podés modificarlo.</Callout>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" required>
            {(fp) => <Input {...fp} maxLength={60} value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field label="Descripción">
            {(fp) => <Input {...fp} maxLength={300} value={description} disabled={!editable} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
        </div>
        <p className="text-sm text-zinc-600">
          {members === 0 ? 'Ningún usuario tiene este rol.' : members === 1 ? '1 usuario tiene este rol.' : `${members} usuarios tienen este rol.`}
        </p>

        {catalog.isPending ? (
          <LoadingBlock height="h-64" />
        ) : catalog.isError ? (
          <ErrorState message={errorMessage(catalog.error)} onRetry={() => void catalog.refetch()} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {[...groups].map(([module, perms]) => (
              <fieldset key={module} className="rounded-[var(--radius-panel)] border border-line p-3">
                <legend className="px-1 text-sm font-semibold">{PERMISSION_MODULE_LABELS[module] ?? module}</legend>
                <ul className="space-y-2">
                  {perms.map((p) => {
                    const lacking = !mine.has(p.key);
                    const id = `perm-${p.key}`;
                    return (
                      <li key={p.key} className="flex items-start gap-2.5">
                        <input
                          id={id}
                          type="checkbox"
                          className="mt-0.5 size-4 shrink-0 accent-wine"
                          checked={selection.has(p.key)}
                          disabled={!editable || lacking}
                          aria-describedby={`${id}-key`}
                          onChange={(e) => toggle(p.key, e.target.checked)}
                        />
                        <label htmlFor={id} className={cn('text-sm', (!editable || lacking) && 'text-zinc-500')}>
                          {p.description}
                          <span id={`${id}-key`} className="block font-mono text-[11px] text-zinc-500">
                            {p.key}
                            {editable && lacking ? ' · no lo tenés, no podés otorgarlo' : ''}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ))}
          </div>
        )}

        {editable && selection.has('users.manage') && !granted.has('users.manage') && (
          <Callout tone="warn" title="Permiso sensible">
            Quien tenga «Invitar, suspender y asignar roles» puede dar acceso a otras personas con permisos iguales o menores a los suyos.
          </Callout>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {editable && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              disabled={!dirty || saving}
              onClick={() => {
                setName(role.name);
                setDescription(role.description ?? '');
                setSelection(new Set(granted));
                setError(null);
              }}
            >
              Descartar cambios
            </Button>
            <Button type="submit" icon={<ShieldCheck className="size-4" aria-hidden />} loading={saving} disabled={!dirty}>
              Guardar rol
            </Button>
          </div>
        )}
      </form>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          unwrap(await supabase.rpc('delete_role', { p_role_id: role.id }));
          toast.success('Rol eliminado.');
          await invalidate();
          onDeleted();
        }}
        title={`Eliminar el rol ${role.name}`}
        description={
          members > 0
            ? `Hay ${members} usuario(s) con este rol: asignales otro rol antes de eliminarlo.`
            : 'Las invitaciones pendientes con este rol también se anulan.'
        }
        confirmLabel="Eliminar rol"
      />
    </Panel>
  );
}

function NewRoleDialog({
  roles,
  rolePerms,
  onClose,
  onCreated,
}: {
  roles: Role[];
  rolePerms: Map<string, Set<string>> | undefined;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { orgId, permissions: mine } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const source = copyFrom ? [...(rolePerms?.get(copyFrom) ?? [])] : [];
  const copied = source.filter((p) => mine.has(p));
  const dropped = source.length - copied.length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Ingresá un nombre de al menos 2 caracteres.');
    setSaving(true);
    const { data, error: err } = await supabase.rpc('save_role', {
      p_organization_id: orgId,
      p_name: name.trim(),
      p_description: description.trim(),
      p_permissions: copied,
    });
    setSaving(false);
    if (err || !data) return setError(errorMessage(err));
    toast.success('Rol creado. Ahora elegí sus permisos.');
    await Promise.all([qc.invalidateQueries({ queryKey: ['roles', orgId] }), qc.invalidateQueries({ queryKey: ['role-permissions', orgId] })]);
    onCreated(data.id);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Nuevo rol"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="role-form" loading={saving}>
            Crear rol
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Nombre" required>
          {(fp) => <Input {...fp} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Cajero" />}
        </Field>
        <Field label="Descripción">
          {(fp) => <Textarea {...fp} maxLength={300} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <Field label="Copiar permisos de" hint="Opcional. Después podés ajustarlos.">
          {(fp) => (
            <Select {...fp} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Empezar sin permisos</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {dropped > 0 && (
          <Callout tone="warn">
            {dropped === 1 ? 'Un permiso' : `${dropped} permisos`} de ese rol no se copian porque vos no los tenés.
          </Callout>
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
