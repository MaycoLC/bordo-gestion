import { describe, expect, it } from 'vitest';
import type { UIMatch } from 'react-router';
import { visibleNavigation } from './navigation';
import { crumbsOf, isRouteDenied } from './route-handle';
import type { ModuleKey, Permission } from './permissions';

const canFrom = (perms: Permission[]) => (p: Permission) => perms.includes(p);
const allModules = () => true;

const SELLER: Permission[] = ['dashboard.view', 'products.read', 'inventory.read', 'customers.read', 'customers.write', 'sales.read', 'sales.write', 'sales.return'];

describe('menú según permisos y módulos', () => {
  it('un vendedor no ve compras, finanzas, usuarios ni configuración', () => {
    const keys = visibleNavigation(canFrom(SELLER), allModules).map((i) => i.key);
    expect(keys).toEqual(['dashboard', 'products', 'inventory', 'warehouses', 'sales', 'crm']);
  });

  it('un módulo deshabilitado desaparece aunque haya permiso', () => {
    const keys = visibleNavigation(canFrom(SELLER), (m: ModuleKey) => m !== 'crm').map((i) => i.key);
    expect(keys).not.toContain('crm');
  });

  it('los subítems se filtran por su propio permiso', () => {
    const buyerOnlySuppliers = visibleNavigation(canFrom(['suppliers.read']), allModules);
    const purchases = buyerOnlySuppliers.find((i) => i.key === 'purchases');
    expect(purchases?.children?.map((c) => c.label)).toEqual(['Proveedores']);

    const auditor = visibleNavigation(canFrom(['audit.read']), allModules).find((i) => i.key === 'settings');
    expect(auditor?.children?.map((c) => c.to)).toEqual(['/configuracion/auditoria']);
  });

  it('sin permisos no hay ítems', () => {
    expect(visibleNavigation(() => false, allModules)).toEqual([]);
  });
});

const match = (pathname: string, handle: object, params: Record<string, string> = {}) =>
  ({ id: pathname, pathname, params, data: undefined, loaderData: undefined, handle }) as unknown as UIMatch;

describe('acceso a rutas (UX; la base es la que autoriza)', () => {
  const chain = [
    match('/', { crumb: 'Inicio' }),
    match('/compras', { crumb: 'Compras', anyOf: ['purchases.read', 'suppliers.read'], module: 'purchases' }),
    match('/compras/ordenes', { crumb: 'Órdenes de compra', anyOf: ['purchases.read'] }),
    match('/compras/ordenes/nueva', { crumb: 'Nueva orden', anyOf: ['purchases.write'] }),
  ];

  it('se evalúa cada nivel de la ruta', () => {
    expect(isRouteDenied(chain, canFrom(['purchases.read', 'purchases.write']), allModules)).toBe(false);
    expect(isRouteDenied(chain, canFrom(['purchases.read']), allModules)).toBe(true);
    expect(isRouteDenied(chain, canFrom(['suppliers.read', 'purchases.write']), allModules)).toBe(true);
  });

  it('el módulo deshabilitado bloquea la ruta', () => {
    expect(isRouteDenied(chain, canFrom(['purchases.read', 'purchases.write']), (m) => m !== 'purchases')).toBe(true);
  });

  it('arma las migas de pan sin duplicar el índice', () => {
    const crumbs = crumbsOf([...chain.slice(0, 3), match('/compras/ordenes/', { crumb: 'Órdenes de compra' })]);
    expect(crumbs.map((c) => c.to)).toEqual(['/', '/compras', '/compras/ordenes']);
  });
});
