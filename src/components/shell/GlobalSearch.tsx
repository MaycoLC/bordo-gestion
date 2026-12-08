import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { Spinner } from '@/components/ui/feedback';
import { useOrg } from '@/features/org/OrgProvider';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { useDebounced } from '@/lib/hooks';

const ENTITY_LABELS: Record<string, string> = {
  product: 'Producto',
  customer: 'Cliente',
  supplier: 'Proveedor',
  sales_order: 'Pedido de venta',
  purchase_order: 'Orden de compra',
};

export function GlobalSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Buscar productos, clientes, proveedores y documentos"
        aria-keyshortcuts="Control+K"
        className="flex h-9 items-center gap-2 rounded-[var(--radius-control)] text-sm text-zinc-500 hover:bg-zinc-100 max-md:w-9 max-md:justify-center md:w-64 md:border md:border-line md:bg-zinc-50 md:px-3 md:hover:border-zinc-300 md:hover:bg-white lg:w-80"
      >
        <Search className="size-[18px] shrink-0 md:size-4" aria-hidden />
        {/* Una sola línea: si el ancho no alcanza, se recorta con puntos suspensivos. */}
        <span className="hidden min-w-0 flex-1 truncate text-left md:block">Buscar productos, clientes…</span>
        <kbd className="hidden shrink-0 rounded border border-line bg-white px-1.5 font-sans text-[11px] text-zinc-500 md:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Buscar" size="lg">
        {open && <SearchPanel onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function SearchPanel({ onDone }: { onDone: () => void }) {
  const { orgId } = useOrg();
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebounced(term.trim(), 250);
  const listId = useId();

  const query = useQuery({
    queryKey: ['search', orgId, debounced],
    enabled: debounced.length >= 2,
    staleTime: 10_000,
    queryFn: async () => unwrap(await supabase.rpc('search_global', { p_organization_id: orgId, p_query: debounced, p_limit: 20 })),
  });
  const results = debounced.length >= 2 ? (query.data ?? []) : [];

  const go = (link: string) => {
    onDone();
    navigate(link);
  };

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" aria-hidden />
        <input
          autoFocus
          type="search"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && results[active]) {
              e.preventDefault();
              go(results[active].link);
            }
          }}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label="Buscar por nombre, SKU, código de barras o número de documento"
          placeholder="Nombre, SKU, código de barras o número…"
          className="h-11 w-full rounded-[var(--radius-control)] border border-line bg-white pr-3 pl-9 text-[15px] outline-none focus:border-wine"
        />
      </div>

      <div className="mt-3 min-h-24" aria-live="polite">
        {debounced.length < 2 && <p className="px-1 py-6 text-center text-sm text-zinc-500">Escribí al menos 2 caracteres.</p>}
        {debounced.length >= 2 && query.isFetching && results.length === 0 && (
          <div className="flex justify-center py-6">
            <Spinner label="Buscando…" />
          </div>
        )}
        {query.isError && <p className="px-1 py-6 text-center text-sm text-danger">{errorMessage(query.error)}</p>}
        {debounced.length >= 2 && !query.isFetching && !query.isError && results.length === 0 && (
          <p className="px-1 py-6 text-center text-sm text-zinc-500">Sin resultados para “{debounced}”.</p>
        )}
        {results.length > 0 && (
          <ul id={listId} role="listbox" aria-label="Resultados" className="space-y-0.5">
            {results.map((r, i) => (
              <li
                key={`${r.entity}-${r.id}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => go(r.link)}
                onMouseMove={() => setActive(i)}
                className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5', i === active ? 'bg-wine-50' : 'hover:bg-zinc-50')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{r.title}</span>
                  {r.subtitle && <span className="block truncate text-xs text-zinc-500">{r.subtitle}</span>}
                </span>
                <span className="shrink-0 text-xs text-zinc-500">{ENTITY_LABELS[r.entity] ?? r.entity}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
