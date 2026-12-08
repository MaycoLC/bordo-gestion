import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/form';
import { Callout, Spinner } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/Toast';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';
import { passwordSchema } from './password';

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden.' });

export default function ResetPasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    const { error: authError } = await supabase.auth.updateUser({ password });
    if (authError) {
      setError(errorMessage(authError));
      return;
    }
    toast.success('Contraseña actualizada.');
    navigate('/', { replace: true });
  });

  return (
    <AuthLayout title="Elegí una contraseña nueva">
      {loading ? (
        <Spinner label="Verificando el enlace…" />
      ) : !session ? (
        <Callout tone="warn" title="El enlace no es válido o ya venció">
          <p>
            Pedí uno nuevo desde{' '}
            <Link to="/recuperar" className="font-medium underline">
              Recuperar contraseña
            </Link>
            . Abrilo en el mismo navegador donde lo pediste.
          </p>
        </Callout>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label="Contraseña nueva" error={errors.password?.message} hint="Mínimo 10 caracteres, con letras y números." required>
            {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('password')} />}
          </Field>
          <Field label="Repetí la contraseña" error={errors.confirm?.message} required>
            {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('confirm')} />}
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Guardar contraseña
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
