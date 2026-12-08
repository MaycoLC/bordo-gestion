import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, type Ref } from 'react';
import { cn } from '@/lib/utils';

const control =
  'w-full rounded-[var(--radius-control)] border border-line bg-white px-3 text-sm text-ink placeholder:text-zinc-500 ' +
  'transition-[border-color,box-shadow] duration-150 hover:border-zinc-400 ' +
  'focus-visible:outline-none focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 ' +
  'disabled:bg-zinc-50 disabled:text-zinc-500 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/15';

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  /** Recibe props listas para esparcir en Input/Select/Textarea: {...f}. */
  children: (f: FieldControlProps) => ReactNode;
}

export interface FieldControlProps {
  id: string;
  'aria-describedby': string | undefined;
  invalid: boolean;
}

/** Etiqueta visible + ayuda + error en línea, conectados por aria-describedby. */
export function Field({ label, error, hint, required, className, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-graphite">
        {label}
        {required && <span className="ml-0.5 text-wine" aria-hidden="true">*</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy, invalid: Boolean(error) })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-zinc-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; ref?: Ref<HTMLInputElement> };
export function Input({ className, invalid, ...rest }: InputProps) {
  return <input aria-invalid={invalid || undefined} className={cn(control, 'h-10', className)} {...rest} />;
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; ref?: Ref<HTMLTextAreaElement> };
export function Textarea({ className, invalid, rows = 3, ...rest }: TextareaProps) {
  return <textarea rows={rows} aria-invalid={invalid || undefined} className={cn(control, 'py-2', className)} {...rest} />;
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; ref?: Ref<HTMLSelectElement> };
export function Select({ className, invalid, children, ...rest }: SelectProps) {
  return (
    <select aria-invalid={invalid || undefined} className={cn(control, 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode;
  description?: string;
  ref?: Ref<HTMLInputElement>;
};
export function Checkbox({ label, description, className, id, ...rest }: CheckboxProps) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <label htmlFor={cid} className={cn('flex cursor-pointer items-start gap-3 py-1', className)}>
      <input
        id={cid}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-zinc-400 accent-wine"
        {...rest}
      />
      <span className="min-w-0">
        <span className="block text-sm text-ink">{label}</span>
        {description && <span className="block text-xs text-zinc-500">{description}</span>}
      </span>
    </label>
  );
}

/** Rejilla responsive para formularios: 1 columna en móvil, 2 en escritorio. */
export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2', className)}>{children}</div>;
}

export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end', className)}>
      {children}
    </div>
  );
}
