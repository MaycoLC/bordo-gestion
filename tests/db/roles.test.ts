/**
 * Roles y permisos: edición atómica por RPC y sin escalada de privilegios.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, type Session, type TestDb } from './harness';
import { addMember, createOrg, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;
let hr: Session; // rol propio con users.read + users.manage solamente
let hrRoleId: string;

const roleId = async (k: string) =>
  (await org.adminSession.one<{ id: string }>('select id from public.roles where organization_id = $1 and key = $2', [org.orgId, k])).id;

const memberId = async (email: string) =>
  (
    await org.adminSession.one<{ member_id: string }>('select member_id from public.get_organization_members($1) where email = $2', [
      org.orgId,
      email,
    ])
  ).member_id;

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'admin@roles.test', 'Roles SA');
  const role = await org.adminSession.rpc<{ id: string; key: string }>('save_role', {
    p_organization_id: org.orgId,
    p_name: 'Recursos humanos',
    p_description: 'Gestiona usuarios',
    p_permissions: ['users.read', 'users.manage', 'dashboard.view'],
  });
  hrRoleId = role.id;
  expect(role.key).toMatch(/^recursos_humanos_[a-f0-9]{6}$/);
  const hrMember = await addMember(t, org, 'rrhh@roles.test', role.key);
  hr = hrMember.session;
  await addMember(t, org, 'vende@roles.test', 'seller');
});
afterAll(() => t?.close());

describe('roles', () => {
  it('crea y edita un rol con sus permisos en una sola operación', async () => {
    const created = await org.adminSession.rpc<{ id: string }>('save_role', {
      p_organization_id: org.orgId,
      p_name: 'Caja',
      p_description: null,
      p_permissions: ['finance.read', 'finance.write', 'finance.read'],
    });
    const perms = async () =>
      (await t.admin.query<{ permission_key: string }>('select permission_key from public.role_permissions where role_id = $1 order by 1', [created.id])).map(
        (r) => r.permission_key,
      );
    expect(await perms()).toEqual(['finance.read', 'finance.write']);

    await org.adminSession.rpc('save_role', {
      p_organization_id: org.orgId,
      p_name: 'Caja y reportes',
      p_description: 'Cobros',
      p_permissions: ['finance.read', 'reports.read'],
      p_role_id: created.id,
    });
    expect(await perms()).toEqual(['finance.read', 'reports.read']);

    // Un permiso inexistente aborta todo: ni el nombre ni los permisos cambian.
    const msg = await errorOf(
      org.adminSession.rpc('save_role', {
        p_organization_id: org.orgId,
        p_name: 'Otro nombre',
        p_description: null,
        p_permissions: ['finance.read', 'inventado.total'],
        p_role_id: created.id,
      }),
    );
    expect(msg).toMatch(/desconocido/);
    const row = await t.admin.one<{ name: string }>('select name from public.roles where id = $1', [created.id]);
    expect(row.name).toBe('Caja y reportes');
    expect(await perms()).toEqual(['finance.read', 'reports.read']);
  });

  it('no permite escribir las tablas de roles directamente', async () => {
    const msg = await errorOf(
      org.adminSession.query('insert into public.role_permissions (organization_id, role_id, permission_key) values ($1, $2, $3)', [
        org.orgId,
        hrRoleId,
        'settings.manage',
      ]),
    );
    expect(msg).toMatch(/permission denied/);
    expect(await errorOf(org.adminSession.query(`update public.roles set name = 'X' where id = $1`, [hrRoleId]))).toMatch(/permission denied/);
  });

  it('el rol Administrador no se puede editar ni eliminar', async () => {
    const admin = await roleId('admin');
    expect(
      await errorOf(
        org.adminSession.rpc('save_role', { p_organization_id: org.orgId, p_name: 'Admin', p_description: null, p_permissions: [], p_role_id: admin }),
      ),
    ).toMatch(/Administrador/);
    expect(await errorOf(org.adminSession.rpc('delete_role', { p_role_id: admin }))).toMatch(/sistema/);
  });

  it('nadie puede otorgarse ni otorgar permisos que no tiene', async () => {
    // Se intenta sumar settings.manage a su propio rol.
    expect(
      await errorOf(
        hr.rpc('save_role', {
          p_organization_id: org.orgId,
          p_name: 'Recursos humanos',
          p_description: null,
          p_permissions: ['users.read', 'users.manage', 'settings.manage'],
          p_role_id: hrRoleId,
        }),
      ),
    ).toMatch(/no tenés/);
    // Ni crear un rol nuevo con más permisos.
    expect(
      await errorOf(hr.rpc('save_role', { p_organization_id: org.orgId, p_name: 'Atajo', p_description: null, p_permissions: ['finance.write'] })),
    ).toMatch(/no tenés/);
    // Ni invitar con el rol Administrador o Vendedor.
    expect(
      await errorOf(hr.rpc('create_invitation', { p_organization_id: org.orgId, p_email: 'nuevo@roles.test', p_role_id: await roleId('admin') })),
    ).toMatch(/no tenés/);
    expect(
      await errorOf(hr.rpc('create_invitation', { p_organization_id: org.orgId, p_email: 'nuevo@roles.test', p_role_id: await roleId('seller') })),
    ).toMatch(/no tenés/);
    // Sí puede crear e invitar con un rol dentro de sus permisos.
    const narrow = await hr.rpc<{ id: string }>('save_role', {
      p_organization_id: org.orgId,
      p_name: 'Solo panel',
      p_description: null,
      p_permissions: ['dashboard.view'],
    });
    const inv = await hr.query('select * from public.create_invitation($1, $2, $3)', [org.orgId, 'panel@roles.test', narrow.id]);
    expect(inv).toHaveLength(1);
  });

  it('no puede modificar a un usuario con más permisos ni asignarle un rol superior', async () => {
    const seller = await memberId('vende@roles.test');
    // El vendedor tiene permisos que RR. HH. no tiene: no puede suspenderlo.
    expect(
      await errorOf(
        hr.rpc('update_member', { p_member_id: seller, p_role_id: await roleId('seller'), p_status: 'suspended', p_all_branches: true }),
      ),
    ).toMatch(/no tenés/);
    // Ni puede tocar al administrador.
    const admin = await memberId('admin@roles.test');
    expect(
      await errorOf(hr.rpc('update_member', { p_member_id: admin, p_role_id: await roleId('admin'), p_status: 'suspended', p_all_branches: true })),
    ).toMatch(/no tenés/);
    // El administrador sí puede.
    await org.adminSession.rpc('update_member', { p_member_id: seller, p_role_id: await roleId('seller'), p_status: 'suspended', p_all_branches: true });
    const row = await t.admin.one<{ status: string }>('select status from public.organization_members where id = $1', [seller]);
    expect(row.status).toBe('suspended');
  });

  it('no elimina un rol con usuarios asignados', async () => {
    expect(await errorOf(org.adminSession.rpc('delete_role', { p_role_id: hrRoleId }))).toMatch(/usuarios con este rol/);
    const tmp = await org.adminSession.rpc<{ id: string }>('save_role', {
      p_organization_id: org.orgId,
      p_name: 'Temporal',
      p_description: null,
      p_permissions: ['dashboard.view'],
    });
    await org.adminSession.rpc('delete_role', { p_role_id: tmp.id });
    const rows = await t.admin.query('select 1 from public.roles where id = $1', [tmp.id]);
    expect(rows).toHaveLength(0);
  });
});
