import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  UserRound,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { ModuleKey, Permission } from './permissions';

export interface NavChild {
  label: string;
  to: string;
  permission?: Permission;
  end?: boolean;
}

export interface NavItem {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
  /** Alcanza con tener uno de estos permisos para ver el ítem. */
  anyOf: Permission[];
  module?: ModuleKey;
  children?: NavChild[];
}

export const NAVIGATION: NavItem[] = [
  { key: 'dashboard', label: 'Panel', to: '/panel', icon: LayoutDashboard, anyOf: ['dashboard.view'], module: 'dashboard' },
  {
    key: 'products',
    label: 'Productos',
    to: '/productos',
    icon: Package,
    anyOf: ['products.read'],
    module: 'products',
    children: [
      { label: 'Listado', to: '/productos', end: true },
      { label: 'Categorías, marcas y unidades', to: '/productos/catalogo' },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventario',
    to: '/inventario',
    icon: Boxes,
    anyOf: ['inventory.read'],
    module: 'inventory',
    children: [
      { label: 'Stock', to: '/inventario', end: true },
      { label: 'Movimientos', to: '/inventario/movimientos' },
      { label: 'Transferencias', to: '/inventario/transferencias' },
      { label: 'Inventarios físicos', to: '/inventario/conteos' },
      { label: 'Lotes y vencimientos', to: '/inventario/lotes' },
    ],
  },
  { key: 'warehouses', label: 'Depósitos', to: '/depositos', icon: Warehouse, anyOf: ['inventory.read', 'warehouses.manage'], module: 'warehouses' },
  {
    key: 'purchases',
    label: 'Compras',
    to: '/compras/ordenes',
    icon: Truck,
    anyOf: ['purchases.read', 'suppliers.read'],
    module: 'purchases',
    children: [
      { label: 'Órdenes de compra', to: '/compras/ordenes', permission: 'purchases.read' },
      { label: 'Proveedores', to: '/compras/proveedores', permission: 'suppliers.read' },
      { label: 'Reposición sugerida', to: '/compras/reposicion', permission: 'purchases.read' },
    ],
  },
  { key: 'sales', label: 'Ventas', to: '/ventas/pedidos', icon: ShoppingCart, anyOf: ['sales.read'], module: 'sales' },
  { key: 'crm', label: 'Clientes', to: '/clientes', icon: UserRound, anyOf: ['customers.read'], module: 'crm' },
  { key: 'finance', label: 'Finanzas', to: '/finanzas', icon: Wallet, anyOf: ['finance.read'], module: 'finance' },
  { key: 'reports', label: 'Reportes', to: '/reportes', icon: BarChart3, anyOf: ['reports.read'], module: 'reports' },
  { key: 'users', label: 'Usuarios', to: '/usuarios', icon: Users, anyOf: ['users.read'] },
  {
    key: 'settings',
    label: 'Configuración',
    to: '/configuracion',
    icon: Settings,
    anyOf: ['settings.manage', 'audit.read', 'privacy.manage'],
    children: [
      { label: 'Organización', to: '/configuracion', permission: 'settings.manage', end: true },
      { label: 'Auditoría', to: '/configuracion/auditoria', permission: 'audit.read' },
      { label: 'Datos personales', to: '/configuracion/privacidad', permission: 'privacy.manage' },
    ],
  },
];

/** Accesos de la barra inferior en móvil (los 4 más usados según permisos). */
export const MOBILE_PRIMARY = ['dashboard', 'inventory', 'sales', 'products', 'purchases', 'crm'];

export function visibleNavigation(
  can: (p: Permission) => boolean,
  moduleEnabled: (m: ModuleKey) => boolean,
): NavItem[] {
  return NAVIGATION.filter((item) => item.anyOf.some(can) && (!item.module || moduleEnabled(item.module))).map((item) => ({
    ...item,
    children: item.children?.filter((c) => !c.permission || can(c.permission)),
  }));
}

/** Prefijo de la sección ("/compras" para "/compras/ordenes"). */
export function sectionOf(item: Pick<NavItem, 'to'>): string {
  return `/${item.to.split('/')[1] ?? ''}`;
}
