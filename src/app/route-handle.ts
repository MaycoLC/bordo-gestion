import type { Params, UIMatch } from 'react-router';
import type { ModuleKey, Permission } from './permissions';

/** Metadatos de cada ruta: miga de pan y requisitos de acceso. */
export interface RouteHandle {
  crumb?: string | ((params: Params<string>) => string);
  /** Alcanza con uno de estos permisos. Se evalúa en cada nivel de la ruta. */
  anyOf?: Permission[];
  /** Módulo que debe estar habilitado en la organización. */
  module?: ModuleKey;
}

export function handleOf(match: UIMatch): RouteHandle {
  return (match.handle ?? {}) as RouteHandle;
}

/**
 * true si alguna ruta de la cadena exige un permiso o módulo que el usuario no
 * tiene. Es solo UX: la autorización real la hace la base (RLS y RPC).
 */
export function isRouteDenied(
  matches: UIMatch[],
  can: (p: Permission) => boolean,
  moduleEnabled: (m: ModuleKey) => boolean,
): boolean {
  return matches.some((m) => {
    const h = handleOf(m);
    if (h.anyOf && !h.anyOf.some(can)) return true;
    if (h.module && !moduleEnabled(h.module)) return true;
    return false;
  });
}

export interface Crumb {
  label: string;
  to: string;
}

export function crumbsOf(matches: UIMatch[]): Crumb[] {
  const out: Crumb[] = [];
  for (const m of matches) {
    const h = handleOf(m);
    if (!h.crumb) continue;
    const label = typeof h.crumb === 'function' ? h.crumb(m.params) : h.crumb;
    const to = m.pathname.replace(/\/+$/, '') || '/';
    if (out.at(-1)?.to === to) continue;
    out.push({ label, to });
  }
  return out;
}
