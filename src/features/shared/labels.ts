import type { Enums } from '@/types/database';
import type { Tone } from '@/components/ui/feedback';

type Labeled = { label: string; tone: Tone };

export const MOVEMENT_TYPES: Record<Enums<'movement_type'>, { label: string; direction: 'in' | 'out' | 'both' }> = {
  initial: { label: 'Stock inicial', direction: 'in' },
  manual_in: { label: 'Entrada manual', direction: 'in' },
  manual_out: { label: 'Salida manual', direction: 'out' },
  adjustment_in: { label: 'Ajuste positivo', direction: 'in' },
  adjustment_out: { label: 'Ajuste negativo', direction: 'out' },
  loss: { label: 'Pérdida o rotura', direction: 'out' },
  purchase_receipt: { label: 'Recepción de compra', direction: 'in' },
  supplier_return: { label: 'Devolución a proveedor', direction: 'out' },
  sale_shipment: { label: 'Entrega de venta', direction: 'out' },
  customer_return: { label: 'Devolución de cliente', direction: 'in' },
  transfer_out: { label: 'Transferencia enviada', direction: 'out' },
  transfer_in: { label: 'Transferencia recibida', direction: 'in' },
  count_adjustment: { label: 'Ajuste por inventario físico', direction: 'both' },
};

export const PURCHASE_STATUS: Record<Enums<'purchase_order_status'>, Labeled> = {
  quote_requested: { label: 'Cotización solicitada', tone: 'neutral' },
  draft: { label: 'Borrador', tone: 'neutral' },
  ordered: { label: 'Emitida', tone: 'wine' },
  partially_received: { label: 'Recibida parcial', tone: 'warn' },
  received: { label: 'Recibida', tone: 'ok' },
  cancelled: { label: 'Cancelada', tone: 'danger' },
};

export const SALES_STATUS: Record<Enums<'sales_order_status'>, Labeled> = {
  quote: { label: 'Presupuesto', tone: 'neutral' },
  confirmed: { label: 'Confirmado', tone: 'wine' },
  partially_shipped: { label: 'Entregado parcial', tone: 'warn' },
  shipped: { label: 'Entregado', tone: 'ok' },
  cancelled: { label: 'Cancelado', tone: 'danger' },
};

export const TRANSFER_STATUS: Record<Enums<'transfer_status'>, Labeled> = {
  pending: { label: 'Pendiente', tone: 'neutral' },
  in_transit: { label: 'En tránsito', tone: 'warn' },
  received: { label: 'Recibida', tone: 'ok' },
  cancelled: { label: 'Cancelada', tone: 'danger' },
};

export const COUNT_STATUS: Record<Enums<'stock_count_status'>, Labeled> = {
  draft: { label: 'En curso', tone: 'warn' },
  posted: { label: 'Aplicado', tone: 'ok' },
  cancelled: { label: 'Cancelado', tone: 'danger' },
};

export const PRODUCT_STATUS: Record<Enums<'product_status'>, Labeled> = {
  active: { label: 'Activo', tone: 'ok' },
  inactive: { label: 'Inactivo', tone: 'neutral' },
  discontinued: { label: 'Discontinuado', tone: 'danger' },
};

export const CUSTOMER_STATUS: Record<Enums<'customer_status'>, Labeled> = {
  lead: { label: 'Potencial', tone: 'wine' },
  active: { label: 'Activo', tone: 'ok' },
  inactive: { label: 'Inactivo', tone: 'neutral' },
};

export const INTERACTION_KIND: Record<Enums<'interaction_kind'>, string> = {
  note: 'Nota',
  call: 'Llamada',
  meeting: 'Reunión',
  email: 'Email',
  task: 'Tarea',
};

export const DSR_TYPE: Record<Enums<'dsr_type'>, string> = {
  access: 'Acceso',
  rectification: 'Rectificación',
  update: 'Actualización',
  deletion: 'Supresión',
  confidentiality: 'Confidencialidad',
};

export const DSR_STATUS: Record<Enums<'dsr_status'>, Labeled> = {
  received: { label: 'Recibida', tone: 'neutral' },
  in_progress: { label: 'En curso', tone: 'warn' },
  completed: { label: 'Resuelta', tone: 'ok' },
  rejected: { label: 'Rechazada', tone: 'danger' },
};

export const SUBJECT_TYPES: Record<string, string> = {
  customer: 'Cliente',
  supplier_contact: 'Contacto de proveedor',
  employee: 'Empleado',
  user: 'Usuario del sistema',
  other: 'Otro',
};
