import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState, Skeleton } from './feedback';
import { buttonClass } from './Button';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  className?: string;
  /** Rol en la vista de tarjetas (móvil). "hidden" no se muestra en móvil. */
  mobile?: 'title' | 'subtitle' | 'meta' | 'badge' | 'hidden';
}

interface DataTableProps<T> {
  caption: string;
  rows: T[] | undefined;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** Si se indica, la fila completa navega a ese destino (enlace real). */
  rowHref?: (row: T) => string;
  rowLabel?: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: ReactNode;
  footer?: ReactNode;
}

/**
 * Tabla accesible que en pantallas chicas se convierte en tarjetas.
 * Escritorio: <table> semántica con <th scope>. Móvil: lista de tarjetas con
 * título, subtítulo y pares etiqueta/valor.
 */
export function DataTable<T>({ caption, rows, columns, rowKey, rowHref, rowLabel, loading, error, onRetry, empty, footer }: DataTableProps<T>) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;

  if (loading && !rows) {
    return (
      <div aria-busy="true" className="space-y-2 p-4">
        <span className="sr-only" role="status">
          Cargando {caption.toLowerCase()}…
        </span>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return <>{empty ?? <EmptyState title="Todavía no hay registros" />}</>;
  }

  const title = columns.find((c) => c.mobile === 'title') ?? columns[0];
  const subtitle = columns.find((c) => c.mobile === 'subtitle');
  const badge = columns.find((c) => c.mobile === 'badge');
  const meta = columns.filter((c) => c !== title && c !== subtitle && c !== badge && c.mobile !== 'hidden');

  return (
    <div aria-busy={loading || undefined}>
      {/* Escritorio */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line bg-zinc-50/70">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    'px-4 py-2.5 text-xs font-medium whitespace-nowrap text-zinc-600',
                    c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left',
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className={cn('border-b border-line last:border-b-0', rowHref && 'relative hover:bg-zinc-50')}>
                {columns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-4 py-3 align-middle',
                      c.align === 'right' && 'num text-right',
                      c.align === 'center' && 'text-center',
                      c.className,
                    )}
                  >
                    {i === 0 && rowHref ? (
                      <Link to={rowHref(row)} className="stretched-link font-medium text-ink hover:text-wine focus-visible:outline-offset-[-2px]" aria-label={rowLabel?.(row)}>
                        {c.cell(row)}
                      </Link>
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Móvil */}
      <ul className="divide-y divide-line md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="relative px-4 py-3.5 active:bg-zinc-50">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {rowHref ? (
                  <Link to={rowHref(row)} className="stretched-link block font-medium [overflow-wrap:anywhere]" aria-label={rowLabel?.(row)}>
                    {title.cell(row)}
                  </Link>
                ) : (
                  <div className="font-medium [overflow-wrap:anywhere]">{title.cell(row)}</div>
                )}
                {subtitle && <div className="mt-0.5 text-[13px] text-zinc-600 [overflow-wrap:anywhere]">{subtitle.cell(row)}</div>}
              </div>
              {badge && <div className="shrink-0">{badge.cell(row)}</div>}
            </div>
            {meta.length > 0 && (
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                {meta.map((c) => (
                  <div key={c.key} className="relative z-[1] flex min-w-0 flex-col">
                    <dt className="text-xs text-zinc-500">{c.header}</dt>
                    <dd className={cn('min-w-0 [overflow-wrap:anywhere]', c.align === 'right' && 'num')}>{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      {footer}
    </div>
  );
}

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number | null | undefined;
  hrefFor: (page: number) => string;
}

/** Paginación con enlaces reales (la página vive en la URL). */
export function Pagination({ page, pageSize, total, hrefFor }: PaginationProps) {
  if (!total || total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav aria-label="Paginación" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
      <p className="text-[13px] text-zinc-600">
        <span className="num">
          {from}–{to}
        </span>{' '}
        de <span className="num">{total}</span>
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link to={hrefFor(page - 1)} className={buttonClass('secondary', 'sm')} aria-label="Página anterior">
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Anterior</span>
          </Link>
        ) : (
          <span className={cn(buttonClass('secondary', 'sm'), 'opacity-40')} aria-disabled="true">
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Anterior</span>
          </span>
        )}
        {page < pages ? (
          <Link to={hrefFor(page + 1)} className={buttonClass('secondary', 'sm')} aria-label="Página siguiente">
            <span className="hidden sm:inline">Siguiente</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <span className={cn(buttonClass('secondary', 'sm'), 'opacity-40')} aria-disabled="true">
            <span className="hidden sm:inline">Siguiente</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </span>
        )}
      </div>
    </nav>
  );
}
