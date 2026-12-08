import { useOrg } from '@/features/org/OrgProvider';
import { formatDateTime } from '@/lib/format';

/**
 * Encabezado que solo aparece al imprimir documentos internos (remitos,
 * pedidos, órdenes). Aclara que no es un comprobante fiscal.
 */
export function PrintHeader({ title, number }: { title: string; number?: string | null }) {
  const { org, fmt } = useOrg();
  return (
    <div className="print-only mb-6 border-b border-ink pb-3">
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-lg font-semibold">{org?.name}</p>
          <p className="text-xs">Documento interno — no válido como factura ni comprobante fiscal.</p>
        </div>
        <div className="text-right">
          <p className="text-base font-semibold">{title}</p>
          {number && <p className="text-sm">N.º {number}</p>}
          <p className="text-xs">Impreso: {formatDateTime(new Date(), fmt)}</p>
        </div>
      </div>
    </div>
  );
}
