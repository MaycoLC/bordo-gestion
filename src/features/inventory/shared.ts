import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { ilikePattern } from '@/lib/utils';

export const TRANSFER_SELECT =
  '*, from:warehouses!stock_transfers_organization_id_from_warehouse_id_fkey(name), to:warehouses!stock_transfers_organization_id_to_warehouse_id_fkey(name), stock_transfer_items(count)';

export const VARIANT_EMBED = 'product_variants(id, sku, name, is_default, product_id, products(name, unit_id, units_of_measure(code)))';

interface VariantLike {
  name: string;
  is_default: boolean;
  products: { name: string } | null;
}

export function variantLabel(v: VariantLike | null | undefined): string {
  if (!v) return '—';
  const product = v.products?.name ?? '';
  return v.is_default ? product : `${product} · ${v.name}`;
}

/** Ids de variantes que coinciden con un texto (nombre, SKU o código de barras). */
export async function matchingVariantIds(orgId: string, term: string, limit = 300): Promise<string[]> {
  const pattern = ilikePattern(term);
  const code = term.trim().replace(/[",()\\*%]/g, '');
  const [byCode, byName] = await Promise.all([
    supabase.from('product_variants').select('id').eq('organization_id', orgId).or(`sku.ilike.${pattern},barcode.eq."${code}"`).limit(limit),
    supabase.from('product_variants').select('id, products!inner(name)').eq('organization_id', orgId).ilike('products.name', pattern).limit(limit),
  ]);
  return [...new Set([...unwrap(byCode).map((v) => v.id), ...unwrap(byName).map((v) => v.id)])];
}

/** Ids de variantes de un producto. */
export async function productVariantIds(productId: string): Promise<string[]> {
  return unwrap(await supabase.from('product_variants').select('id').eq('product_id', productId)).map((v) => v.id);
}

/** Enlace al documento que originó un movimiento (si tiene pantalla propia). */
export function referenceLink(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === 'sales_order') return `/ventas/pedidos/${id}`;
  if (type === 'stock_transfer') return `/inventario/transferencias/${id}`;
  if (type === 'stock_count') return `/inventario/conteos/${id}`;
  return null;
}
