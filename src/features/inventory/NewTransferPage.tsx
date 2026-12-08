import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { formatNumber, toNumber } from '@/lib/format';
import { idempotencyKey } from '@/lib/utils';
import { useOrg } from '@/features/org/OrgProvider';
import { useWarehouses } from '@/features/shared/lookups';
import { ProductPicker, type PickedVariant } from '@/features/shared/ProductPicker';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Callout, EmptyState } from '@/components/ui/feedback';
import { Field, FormActions, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/Toast';
import { LineItemsTable, QtyInput } from './LineItems';

interface Line {
  key: string;
  label: string;
  sublabel: string;
  variant_id: string;
  available: number;
  qty: string;
}

export default function NewTransferPage() {
  const { orgId, fmt } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const warehouses = useWarehouses();
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [key] = useState(() => idempotencyKey('transfer'));

  const add = (p: PickedVariant) => {
    setLines((prev) =>
      prev.some((l) => l.variant_id === p.variant_id)
        ? prev
        : [...prev, { key: p.variant_id, label: p.name, sublabel: p.sku, variant_id: p.variant_id, available: p.available ?? 0, qty: '1' }],
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fromId || !toId) return setError('Elegí el depósito de origen y el de destino.');
    if (fromId === toId) return setError('El origen y el destino deben ser distintos.');
    if (lines.length === 0) return setError('Agregá al menos un producto.');
    const bad = lines.find((l) => !(toNumber(l.qty) > 0));
    if (bad) return setError(`Revisá la cantidad de ${bad.label}.`);
    const over = lines.find((l) => toNumber(l.qty) > l.available);
    if (over) return setError(`${over.label}: solo hay ${formatNumber(over.available, fmt)} disponibles en el origen.`);

    setSaving(true);
    const { data, error: rpcError } = await supabase.rpc('create_stock_transfer', {
      p_organization_id: orgId,
      p_from_warehouse_id: fromId,
      p_to_warehouse_id: toId,
      p_items: lines.map((l) => ({ variant_id: l.variant_id, quantity: toNumber(l.qty) })),
      p_idempotency_key: key,
      p_notes: notes.trim() || undefined,
    });
    setSaving(false);
    if (rpcError) return setError(errorMessage(rpcError));
    toast.success(`Transferencia ${data.number} creada. El stock quedó comprometido en el origen.`);
    await qc.invalidateQueries({ queryKey: ['transfers', orgId] });
    navigate(`/inventario/transferencias/${data.id}`, { replace: true });
  };

  return (
    <>
      <PageHeader title="Nueva transferencia" description="Al crearla, las cantidades quedan comprometidas en el depósito de origen hasta que se despachen." />
      <form onSubmit={submit} noValidate className="space-y-5">
        <Panel title="Depósitos" bodyClassName="grid items-end gap-4 p-4 sm:grid-cols-[1fr_auto_1fr]">
          <Field label="Origen" required>
            {(f) => (
              <Select
                {...f}
                value={fromId}
                onChange={(e) => {
                  setFromId(e.target.value);
                  setLines([]);
                }}
              >
                <option value="">Elegí el origen</option>
                {warehouses.data?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <ArrowRight className="mx-auto mb-2.5 hidden size-5 text-zinc-400 sm:block" aria-hidden />
          <Field label="Destino" required>
            {(f) => (
              <Select {...f} value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">Elegí el destino</option>
                {warehouses.data
                  ?.filter((w) => w.id !== fromId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        </Panel>

        <Panel title="Productos" bodyClassName="">
          <div className="border-b border-line p-4">
            <ProductPicker onSelect={add} warehouseId={fromId || undefined} disabled={!fromId} label={fromId ? 'Agregar producto' : 'Elegí primero el origen'} />
          </div>
          <LineItemsTable
            caption="Productos a transferir"
            rows={lines}
            onRemove={(r) => setLines((prev) => prev.filter((l) => l.key !== r.key))}
            empty={<EmptyState title="Sin productos" description="Buscalos por nombre, SKU o código de barras." className="py-8" />}
            columns={[
              { header: 'Disponible en origen', align: 'right', cell: (r) => <span className="num">{formatNumber(r.available, fmt)}</span> },
              {
                header: 'Cantidad',
                align: 'right',
                cell: (r) => (
                  <QtyInput
                    label={`Cantidad de ${r.label}`}
                    value={r.qty}
                    max={r.available}
                    invalid={!(toNumber(r.qty) > 0) || toNumber(r.qty) > r.available}
                    onChange={(v) => setLines((prev) => prev.map((l) => (l.key === r.key ? { ...l, qty: v } : l)))}
                  />
                ),
              },
            ]}
          />
        </Panel>

        <Panel title="Notas" bodyClassName="p-4">
          <Field label="Notas para quien recibe">
            {(f) => <Textarea {...f} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </Panel>

        {error && <Callout tone="danger">{error}</Callout>}
        <FormActions>
          <Button variant="secondary" onClick={() => navigate(-1)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" loading={saving}>
            Crear transferencia
          </Button>
        </FormActions>
      </form>
    </>
  );
}
