import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import type { Permission } from '@/app/permissions';
import { Panel } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/Toast';
import { ACCEPT, openSignedFile, safeFileName, uploadFile } from './storage';

type Area = 'purchases' | 'sales' | 'crm' | 'finance';
const WRITE: Record<Area, Permission> = {
  purchases: 'purchases.write',
  sales: 'sales.write',
  crm: 'customers.write',
  finance: 'finance.write',
};

/**
 * Documentos privados de una entidad (remitos del proveedor, comprobantes,
 * contratos). Ruta: {organización}/{área}/{entidad}/{archivo}. El acceso lo
 * controlan las políticas de Storage según los permisos del rol.
 */
export function Attachments({ area, entityId, title = 'Documentos adjuntos' }: { area: Area; entityId: string; title?: string }) {
  const { orgId, can, fmt } = useOrg();
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const prefix = `${orgId}/${area}/${entityId}`;
  const canWrite = can(WRITE[area]);

  const list = useQuery({
    queryKey: ['attachments', prefix],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('documents').list(prefix, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
      if (error) throw error;
      return data.filter((f) => f.name && f.id);
    },
  });

  const upload = useMutation({
    mutationFn: (file: File) => uploadFile('documents', `${prefix}/${safeFileName(file.name)}`, file),
    onSuccess: () => {
      toast.success('Documento adjuntado.');
      void qc.invalidateQueries({ queryKey: ['attachments', prefix] });
    },
    onError: (e) => toast.error(e),
  });

  const remove = useMutation({
    mutationFn: async (name: string) => {
      const { error } = await supabase.storage.from('documents').remove([`${prefix}/${name}`]);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Documento eliminado.');
      void qc.invalidateQueries({ queryKey: ['attachments', prefix] });
    },
    onError: (e) => toast.error(e),
  });

  return (
    <Panel
      title={title}
      description="Privados: solo los ve quien tiene permiso sobre esta sección."
      bodyClassName="px-4 py-2"
      actions={
        canWrite && (
          <>
            <input
              ref={input}
              type="file"
              accept={ACCEPT.documents}
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) upload.mutate(file);
              }}
            />
            <Button size="sm" variant="secondary" icon={<Paperclip className="size-4" aria-hidden />} loading={upload.isPending} onClick={() => input.current?.click()}>
              Adjuntar
            </Button>
          </>
        )
      }
    >
      {list.isPending ? (
        <LoadingBlock height="h-20" />
      ) : list.isError ? (
        <ErrorState message="No se pudieron cargar los documentos." onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState title="Sin documentos" description={canWrite ? 'PDF o imágenes (JPG, PNG o WebP) de hasta 10 MB.' : undefined} className="py-6" />
      ) : (
        <ul className="divide-y divide-line">
          {list.data.map((f) => (
            <li key={f.id} className="flex items-center gap-3 py-2.5">
              <FileText className="size-4 shrink-0 text-zinc-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink" title={f.name}>
                  {f.name}
                </span>
                <span className="block text-xs text-zinc-500">{formatDateTime(f.created_at, fmt)}</span>
              </span>
              <IconButton
                label={`Descargar ${f.name}`}
                onClick={() => openSignedFile('documents', `${prefix}/${f.name}`).catch((e) => toast.error(e))}
              >
                <Download className="size-4" aria-hidden />
              </IconButton>
              {canWrite && (
                <IconButton label={`Eliminar ${f.name}`} onClick={() => setToDelete(f.name)}>
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => remove.mutateAsync(toDelete!)}
        title="Eliminar documento"
        description={`Se va a eliminar “${toDelete}”. No se puede deshacer.`}
        confirmLabel="Eliminar"
      />
    </Panel>
  );
}
