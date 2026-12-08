/**
 * Versiones vigentes de los documentos que el usuario acepta. Cambiar la
 * fecha obliga a todos los usuarios a aceptar de nuevo (PolicyGate).
 * El texto vive en src/features/legal/documents.tsx y debe revisarlo un
 * profesional antes de publicar en producción.
 */
export const LEGAL_VERSIONS = {
  privacy_policy: '2026-12-04',
  terms: '2026-12-04',
} as const;

export type LegalDocumentKey = keyof typeof LEGAL_VERSIONS;
