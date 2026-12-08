import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { FILE_LIMITS as LIMITS, type Bucket } from './storage-rules';

export { ACCEPT, type Bucket } from './storage-rules';

/**
 * Validación previa en el cliente (la definitiva la hace Storage con el
 * límite de tamaño y tipos del bucket, y RLS con los permisos).
 */
export function validateFile(bucket: Bucket, file: File): string | null {
  const limit = LIMITS[bucket];
  if (!limit.types.includes(file.type)) return 'Tipo de archivo no permitido.';
  if (file.size > limit.maxBytes) return `El archivo supera ${Math.round(limit.maxBytes / 1024 / 1024)} MB.`;
  return null;
}

/** Nombre de archivo seguro para la ruta en Storage. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'archivo'}-${Date.now().toString(36)}${ext ? `.${ext}` : ''}`;
}

export async function uploadFile(bucket: Bucket, path: string, file: File): Promise<string> {
  const problem = validateFile(bucket, file);
  if (problem) throw new Error(problem);
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type, cacheControl: '3600' });
  if (error) throw error;
  return path;
}

/** URL firmada de corta duración: los buckets son privados. */
export function useSignedUrl(bucket: Bucket, path: string | null | undefined, expiresIn = 600) {
  return useQuery({
    queryKey: ['signed-url', bucket, path],
    enabled: Boolean(path),
    staleTime: (expiresIn - 60) * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path!, expiresIn);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

export async function openSignedFile(bucket: Bucket, path: string): Promise<void> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60, { download: true });
  if (error) throw error;
  window.location.assign(data.signedUrl);
}

/**
 * Borra (en lo posible) todos los archivos bajo una carpeta. Lo usa el borrado
 * de una organización de demostración; lo que RLS no permita borrar queda para
 * el script de servidor `npm run demo:remove`.
 */
export async function removeFolder(bucket: Bucket, prefix: string, depth = 4): Promise<void> {
  const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error || !data) return;
  const files = data.filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
  if (files.length) await supabase.storage.from(bucket).remove(files);
  if (depth > 0) {
    for (const folder of data.filter((o) => !o.id)) await removeFolder(bucket, `${prefix}/${folder.name}`, depth - 1);
  }
}
