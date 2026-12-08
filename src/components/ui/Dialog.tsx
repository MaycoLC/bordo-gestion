import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button, IconButton } from './Button';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** "sheet": panel lateral en escritorio y hoja inferior en móvil. */
  variant?: 'center' | 'sheet';
}

const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };

/**
 * Diálogo modal sobre <dialog> nativo: el navegador atrapa el foco, cierra con
 * Escape y devuelve el foco al disparador.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', variant = 'center' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={titleId}
      className={cn(
        'm-0 max-h-[100dvh] w-full max-w-none overflow-hidden bg-white p-0 text-ink shadow-[var(--shadow-overlay)] backdrop:animate-fade-in',
        'overscroll-contain open:animate-sheet-in',
        variant === 'center'
          ? cn('mt-auto rounded-t-2xl sm:m-auto sm:rounded-[var(--radius-panel)]', widths[size])
          : cn('mt-auto rounded-t-2xl sm:mt-0 sm:mr-0 sm:ml-auto sm:h-[100dvh] sm:max-h-none sm:rounded-none', widths[size]),
      )}
    >
      {open && (
        <div className={cn('flex max-h-[92dvh] flex-col', variant === 'sheet' && 'sm:h-full sm:max-h-none')}>
          <header className="flex items-start gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
              {description && <p className="mt-0.5 text-sm text-zinc-600">{description}</p>}
            </div>
            <IconButton label="Cerrar" onClick={onClose} className="-mr-2 -mt-1">
              <X className="size-5" aria-hidden="true" />
            </IconButton>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex flex-col-reverse gap-2 border-t border-line bg-zinc-50/60 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<unknown> | void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
}

/** Confirmación para acciones destructivas o irreversibles. Nombra el objeto afectado. */
export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel, tone = 'danger' }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch {
                // El llamador informa el error (toast); el diálogo queda abierto para reintentar.
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-graphite">{description}</div>
    </Dialog>
  );
}
