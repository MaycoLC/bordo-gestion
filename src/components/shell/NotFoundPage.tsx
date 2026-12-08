import { Compass } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';

export default function NotFoundPage() {
  return (
    <div className="mt-10 flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <Compass className="size-8 text-zinc-400" aria-hidden="true" />
      <div className="max-w-sm">
        <h1 className="text-lg font-semibold text-ink">No encontramos esa página</h1>
        <p className="mt-1 text-sm text-zinc-600">Puede que el enlace esté mal escrito o que la sección ya no exista.</p>
      </div>
      <ButtonLink to="/">Ir al inicio</ButtonLink>
    </div>
  );
}
