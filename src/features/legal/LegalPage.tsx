import { Link, NavLink, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { env } from '@/lib/env';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/format';
import { BrandMark } from '@/components/shell/BrandMark';
import NotFoundPage from '@/components/shell/NotFoundPage';
import { getDocuments } from './documents';
import thirdParty from './third-party.json';

const NAV = [
  { to: '/legal/privacidad', label: 'Privacidad' },
  { to: '/legal/terminos', label: 'Términos' },
  { to: '/legal/titularidad', label: 'Titularidad' },
  { to: '/legal/licencias', label: 'Licencias de terceros' },
];

export default function LegalPage() {
  const { doc = '' } = useParams();
  const documents = getDocuments();
  const current = documents[doc];

  return (
    <div className="min-h-dvh bg-mist">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4">
          <Link to="/" className="flex items-center gap-2.5 rounded-[var(--radius-control)]">
            <BrandMark className="size-7" />
            <span className="font-semibold tracking-tight text-ink">{env.appName}</span>
          </Link>
          <Link to="/" className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden /> Volver
          </Link>
        </div>
        <nav aria-label="Documentos legales" className="mx-auto max-w-4xl overflow-x-auto px-4">
          <ul className="flex gap-1">
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  className={({ isActive }) =>
                    cn('inline-flex h-10 items-center border-b-2 px-3 text-sm whitespace-nowrap', isActive ? 'border-wine font-medium text-ink' : 'border-transparent text-zinc-600 hover:text-ink')
                  }
                >
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 md:py-12">
        {doc === 'licencias' ? (
          <Licenses />
        ) : current ? (
          <article className="legal-prose">
            <h1 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">{current.title}</h1>
            {current.version && <p className="mt-2 text-sm text-zinc-500">Versión vigente desde el {formatDate(current.version)}</p>}
            <p className="mt-4 text-[15px] text-graphite">{current.summary}</p>
            <p className="mt-4 rounded-[var(--radius-control)] border border-amber-200 bg-warn-bg px-4 py-3 text-[13px] text-warn">
              Documento modelo: debe revisarlo un profesional y completarse con los datos del titular antes de usarse en producción. Publicarlo no
              implica cumplimiento legal por sí solo.
            </p>
            {current.sections.map((s) => (
              <section key={s.title} className="mt-8">
                <h2 className="text-lg font-semibold text-ink">{s.title}</h2>
                <div className="mt-2 space-y-3 text-[15px] leading-relaxed text-graphite [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">{s.body}</div>
              </section>
            ))}
          </article>
        ) : (
          <NotFoundPage />
        )}
      </main>
    </div>
  );
}

function Licenses() {
  return (
    <article>
      <h1 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">Licencias de terceros</h1>
      <p className="mt-4 text-[15px] text-graphite">
        Componentes de código abierto incluidos en la aplicación que se ejecuta en tu navegador. Los textos completos de cada licencia están en el
        archivo THIRD_PARTY_NOTICES.md del código fuente.
      </p>
      <div className="mt-6 overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-white">
        <table className="w-full text-sm">
          <caption className="sr-only">Paquetes de terceros y sus licencias</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-zinc-500">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Paquete
              </th>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Versión
              </th>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Licencia
              </th>
            </tr>
          </thead>
          <tbody>
            {thirdParty.map((p) => (
              <tr key={p.name} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 font-medium break-all text-ink">
                  {p.repository.startsWith('https://') ? (
                    <a href={p.repository} target="_blank" rel="noopener noreferrer" className="hover:text-wine hover:underline">
                      {p.name}
                    </a>
                  ) : (
                    p.name
                  )}
                </td>
                <td className="num px-4 py-2.5 text-zinc-600">{p.version}</td>
                <td className="px-4 py-2.5 text-zinc-600">{p.license}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-zinc-600">Tipografía: Instrument Sans, © The Instrument Sans Project Authors, bajo SIL Open Font License 1.1.</p>
    </article>
  );
}
