import { Link } from 'react-router';
import { FlaskConical } from 'lucide-react';
import { useOrg } from '@/features/org/OrgProvider';

/** Aviso permanente: los datos de una organización demo son ficticios. */
export function DemoBanner() {
  const { org, can } = useOrg();
  if (!org?.is_demo) return null;
  return (
    <div role="note" className="no-print border-b border-amber-200 bg-warn-bg px-4 py-2 text-[13px] text-warn md:px-6 lg:px-8">
      <p className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-2 gap-y-1">
        <FlaskConical className="size-4 shrink-0" aria-hidden />
        <span className="font-semibold">Organización de demostración.</span>
        <span>Todos los productos, clientes, proveedores y movimientos son ficticios.</span>
        {can('settings.manage') && (
          <Link to="/configuracion#demo" className="font-medium underline underline-offset-2">
            Eliminar la demostración
          </Link>
        )}
      </p>
    </div>
  );
}
