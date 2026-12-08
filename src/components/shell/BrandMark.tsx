import { cn } from '@/lib/utils';

/** Isotipo propio (el mismo dibujo que public/favicon.svg). */
export function BrandMark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill={inverted ? '#FFFFFF' : '#101010'} />
      <path
        d="M10 8h7.5a5 5 0 0 1 2.9 9.1A5.2 5.2 0 0 1 18 26h-8V8Zm4 3.6v4h3.1a2 2 0 0 0 0-4H14Zm0 7.4v3.4h3.6a1.7 1.7 0 0 0 0-3.4H14Z"
        fill={inverted ? '#101010' : '#FFFFFF'}
      />
      <rect x="22.5" y="22.5" width="3.5" height="3.5" rx="1" fill="#800020" />
    </svg>
  );
}
