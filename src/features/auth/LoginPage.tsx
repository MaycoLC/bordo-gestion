import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { safeNext } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/form';
import { Callout } from '@/components/ui/feedback';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';

const schema = z.object({
  email: z.email('Ingresá un email válido.').max(254),
  password: z.string().min(1, 'Ingresá tu contraseña.').max(128),
});
type Values = z.infer<typeof schema>;

export default function LoginPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });
  const { errors, isSubmitting } = form.formState;

  if (!loading && user) return <Navigate to={next} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword({ email: values.email.trim().toLowerCase(), password: values.password });
    if (authError) {
      setError(errorMessage(authError));
      form.setFocus('password');
      return;
    }
    navigate(next, { replace: true });
  });

  return (
    <AuthLayout
      title="Ingresá a tu cuenta"
      description="Usá el email con el que te registraste o te invitaron."
      footer={
        <>
          ¿No tenés cuenta?{' '}
          <Link to={`/registro${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-wine hover:underline">
            Crear una cuenta
          </Link>
        </>
      }
    >
      {params.get('motivo') === 'inactividad' && (
        <Callout tone="warn" className="mb-5">
          Cerramos tu sesión por inactividad. Volvé a ingresar para continuar.
        </Callout>
      )}
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Email" error={errors.email?.message} required>
          {(f) => (
            <Input
              {...f}
              type="email"
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              {...form.register('email')}
            />
          )}
        </Field>
        <Field label="Contraseña" error={errors.password?.message} required>
          {(f) => (
            <Input
              {...f}
              type="password"
              autoComplete="current-password"
              {...form.register('password')}
            />
          )}
        </Field>
        <div className="flex justify-end">
          <Link to="/recuperar" className="text-sm text-zinc-600 hover:text-ink hover:underline">
            Olvidé mi contraseña
          </Link>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Ingresar
        </Button>
      </form>
    </AuthLayout>
  );
}
