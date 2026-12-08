import type { Permission } from '@/app/permissions';

export const SETTINGS_TABS: Array<{ to: string; label: string; end?: boolean; needs: Permission }> = [
  { to: '/configuracion', label: 'General', end: true, needs: 'settings.manage' },
  { to: '/configuracion/auditoria', label: 'Auditoría', needs: 'audit.read' },
  { to: '/configuracion/privacidad', label: 'Datos personales', needs: 'privacy.manage' },
];

export const ENTITY_LABELS: Record<string, string> = {
  organizations: 'Organización',
  organization_settings: 'Configuración',
  roles: 'Rol',
  role_permissions: 'Permisos de rol',
  organization_members: 'Usuario',
  invitations: 'Invitación',
  branches: 'Sucursal',
  warehouses: 'Depósito',
  products: 'Producto',
  product_variants: 'Variante',
  stock_transfers: 'Transferencia',
  stock_counts: 'Inventario físico',
  suppliers: 'Proveedor',
  purchase_orders: 'Orden de compra',
  customers: 'Cliente',
  customer: 'Cliente',
  sales_orders: 'Pedido de venta',
  sales_return: 'Devolución',
  finance_transactions: 'Movimiento de finanzas',
  data_subject_requests: 'Solicitud de datos personales',
};

export const ACTION_LABELS: Record<string, string> = {
  insert: 'Alta',
  update: 'Modificación',
  delete: 'Baja',
  rpc: 'Operación',
};
