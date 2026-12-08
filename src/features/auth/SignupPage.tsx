import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { safeNext } from '@/lib/utils';
import { LEGAL_VERSIONS } from '@/app/legal';
import { Button } from '@/components/ui/Button';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';
import { passwordSchema } from './password';

const schema = z
  .object({
    fullName: z.string().trim().min(2, 'Ingresá tu nombre.').max(120),
    email: z.email('Ingresá un email válido.').max(254),
    password: passwordSchema,
    confirm: z.string(),
    accept: z.boolean().refine((v) => v, 'Para crear la cuenta tenés que aceptar los términos y la política de privacidad.'),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden.' });
type Values = z.infer<typeof schema>;

export default function SignupPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'), '/bienvenida');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: '', email: '', password: '', confirm: '', accept: false },
  });
  const { errors, isSubmitting } = form.formState;

  if (!loading && user && !sentTo) return <Navigate to={next} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const email = values.email.trim().toLowerCase();
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password: values.password,
      options: {
        emailRedirectTo: `${window.location.origin}/ingresar${next !== '/bienvenida' ? `?next=${encodeURIComponent(next)}` : ''}`,
        // La aceptación se registra en policy_acceptances al primer ingreso (PolicyGate).
        data: { full_name: values.fullName.trim(), accepted_policies: { ...LEGAL_VERSIONS, at: new Date().toISOString() } },
      },
    });
    if (authError) {
      setError(errorMessage(authError));
      return;
    }
    if (data.session) navigate(next, { replace: true });
    else setSentTo(email);
  });

  if (sentTo) {
    return (
      <AuthLayout title="Revisá tu correo">
        <div className="flex gap-3 rounded-[var(--radius-panel)] border border-line bg-mist p-4" role="status">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-wine" aria-hidden />
          <p className="text-sm text-graphite">
            Si <strong className="break-all">{sentTo}</strong> no estaba registrado, te enviamos un enlace para confirmar la cuenta. Abrilo desde este mismo dispositivo y
            después ingresá.
          </p>
        </div>
        <Link to="/ingresar" className="mt-6 inline-block text-sm font-medium text-wine hover:underline">
          Ir a ingresar
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Crear una cuenta"
      description="Después vas a poder crear tu organización, explorar una demostración o aceptar una invitación."
      footer={
        <>
          ¿Ya tenés cuenta?{' '}
          <Link to={`/ingresar${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-wine hover:underline">
            Ingresar
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Nombre y apellido" error={errors.fullName?.message} required>
          {(f) => <Input {...f} autoComplete="name" {...form.register('fullName')} />}
        </Field>
        <Field label="Email" error={errors.email?.message} required>
          {(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" spellCheck={false} {...form.register('email')} />}
        </Field>
        <Field label="Contraseña" error={errors.password?.message} hint="Mínimo 10 caracteres, con letras y números." required>
          {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('password')} />}
        </Field>
        <Field label="Repetí la contraseña" error={errors.confirm?.message} required>
          {(f) => <Input {...f} type="password" autoComplete="new-password" {...form.register('confirm')} />}
        </Field>
        <div>
          <Checkbox
            {...form.register('accept')}
            aria-invalid={Boolean(errors.accept) || undefined}
            label={
              <>
                Leí y acepto los{' '}
                <Link to="/legal/terminos" target="_blank" className="font-medium text-wine underline underline-offset-2">
                  términos y condiciones
                </Link>{' '}
                y la{' '}
                <Link to="/legal/privacidad" target="_blank" className="font-medium text-wine underline underline-offset-2">
                  política de privacidad
                </Link>
                .
              </>
            }
            description="Tus datos se usan solo para darte acceso y operar el sistema. Podés pedir acceso, rectificación o supresión cuando quieras."
          />
          {errors.accept && <p className="mt-1 text-xs font-medium text-danger">{errors.accept.message}</p>}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Crear cuenta
        </Button>
      </form>
    </AuthLayout>
  );
}
