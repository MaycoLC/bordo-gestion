import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { env } from '@/lib/env';
import { BrandMark } from '@/components/shell/BrandMark';

const FACTS = [
  { title: 'Cada unidad tiene historia', body: 'Toda entrada, salida, ajuste o transferencia queda registrada con quién, cuándo y por qué.' },
  { title: 'Varias empresas, datos separados', body: 'Cada organización ve solo lo suyo. El aislamiento lo garantiza la base de datos, no la pantalla.' },
  { title: 'Permisos a medida', body: 'Vendedores, depósito, compras y gerencia acceden únicamente a lo que necesitan.' },
];

/** Pantallas de acceso: panel de marca a la izquierda (escritorio) y formulario. */
export function AuthLayout({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-white lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-10 text-white lg:flex xl:p-14">
        <div className="flex items-center gap-3">
          <BrandMark inverted className="size-9" />
          <span className="text-lg font-semibold tracking-tight">{env.appName}</span>
        </div>
        <div className="max-w-md">
          <p className="text-[34px] leading-[1.1] font-semibold tracking-[-0.02em] xl:text-[40px]">Stock, compras y ventas con cada movimiento a la vista.</p>
          <dl className="mt-10 space-y-6 border-l border-wine pl-6">
            {FACTS.map((f) => (
              <div key={f.title}>
                <dt className="text-[15px] font-medium text-white">{f.title}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-zinc-400">{f.body}</dd>
              </div>
            ))}
          </dl>
        </div>
        <LegalFooter dark />
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center gap-2.5 lg:hidden">
          <BrandMark className="size-8" />
          <span className="font-semibold tracking-tight text-ink">{env.appName}</span>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          {description && <div className="mt-2 text-sm text-zinc-600">{description}</div>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-sm text-zinc-600">{footer}</div>}
        </div>
        <div className="lg:hidden">
          <LegalFooter />
        </div>
      </main>
    </div>
  );
}

export function LegalFooter({ dark = false }: { dark?: boolean }) {
  const linkClass = dark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-ink';
  return (
    <p className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${dark ? 'text-zinc-500' : 'text-zinc-500'}`}>
      <span>
        © {new Date().getFullYear()} {env.ownerName || env.appName}
      </span>
      <Link to="/legal/terminos" className={linkClass}>
        Términos
      </Link>
      <Link to="/legal/privacidad" className={linkClass}>
        Privacidad
      </Link>
      <Link to="/legal/licencias" className={linkClass}>
        Licencias
      </Link>
    </p>
  );
}
