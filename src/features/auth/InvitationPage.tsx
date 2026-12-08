import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { buttonClass, Button } from '@/components/ui/Button';
import { Callout, Spinner } from '@/components/ui/feedback';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';

export default function InvitationPage() {
  const { token = '' } = useParams();
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = `/invitacion/${encodeURIComponent(token)}`;

  const preview = useQuery({
    queryKey: ['invitation', token],
    queryFn: async () => unwrap(await supabase.rpc('get_invitation_preview', { p_token: token }))[0] ?? null,
    retry: false,
  });

  const accept = async () => {
    setAccepting(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('accept_invitation', { p_token: token });
    if (rpcError) {
      setError(errorMessage(rpcError));
      setAccepting(false);
      return;
    }
    localStorage.setItem('bordo.org', data);
    await qc.invalidateQueries({ queryKey: ['my-orgs'] });
    navigate('/', { replace: true });
  };

  const inv = preview.data;

  return (
    <AuthLayout title="Invitación a una organización">
      {preview.isPending || loading ? (
        <Spinner label="Verificando la invitación…" />
      ) : preview.isError || !inv ? (
        <Callout tone="warn" title="La invitación no es válida">
          Puede haber vencido, haber sido revocada o ya estar usada. Pedile a quien te invitó que te envíe una nueva.
        </Callout>
      ) : (
        <div className="space-y-6">
          <dl className="divide-y divide-line rounded-[var(--radius-panel)] border border-line">
            <Row label="Organización" value={inv.organization_name} />
            <Row label="Rol asignado" value={inv.role_name} />
            <Row label="Para" value={inv.email_hint} />
            <Row label="Vence" value={formatDateTime(inv.expires_at)} />
          </dl>

          {user ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">
                Vas a aceptar con <strong className="break-all text-ink">{user.email}</strong>. Debe coincidir con el email invitado.
              </p>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
              <Button size="lg" className="w-full" loading={accepting} onClick={accept}>
                Aceptar invitación
              </Button>
              <button
                type="button"
                className="w-full text-sm text-zinc-600 hover:text-ink hover:underline"
                onClick={async () => {
                  await signOut();
                  navigate(`/ingresar?next=${encodeURIComponent(here)}`);
                }}
              >
                Usar otra cuenta
              </button>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <Link to={`/ingresar?next=${encodeURIComponent(here)}`} className={buttonClass('primary', 'lg')}>
                Ya tengo cuenta
              </Link>
              <Link to={`/registro?next=${encodeURIComponent(here)}`} className={buttonClass('secondary', 'lg')}>
                Crear cuenta
              </Link>
            </div>
          )}
        </div>
      )}
    </AuthLayout>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-3 text-sm">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words text-ink">{value}</dd>
    </div>
  );
}
