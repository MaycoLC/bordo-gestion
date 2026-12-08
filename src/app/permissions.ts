/** Claves de permiso: deben coincidir con public.permissions (migración 0200). */
export const PERMISSIONS = [
  'dashboard.view',
  'products.read',
  'products.write',
  'products.delete',
  'inventory.read',
  'inventory.move',
  'inventory.adjust',
  'inventory.transfer',
  'inventory.count',
  'warehouses.manage',
  'suppliers.read',
  'suppliers.write',
  'purchases.read',
  'purchases.write',
  'purchases.approve',
  'purchases.receive',
  'customers.read',
  'customers.write',
  'sales.read',
  'sales.write',
  'sales.return',
  'finance.read',
  'finance.write',
  'reports.read',
  'reports.export',
  'users.read',
  'users.manage',
  'settings.manage',
  'audit.read',
  'privacy.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const MODULES = ['dashboard', 'products', 'inventory', 'warehouses', 'purchases', 'sales', 'crm', 'finance', 'reports'] as const;
export type ModuleKey = (typeof MODULES)[number];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: 'Panel principal',
  products: 'Productos',
  inventory: 'Inventario',
  warehouses: 'Depósitos y sucursales',
  purchases: 'Compras y proveedores',
  sales: 'Ventas y pedidos',
  crm: 'Clientes (CRM)',
  finance: 'Finanzas y costos',
  reports: 'Reportes',
};
