import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatMoney, isoDate, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { useFinanceCategories } from '@/features/shared/lookups';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/feedback';
import { Dialog } from '@/components/ui/Dialog';
import { Field, FormGrid, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';

export const PAYMENT_METHODS = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
  check: 'Cheque',
  other: 'Otro',
} as const;

type Reference = { type: 'sales_order' | 'purchase_order'; id: string; number: string | null; total: number; currency: string };

/** Cobros (ventas) o pagos (compras) registrados contra un documento. */
export function useDocumentPayments(reference: { type: Reference['type']; id: string }) {
  const { orgId, can } = useOrg();
  return useQuery({
    queryKey: ['document-payments', orgId, reference.type, reference.id],
    enabled: can('finance.read'),
    queryFn: async () =>
      unwrap(
        await supabase
          .from('finance_transactions')
          .select('id, amount, occurred_on, payment_method, description, currency')
          .eq('organization_id', orgId)
          .eq('reference_type', reference.type)
          .eq('reference_id', reference.id)
          .is('deleted_at', null)
          .order('occurred_on'),
      ),
  });
}

/**
 * Registra un movimiento de finanzas interno vinculado a un pedido (cobro) o a
 * una orden de compra (pago). No es un comprobante fiscal.
 */
export function PaymentDialog({ reference, paid, onClose }: { reference: Reference; paid: number; onClose: () => void }) {
  const { orgId, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const kind = reference.type === 'sales_order' ? 'income' : 'expense';
  const categories = useFinanceCategories();
  const options = (categories.data ?? []).filter((c) => c.kind === kind);
  const pending = Math.max(0, Math.round((reference.total - paid) * 100) / 100);
  const [amount, setAmount] = useState(String(pending || ''));
  const [date, setDate] = useState(isoDate(new Date(), fmt.timeZone));
  const [method, setMethod] = useState<keyof typeof PAYMENT_METHODS>('transfer');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState(`${kind === 'income' ? 'Cobro del pedido' : 'Pago de la orden'} ${reference.number ?? ''}`.trim());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const chosenCategory = categoryId || options[0]?.id || '';
  const money = { ...fmt, currency: reference.currency };

  const submit = async () => {
    setError(null);
    const value = toNumber(amount);
    if (!(value > 0)) return setError('Ingresá un importe mayor a cero.');
    if (!chosenCategory) return setError('No hay categorías para este tipo de movimiento. Creá una en Finanzas.');
    if (description.trim().length < 2) return setError('Ingresá una descripción.');
    setSaving(true);
    const { error: e } = await supabase.from('finance_transactions').insert({
      organization_id: orgId,
      kind,
      category_id: chosenCategory,
      amount: value,
      currency: reference.currency,
      occurred_on: date,
      description: description.trim(),
      payment_method: method,
      reference_type: reference.type,
      reference_id: reference.id,
    });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    toast.success(kind === 'income' ? 'Cobro registrado.' : 'Pago registrado.');
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['document-payments', orgId, reference.type, reference.id] }),
      qc.invalidateQueries({ queryKey: ['finance', orgId] }),
    ]);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={kind === 'income' ? 'Registrar cobro' : 'Registrar pago'}
      description={`Total ${formatMoney(reference.total, money)}. ${paid > 0 ? `Ya registrado ${formatMoney(paid, money)}.` : ''} Es un registro interno, no un comprobante fiscal.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            {kind === 'income' ? 'Registrar cobro' : 'Registrar pago'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid>
          <Field label={`Importe (${reference.currency})`} required>
            {(f) => <Input {...f} type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <Field label="Fecha" required>
            {(f) => <Input {...f} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Medio de pago">
            {(f) => (
              <Select {...f} value={method} onChange={(e) => setMethod(e.target.value as keyof typeof PAYMENT_METHODS)}>
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Categoría" required>
            {(f) => (
              <Select {...f} value={chosenCategory} onChange={(e) => setCategoryId(e.target.value)}>
                {options.length === 0 && <option value="">Sin categorías</option>}
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </FormGrid>
        <Field label="Descripción" required>
          {(f) => <Input {...f} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        {toNumber(amount) > pending && pending > 0 && <Callout tone="warn">El importe supera el saldo pendiente.</Callout>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
