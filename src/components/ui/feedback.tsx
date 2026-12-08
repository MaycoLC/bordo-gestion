import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, OctagonAlert, RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './Button';

export type Tone = 'neutral' | 'wine' | 'ok' | 'warn' | 'danger' | 'dark';

const tones: Record<Tone, string> = {
  neutral: 'bg-zinc-100 text-graphite',
  wine: 'bg-wine-50 text-wine',
  ok: 'bg-ok-bg text-ok',
  warn: 'bg-warn-bg text-warn',
  danger: 'bg-danger-bg text-danger',
  dark: 'bg-ink text-white',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Spinner({ label = 'Cargando…', className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-sm text-zinc-600', className)}>
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Bloque de carga con altura reservada (evita saltos de layout). */
export function LoadingBlock({ label = 'Cargando…', height = 'h-48' }: { label?: string; height?: string }) {
  return (
    <div className={cn('flex items-center justify-center', height)} aria-busy="true">
      <Spinner label={label} />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-zinc-200/70', className)} aria-hidden="true" />;
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-6 py-12 text-center', className)}>
      {icon && <div className="text-zinc-400 [&>svg]:size-8">{icon}</div>}
      <div className="max-w-sm">
        <p className="text-[15px] font-semibold text-ink">{title}</p>
        {description && <p className="mt-1 text-sm text-zinc-600">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-3 px-6 py-10 text-center', className)}>
      <OctagonAlert className="size-7 text-danger" aria-hidden="true" />
      <div className="max-w-md">
        <p className="text-[15px] font-semibold text-ink">No se pudo cargar la información</p>
        <p className="mt-1 text-sm text-zinc-600">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={<RotateCw className="size-4" aria-hidden="true" />} onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}

const calloutIcon = { info: Info, warn: AlertTriangle, danger: OctagonAlert, ok: CheckCircle2 } as const;
const calloutTone = {
  info: 'border-line bg-white text-graphite',
  warn: 'border-amber-200 bg-warn-bg text-warn',
  danger: 'border-red-200 bg-danger-bg text-danger',
  ok: 'border-green-200 bg-ok-bg text-ok',
} as const;

export function Callout({ tone = 'info', title, children, className }: { tone?: keyof typeof calloutIcon; title?: string; children?: ReactNode; className?: string }) {
  const Icon = calloutIcon[tone];
  return (
    <div className={cn('flex gap-3 rounded-[var(--radius-panel)] border p-3.5', calloutTone[tone], className)} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'text-graphite')}>{children}</div>}
      </div>
    </div>
  );
}
