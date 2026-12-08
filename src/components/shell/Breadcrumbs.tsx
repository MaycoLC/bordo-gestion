import { Link, useMatches } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { crumbsOf } from '@/app/route-handle';

/** Migas de pan en escritorio; en móvil, un enlace "volver" a la sección padre. */
export function Breadcrumbs() {
  const crumbs = crumbsOf(useMatches()).filter((c) => c.to !== '/');
  if (crumbs.length < 2) return null;
  const parent = crumbs.at(-2);

  return (
    <nav aria-label="Ruta de navegación" className="no-print mb-3">
      {parent && (
        <Link to={parent.to} className="inline-flex min-h-8 items-center gap-1 text-sm text-zinc-600 hover:text-ink md:hidden">
          <ChevronLeft className="size-4" aria-hidden />
          {parent.label}
        </Link>
      )}
      <ol className="hidden flex-wrap items-center gap-1 text-[13px] text-zinc-500 md:flex">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.to} className="flex items-center gap-1">
              {last ? (
                <span aria-current="page" className="font-medium text-graphite">
                  {c.label}
                </span>
              ) : (
                <>
                  <Link to={c.to} className="rounded hover:text-ink hover:underline">
                    {c.label}
                  </Link>
                  <ChevronRight className="size-3.5 text-zinc-400" aria-hidden />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
