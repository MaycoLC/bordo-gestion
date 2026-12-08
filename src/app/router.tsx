import type { ComponentType } from 'react';
import { Navigate, createBrowserRouter, type RouteObject } from 'react-router';
import { RootLayout, RouteError } from '@/components/shell/RootLayout';
import { AppShell, HomeRedirect } from '@/components/shell/AppShell';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { LoadingBlock } from '@/components/ui/feedback';
import type { RouteHandle } from './route-handle';

type Loader = () => Promise<{ default: ComponentType }>;

/** Carga diferida por ruta: cada pantalla es su propio chunk. */
const lazy = (load: Loader) => async () => ({ Component: (await load()).default });

function page(path: string, handle: RouteHandle, load: Loader, children?: RouteObject[]): RouteObject {
  if (!children) return { path, handle, lazy: lazy(load) };
  return { path, handle, children: [{ index: true, lazy: lazy(load) }, ...children] };
}

const P = {
  dashboard: () => import('@/features/dashboard/DashboardPage'),
  products: () => import('@/features/products/ProductsPage'),
  productForm: () => import('@/features/products/ProductFormPage'),
  productDetail: () => import('@/features/products/ProductDetailPage'),
  catalog: () => import('@/features/products/CatalogPage'),
  stock: () => import('@/features/inventory/StockPage'),
  movements: () => import('@/features/inventory/MovementsPage'),
  newMovement: () => import('@/features/inventory/NewMovementPage'),
  transfers: () => import('@/features/inventory/TransfersPage'),
  newTransfer: () => import('@/features/inventory/NewTransferPage'),
  transferDetail: () => import('@/features/inventory/TransferDetailPage'),
  counts: () => import('@/features/inventory/CountsPage'),
  countDetail: () => import('@/features/inventory/CountDetailPage'),
  lots: () => import('@/features/inventory/LotsPage'),
  warehouses: () => import('@/features/warehouses/WarehousesPage'),
  purchaseOrders: () => import('@/features/purchases/PurchaseOrdersPage'),
  purchaseOrderForm: () => import('@/features/purchases/PurchaseOrderFormPage'),
  purchaseOrderDetail: () => import('@/features/purchases/PurchaseOrderDetailPage'),
  suppliers: () => import('@/features/purchases/SuppliersPage'),
  supplierDetail: () => import('@/features/purchases/SupplierDetailPage'),
  reorder: () => import('@/features/purchases/ReorderPage'),
  salesOrders: () => import('@/features/sales/SalesOrdersPage'),
  salesOrderForm: () => import('@/features/sales/SalesOrderFormPage'),
  salesOrderDetail: () => import('@/features/sales/SalesOrderDetailPage'),
  customers: () => import('@/features/crm/CustomersPage'),
  customerDetail: () => import('@/features/crm/CustomerDetailPage'),
  finance: () => import('@/features/finance/FinancePage'),
  reports: () => import('@/features/reports/ReportsPage'),
  users: () => import('@/features/users/UsersPage'),
  roles: () => import('@/features/users/RolesPage'),
  notifications: () => import('@/features/notifications/NotificationsPage'),
  settings: () => import('@/features/settings/SettingsPage'),
  audit: () => import('@/features/settings/AuditPage'),
  privacy: () => import('@/features/settings/PrivacyRequestsPage'),
  account: () => import('@/features/account/AccountPage'),
  notFound: () => import('@/components/shell/NotFoundPage'),
};

const detail = { crumb: 'Detalle' } satisfies RouteHandle;

const appRoutes: RouteObject[] = [
  { index: true, element: <HomeRedirect /> },
  page('panel', { crumb: 'Panel', anyOf: ['dashboard.view'], module: 'dashboard' }, P.dashboard),
  page('productos', { crumb: 'Productos', anyOf: ['products.read'], module: 'products' }, P.products, [
    page('nuevo', { crumb: 'Nuevo producto', anyOf: ['products.write'] }, P.productForm),
    page('catalogo', { crumb: 'Categorías, marcas y unidades' }, P.catalog),
    page(':productId', detail, P.productDetail, [
      page('editar', { crumb: 'Editar', anyOf: ['products.write'] }, P.productForm),
    ]),
  ]),
  page('inventario', { crumb: 'Inventario', anyOf: ['inventory.read'], module: 'inventory' }, P.stock, [
    page('movimientos', { crumb: 'Movimientos' }, P.movements, [
      page('nuevo', { crumb: 'Registrar movimiento', anyOf: ['inventory.move', 'inventory.adjust'] }, P.newMovement),
    ]),
    page('transferencias', { crumb: 'Transferencias' }, P.transfers, [
      page('nueva', { crumb: 'Nueva transferencia', anyOf: ['inventory.transfer'] }, P.newTransfer),
      page(':transferId', detail, P.transferDetail),
    ]),
    page('conteos', { crumb: 'Inventarios físicos' }, P.counts, [page(':countId', detail, P.countDetail)]),
    page('lotes', { crumb: 'Lotes y vencimientos' }, P.lots),
  ]),
  page('depositos', { crumb: 'Depósitos y sucursales', anyOf: ['inventory.read', 'warehouses.manage'], module: 'warehouses' }, P.warehouses),
  {
    path: 'compras',
    handle: { crumb: 'Compras', anyOf: ['purchases.read', 'suppliers.read'], module: 'purchases' } satisfies RouteHandle,
    children: [
      { index: true, element: <Navigate to="ordenes" replace /> },
      page('ordenes', { crumb: 'Órdenes de compra', anyOf: ['purchases.read'] }, P.purchaseOrders, [
        page('nueva', { crumb: 'Nueva orden', anyOf: ['purchases.write'] }, P.purchaseOrderForm),
        page(':orderId', detail, P.purchaseOrderDetail, [
          page('editar', { crumb: 'Editar', anyOf: ['purchases.write'] }, P.purchaseOrderForm),
        ]),
      ]),
      page('proveedores', { crumb: 'Proveedores', anyOf: ['suppliers.read'] }, P.suppliers, [
        page(':supplierId', detail, P.supplierDetail),
      ]),
      page('reposicion', { crumb: 'Reposición sugerida', anyOf: ['purchases.read'] }, P.reorder),
    ],
  },
  {
    path: 'ventas',
    handle: { crumb: 'Ventas', anyOf: ['sales.read'], module: 'sales' } satisfies RouteHandle,
    children: [
      { index: true, element: <Navigate to="pedidos" replace /> },
      page('pedidos', { crumb: 'Pedidos y presupuestos' }, P.salesOrders, [
        page('nuevo', { crumb: 'Nuevo', anyOf: ['sales.write'] }, P.salesOrderForm),
        page(':orderId', detail, P.salesOrderDetail, [
          page('editar', { crumb: 'Editar', anyOf: ['sales.write'] }, P.salesOrderForm),
        ]),
      ]),
    ],
  },
  page('clientes', { crumb: 'Clientes', anyOf: ['customers.read'], module: 'crm' }, P.customers, [
    page(':customerId', detail, P.customerDetail),
  ]),
  page('finanzas', { crumb: 'Finanzas', anyOf: ['finance.read'], module: 'finance' }, P.finance),
  page('reportes', { crumb: 'Reportes', anyOf: ['reports.read'], module: 'reports' }, P.reports),
  page('usuarios', { crumb: 'Usuarios', anyOf: ['users.read'] }, P.users, [page('roles', { crumb: 'Roles y permisos' }, P.roles)]),
  page('notificaciones', { crumb: 'Notificaciones' }, P.notifications),
  page('configuracion', { crumb: 'Configuración', anyOf: ['settings.manage', 'audit.read', 'privacy.manage'] }, P.settings, [
    page('auditoria', { crumb: 'Auditoría', anyOf: ['audit.read'] }, P.audit),
    page('privacidad', { crumb: 'Datos personales', anyOf: ['privacy.manage'] }, P.privacy),
  ]),
  page('mi-cuenta', { crumb: 'Mi cuenta' }, P.account),
  page('*', { crumb: 'Página no encontrada' }, P.notFound),
];

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    // Mientras se descarga el código de la primera pantalla.
    hydrateFallbackElement: <LoadingBlock label="Cargando…" height="min-h-dvh" />,
    children: [
      page('/ingresar', {}, () => import('@/features/auth/LoginPage')),
      page('/registro', {}, () => import('@/features/auth/SignupPage')),
      page('/recuperar', {}, () => import('@/features/auth/ForgotPasswordPage')),
      page('/restablecer', {}, () => import('@/features/auth/ResetPasswordPage')),
      page('/invitacion/:token', {}, () => import('@/features/auth/InvitationPage')),
      page('/legal/:doc', {}, () => import('@/features/legal/LegalPage')),
      {
        element: <RequireAuth />,
        children: [
          page('/bienvenida', {}, () => import('@/features/org/OnboardingPage')),
          { path: '/', element: <AppShell />, handle: { crumb: 'Inicio' } satisfies RouteHandle, children: appRoutes },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
