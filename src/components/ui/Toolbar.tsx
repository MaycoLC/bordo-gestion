import { useEffect, useId, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Fila de filtros sobre un listado: apilada en móvil, en línea en escritorio. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="search" className={cn('flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:flex-wrap sm:items-center', className)}>
      {children}
    </div>
  );
}

/** Búsqueda con retardo: actualiza el filtro (y la URL) al dejar de escribir. */
export function SearchBox({
  value,
  onChange,
  label,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const id = useId();

  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return;
    const t = setTimeout(() => onChange(draft.trim()), 350);
    return () => clearTimeout(t);
  }, [draft, value, onChange]);

  return (
    <div className={cn('relative min-w-0 sm:w-72', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" aria-hidden />
      <input
        id={id}
        type="search"
        value={draft}
        placeholder={placeholder ?? label}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onChange(draft.trim());
        }}
        className="h-9 w-full rounded-[var(--radius-control)] border border-line bg-white pr-8 pl-9 text-sm placeholder:text-zinc-500 hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft('');
            onChange('');
          }}
          aria-label="Limpiar búsqueda"
          className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-zinc-400 hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Select compacto para filtros, con etiqueta accesible. */
export function FilterSelect({
  label,
  value,
  onChange,
  children,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-[var(--radius-control)] border border-line bg-white pr-8 pl-3 text-sm text-ink hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none sm:w-auto"
      >
        {children}
      </select>
    </div>
  );
}

/** Rango de fechas para reportes y listados. */
export function DateRange({
  from,
  to,
  onChange,
  required = false,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  /** Si es obligatorio, no se puede dejar vacío (reportes). En listados se puede limpiar. */
  required?: boolean;
}) {
  const id = useId();
  const cls =
    'h-9 rounded-[var(--radius-control)] border border-line bg-white px-2.5 text-sm text-ink hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none';
  return (
    // Cada etiqueta queda con su campo: en pantallas angostas el par "hasta" baja de línea.
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-from`} className="w-12 text-[13px] text-zinc-600 sm:w-auto">
          Desde
        </label>
        <input id={`${id}-from`} type="date" value={from} max={to || undefined} required={required} onChange={(e) => (e.target.value || !required) && onChange({ from: e.target.value, to })} className={cls} />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-to`} className="w-12 text-[13px] text-zinc-600 sm:w-auto">
          hasta
        </label>
        <input id={`${id}-to`} type="date" value={to} min={from || undefined} required={required} onChange={(e) => (e.target.value || !required) && onChange({ from, to: e.target.value })} className={cls} />
      </div>
    </div>
  );
}
