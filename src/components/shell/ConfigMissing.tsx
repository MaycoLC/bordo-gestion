import { BrandMark } from './BrandMark';

/**
 * Se muestra cuando faltan las variables públicas de Supabase. No hay modo
 * "simulado": sin backend la aplicación no opera.
 */
export function ConfigMissing({ problem }: { problem: string | null }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-ink p-6 text-white">
      <div className="w-full max-w-lg">
        <BrandMark inverted className="size-10" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Falta conectar la base de datos</h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-300">
          {problem ?? 'La aplicación necesita la URL y la clave pública (anon) de tu proyecto de Supabase.'}
        </p>
        <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-zinc-300">
          <li>
            Copiá <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">.env.example</code> como{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">.env.local</code>.
          </li>
          <li>
            Completá <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">VITE_SUPABASE_URL</code> y{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">VITE_SUPABASE_ANON_KEY</code> (Supabase → Project Settings → API).
          </li>
          <li>Reiniciá el servidor de desarrollo o volvé a compilar.</li>
        </ol>
        <p className="mt-6 text-xs text-zinc-400">
          Nunca uses la clave <span className="font-medium text-zinc-200">service_role</span> en estas variables: quedaría expuesta en el navegador. Cada
          variable está descrita en .env.example.
        </p>
      </div>
    </main>
  );
}
