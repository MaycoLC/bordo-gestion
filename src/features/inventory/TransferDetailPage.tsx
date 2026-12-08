import { useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackageCheck, Printer, Send, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDateTime, formatNumber, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames } from '@/features/shared/lookups';
import { TRANSFER_STATUS } from '@/features/shared/labels';
import { DetailList, PageHeader, Panel } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Badge, Callout, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { PrintHeader } from '@/components/shell/PrintHeader';
import { LineItemsTable, QtyInput } from './LineItems';
import { TRANSFER_SELECT, VARIANT_EMBED, variantLabel } from './shared';

export default function TransferDetailPage() {
  const { transferId = '' } = useParams();
  const { orgId, fmt, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const members = useMemberNames();
  const [action, setAction] = useState<'dispatch' | 'cancel' | 'receive' | null>(null);

  const transfer = useQuery({
    queryKey: ['transfer', transferId],
    queryFn: async () => unwrap(await supabase.from('stock_transfers').select(TRANSFER_SELECT).eq('id', transferId).single()),
  });
  const items = useQuery({
    queryKey: ['transfer-items', transferId],
    queryFn: async () => unwrap(await supabase.from('stock_transfer_items').select(`*, ${VARIANT_EMBED}`).eq('transfer_id', transferId)),
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['transfer', transferId] }),
      qc.invalidateQueries({ queryKey: ['transfer-items', transferId] }),
      qc.invalidateQueries({ queryKey: ['transfers', orgId] }),
      qc.invalidateQueries({ queryKey: ['stock', orgId] }),
    ]);
  };

  const dispatch = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('dispatch_stock_transfer', { p_transfer_id: transferId })),
    onSuccess: async () => {
      toast.success('Transferencia despachada: la mercadería salió del origen.');
      await refresh();
    },
    onError: (e) => toast.error(e),
  });
  const cancel = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('cancel_stock_transfer', { p_transfer_id: transferId })),
    onSuccess: async () => {
      toast.success('Transferencia cancelada.');
      await refresh();
    },
    onError: (e) => toast.error(e),
  });

  if (transfer.isPending) return <LoadingBlock />;
  if (transfer.isError) return <ErrorState message={errorMessage(transfer.error)} onRetry={() => void transfer.refetch()} />;
  const t = transfer.data;
  const who = (id: string | null) => (id ? (members.data?.get(id) ?? 'Usuario') : null);
  const lines = (items.data ?? []).map((i) => ({
    key: i.id,
    id: i.id,
    label: variantLabel(i.product_variants),
    sublabel: i.product_variants?.sku ?? '',
    quantity: toNumber(i.quantity),
    received: i.quantity_received,
  }));
  const canTransfer = can('inventory.transfer');

  return (
    <>
      <PrintHeader title="Remito interno de transferencia" number={t.number} />
      <PageHeader
        title={`Transferencia ${t.number}`}
        meta={<Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</Badge>}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
              Imprimir remito
            </Button>
            {canTransfer && t.status === 'pending' && (
              <>
                <Button variant="danger" icon={<XCircle className="size-4" aria-hidden />} onClick={() => setAction('cancel')}>
                  Cancelar
                </Button>
                <Button icon={<Send className="size-4" aria-hidden />} onClick={() => setAction('dispatch')}>
                  Despachar
                </Button>
              </>
            )}
            {canTransfer && t.status === 'in_transit' && (
              <Button icon={<PackageCheck className="size-4" aria-hidden />} onClick={() => setAction('receive')}>
                Recibir
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-5">
        <Panel title="Datos">
          <DetailList
            columns={3}
            items={[
              { label: 'Origen', value: t.from?.name },
              { label: 'Destino', value: t.to?.name },
              { label: 'Creada', value: `${formatDateTime(t.created_at, fmt)}${who(t.created_by) ? ` · ${who(t.created_by)}` : ''}` },
              { label: 'Despachada', value: t.dispatched_at ? `${formatDateTime(t.dispatched_at, fmt)}${who(t.dispatched_by) ? ` · ${who(t.dispatched_by)}` : ''}` : '—' },
              { label: 'Recibida', value: t.received_at ? `${formatDateTime(t.received_at, fmt)}${who(t.received_by) ? ` · ${who(t.received_by)}` : ''}` : '—' },
              { label: 'Notas', value: t.notes || '—' },
            ]}
          />
        </Panel>

        <Panel title="Productos">
          {items.isPending ? (
            <LoadingBlock height="h-24" />
          ) : items.isError ? (
            <ErrorState message="No se pudieron cargar los productos." onRetry={() => void items.refetch()} />
          ) : (
            <LineItemsTable
              caption="Productos de la transferencia"
              rows={lines}
              empty={null}
              columns={[
                { header: 'Enviado', align: 'right', cell: (r) => <span className="num">{formatNumber(r.quantity, fmt)}</span> },
                {
                  header: 'Recibido',
                  align: 'right',
                  cell: (r) =>
                    r.received == null ? (
                      '—'
                    ) : (
                      <span className={`num ${toNumber(r.received) < r.quantity ? 'font-semibold text-warn' : ''}`}>
                        {formatNumber(r.received, fmt)}
                        {toNumber(r.received) < r.quantity && <span className="block text-xs font-normal">faltante {formatNumber(r.quantity - toNumber(r.received), fmt)}</span>}
                      </span>
                    ),
                },
              ]}
            />
          )}
        </Panel>
        <p className="print-only mt-10 text-sm">Firma y aclaración de quien recibe: ____________________________</p>
      </div>

      <ConfirmDialog
        open={action === 'dispatch'}
        onClose={() => setAction(null)}
        onConfirm={() => dispatch.mutateAsync()}
        tone="primary"
        title={`Despachar ${t.number}`}
        description={`La mercadería sale de ${t.from?.name} y queda en tránsito hasta que ${t.to?.name} la reciba.`}
        confirmLabel="Despachar"
      />
      <ConfirmDialog
        open={action === 'cancel'}
        onClose={() => setAction(null)}
        onConfirm={() => cancel.mutateAsync()}
        title={`Cancelar ${t.number}`}
        description="Se libera el stock comprometido en el origen. No se puede deshacer."
        confirmLabel="Cancelar transferencia"
      />
      {action === 'receive' && <ReceiveDialog transferId={transferId} lines={lines} onClose={() => setAction(null)} onDone={refresh} />}
    </>
  );
}

function ReceiveDialog({
  transferId,
  lines,
  onClose,
  onDone,
}: {
  transferId: string;
  lines: Array<{ key: string; id: string; label: string; sublabel: string; quantity: number }>;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { fmt } = useOrg();
  const toast = useToast();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, String(l.quantity)])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shortfall = lines.some((l) => toNumber(qty[l.id]) < l.quantity);

  const submit = async () => {
    setError(null);
    const bad = lines.find((l) => qty[l.id] === '' || toNumber(qty[l.id]) < 0 || toNumber(qty[l.id]) > l.quantity);
    if (bad) return setError(`Revisá la cantidad recibida de ${bad.label} (entre 0 y ${formatNumber(bad.quantity, fmt)}).`);
    setSaving(true);
    const { error: e } = await supabase.rpc('receive_stock_transfer', {
      p_transfer_id: transferId,
      p_items: lines.map((l) => ({ item_id: l.id, quantity_received: toNumber(qty[l.id]) })),
    });
    setSaving(false);
    if (e) return setError(errorMessage(e));
    toast.success(shortfall ? 'Recepción registrada con faltantes: se notificó a los responsables.' : 'Transferencia recibida.');
    await onDone();
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Recibir transferencia"
      description="Indicá lo que llegó realmente. Los faltantes quedan registrados y generan una alerta."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving}>
            Confirmar recepción
          </Button>
        </>
      }
    >
      <LineItemsTable
        caption="Cantidades recibidas"
        rows={lines}
        empty={null}
        columns={[
          { header: 'Enviado', align: 'right', cell: (r) => <span className="num">{formatNumber(r.quantity, fmt)}</span> },
          {
            header: 'Recibido',
            align: 'right',
            cell: (r) => (
              <QtyInput label={`Recibido de ${r.label}`} value={qty[r.id] ?? ''} max={r.quantity} onChange={(v) => setQty((p) => ({ ...p, [r.id]: v }))} />
            ),
          },
        ]}
      />
      {shortfall && (
        <Callout tone="warn" className="mt-4">
          Hay diferencias con lo enviado: el faltante no ingresa al destino.
        </Callout>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
