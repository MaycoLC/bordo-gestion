import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { LEGAL_VERSIONS, type LegalDocumentKey } from '@/app/legal';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/feedback';
import { FullScreenStatus } from '@/components/shell/AppShell';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';

const KEYS = Object.keys(LEGAL_VERSIONS) as LegalDocumentKey[];

/**
 * Exige aceptar la versión vigente de los términos y la política de
 * privacidad. La aceptación queda registrada (usuario, versión, fecha).
 * Si el usuario ya aceptó esas mismas versiones al registrarse, se registra
 * automáticamente sin volver a preguntar.
 */
export function PolicyGate({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const qc = useQueryClient();
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoTried = useRef(false);

  const accepted = useQuery({
    queryKey: ['policy-acceptances', user?.id],
    enabled: Boolean(user),
    staleTime: Infinity,
    queryFn: async () =>
      unwrap(await supabase.from('policy_acceptances').select('document_key, document_version').eq('user_id', user!.id)),
  });

  const missing = KEYS.filter((k) => !accepted.data?.some((a) => a.document_key === k && a.document_version === LEGAL_VERSIONS[k]));

  const record = async () => {
    setSaving(true);
    setError(null);
    const { error: insertError } = await supabase
      .from('policy_acceptances')
      .upsert(
        missing.map((k) => ({ user_id: user!.id, document_key: k, document_version: LEGAL_VERSIONS[k] })),
        { onConflict: 'user_id,document_key,document_version', ignoreDuplicates: true },
      );
    setSaving(false);
    if (insertError) {
      setError(errorMessage(insertError));
      return;
    }
    await qc.invalidateQueries({ queryKey: ['policy-acceptances', user?.id] });
  };

  // Aceptación dada en el formulario de registro (mismas versiones).
  const signupConsent = user?.user_metadata?.accepted_policies as Partial<Record<LegalDocumentKey, string>> | undefined;
  const consentedAtSignup = Boolean(signupConsent) && KEYS.every((k) => signupConsent?.[k] === LEGAL_VERSIONS[k]);

  useEffect(() => {
    if (accepted.isSuccess && missing.length > 0 && consentedAtSignup && !autoTried.current) {
      autoTried.current = true;
      void record();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted.isSuccess, missing.length, consentedAtSignup]);

  if (accepted.isPending) return <FullScreenStatus label="Verificando tu cuenta…" />;
  if (accepted.isError) {
    return (
      <div className="grid min-h-dvh place-items-center bg-mist p-6">
        <ErrorState message={errorMessage(accepted.error)} onRetry={() => void accepted.refetch()} className="w-full max-w-md" />
      </div>
    );
  }
  if (missing.length === 0) return <>{children}</>;
  if (consentedAtSignup && !error) return <FullScreenStatus label="Preparando tu cuenta…" />;

  return (
    <AuthLayout
      title="Actualizamos nuestros documentos"
      description="Para seguir usando el sistema, leé y aceptá la versión vigente."
    >
      <ul className="mb-5 space-y-2 text-sm">
        <li>
          <Link to="/legal/terminos" target="_blank" className="font-medium text-wine underline underline-offset-2">
            Términos y condiciones
          </Link>{' '}
          <span className="text-zinc-500">· versión {LEGAL_VERSIONS.terms}</span>
        </li>
        <li>
          <Link to="/legal/privacidad" target="_blank" className="font-medium text-wine underline underline-offset-2">
            Política de privacidad
          </Link>{' '}
          <span className="text-zinc-500">· versión {LEGAL_VERSIONS.privacy_policy}</span>
        </li>
      </ul>
      <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} label="Leí y acepto ambos documentos." />
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-col gap-2">
        <Button size="lg" disabled={!checked} loading={saving} onClick={record}>
          Aceptar y continuar
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          Cerrar sesión
        </Button>
      </div>
    </AuthLayout>
  );
}
