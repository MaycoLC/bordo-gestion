/**
 * Tipos y tamaños que acepta cada bucket de Storage.
 *
 * Deben coincidir con `allowed_mime_types` y `file_size_limit` de los buckets
 * (migración 1200). Lo verifica `tests/db/storage-privacy.test.ts`: si la app
 * dejara elegir un archivo que el bucket rechaza, el error llegaría recién al
 * subirlo y sería confuso. Sin dependencias para poder importarlo en pruebas.
 */
export type Bucket = 'product-images' | 'org-assets' | 'documents';

export const FILE_LIMITS: Record<Bucket, { maxBytes: number; types: string[] }> = {
  'product-images': { maxBytes: 5 * 1024 * 1024, types: ['image/jpeg', 'image/png', 'image/webp'] },
  'org-assets': { maxBytes: 2 * 1024 * 1024, types: ['image/jpeg', 'image/png', 'image/webp'] },
  documents: { maxBytes: 10 * 1024 * 1024, types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] },
};

/** Filtro del selector de archivos (`<input accept>`). */
export const ACCEPT: Record<Bucket, string> = {
  'product-images': '.jpg,.jpeg,.png,.webp',
  'org-assets': '.jpg,.jpeg,.png,.webp',
  documents: '.pdf,.jpg,.jpeg,.png,.webp',
};
