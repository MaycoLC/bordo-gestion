import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, UserPlus, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { cn, ilikePattern } from '@/lib/utils';
import { useDebounced } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { Button, IconButton } from '@/components/ui/Button';
import { CustomerDialog } from '@/features/crm/CustomerDialog';

export interface PickedCustomer {
  id: string;
  name: string;
}

/** Combobox de clientes con búsqueda en el servidor y alta rápida. */
export function CustomerPicker({
  value,
  onChange,
  invalid,
  inputId,
}: {
  value: PickedCustomer | null;
  onChange: (c: PickedCustomer | null) => void;
  invalid?: boolean;
  /** Id del input, para asociarlo a una etiqueta visible. */
  inputId?: string;
}) {
  const { orgId, can } = useOrg();
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const debounced = useDebounced(term.trim(), 200);
  const autoId = useId();
  const id = inputId ?? autoId;
  const listId = `${id}-list`;

  const results = useQuery({
    queryKey: ['customer-search', orgId, debounced],
    enabled: open,
    staleTime: 15_000,
    queryFn: async () => {
      let q = supabase
        .from('customers')
        .select('id, name, tax_id, email, city')
        .eq('organization_id', orgId)
        .is('deleted_at', null)
        .is('anonymized_at', null)
        .neq('status', 'inactive');
      if (debounced) {
        const p = ilikePattern(debounced);
        q = q.or(`name.ilike.${p},tax_id.ilike.${p},email.ilike.${p}`);
      }
      return unwrap(await q.order('name').limit(8));
    },
  });
  const items = results.data ?? [];

  const choose = (c: PickedCustomer) => {
    onChange(c);
    setTerm('');
    setOpen(false);
  };

  if (value) {
    return (
      <div className="flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-zinc-50 pr-1 pl-3">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{value.name}</span>
        <IconButton label="Cambiar cliente" onClick={() => onChange(null)} className="size-8">
          <X className="size-4" aria-hidden />
        </IconButton>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input
            id={id}
            role="combobox"
            aria-label={inputId ? undefined : 'Buscar cliente'}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-invalid={invalid || undefined}
            aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
            placeholder="Nombre, CUIT o email"
            autoComplete="off"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, items.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter' && open && items[active]) {
                e.preventDefault();
                choose(items[active]);
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            className="h-10 w-full rounded-[var(--radius-control)] border border-line bg-white pr-3 pl-9 text-sm hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none aria-[invalid=true]:border-danger"
          />
        </div>
        {can('customers.write') && (
          <Button variant="secondary" icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            <span className="max-sm:sr-only">Nuevo cliente</span>
          </Button>
        )}
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-label="Clientes" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-[var(--radius-panel)] border border-line bg-white p-1 shadow-[var(--shadow-overlay)]">
          {results.isPending ? (
            <li className="px-3 py-2 text-sm text-zinc-500">Buscando…</li>
          ) : items.length === 0 ? (
            <li className="px-3 py-2 text-sm text-zinc-500">{debounced ? `Ningún cliente coincide con "${debounced}".` : 'Todavía no hay clientes.'}</li>
          ) : (
            items.map((c, i) => (
              <li
                key={c.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(c)}
                onMouseEnter={() => setActive(i)}
                className={cn('cursor-pointer rounded-md px-3 py-2', i === active && 'bg-zinc-100')}
              >
                <span className="block text-sm font-medium text-ink">{c.name}</span>
                <span className="block text-xs text-zinc-500">{[c.tax_id, c.email, c.city].filter(Boolean).join(', ') || 'Sin datos de contacto'}</span>
              </li>
            ))
          )}
        </ul>
      )}
      {creating && (
        <CustomerDialog
          compact
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            setCreating(false);
            choose(c);
          }}
        />
      )}
    </div>
  );
}
