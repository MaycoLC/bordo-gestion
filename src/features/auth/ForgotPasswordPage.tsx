import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { errorMessage, toAppError } from '@/lib/errors';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/form';
import { Callout } from '@/components/ui/feedback';
import { AuthLayout } from './AuthLayout';

const schema = z.object({ email: z.email('Ingresá un email válido.').max(254) });

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '' } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ email }) => {
    setError(null);
    const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/restablecer`,
    });
    // Para no revelar qué emails están registrados, solo se informan errores de red o de límite.
    const code = authError ? toAppError(authError).code : null;
    if (authError && (code === 'network' || /rate|too many/i.test(authError.message))) {
      setError(errorMessage(authError));
      return;
    }
    setSent(true);
  });

  return (
    <AuthLayout
      title="Recuperar contraseña"
      description="Te enviamos un enlace para elegir una contraseña nueva."
      footer={
        <Link to="/ingresar" className="font-medium text-wine hover:underline">
          Volver a ingresar
        </Link>
      }
    >
      {sent ? (
        <Callout tone="ok" title="Revisá tu correo">
          Si el email corresponde a una cuenta, vas a recibir un enlace válido por tiempo limitado. Revisá también la carpeta de spam.
        </Callout>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label="Email" error={errors.email?.message} required>
            {(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" spellCheck={false} {...form.register('email')} />}
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Enviar enlace
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
