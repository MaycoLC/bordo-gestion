import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, FlaskConical, LogOut } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { env } from '@/lib/env';
import { Button } from '@/components/ui/Button';
import { Field, FormGrid, Input, Select } from '@/components/ui/form';
import { BrandMark } from '@/components/shell/BrandMark';
import { useAuth } from '@/features/auth/AuthProvider';
import { useOrg } from './OrgProvider';
import { CURRENCIES, TIMEZONES } from './options';

const schema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre de la organización.').max(120),
  legalName: z.string().trim().max(160).optional(),
  taxId: z
    .string()
    .trim()
    .max(20)
    .regex(/^$|^[0-9-]{8,20}$/, 'Usá solo números y guiones (por ejemplo, 30-12345678-9).')
    .optional(),
  currency: z.enum(CURRENCIES),
  timezone: z.string().min(3),
});
type Values = z.infer<typeof schema>;

export default function OnboardingPage() {
  const { orgs, switchOrg, refresh } = useOrg();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', legalName: '', taxId: '', currency: 'ARS', timezone: 'America/Argentina/Buenos_Aires' },
  });
  const { errors, isSubmitting } = form.formState;

  const enter = async (orgId: string) => {
    await refresh();
    switchOrg(orgId);
    navigate('/', { replace: true });
  };

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('create_organization', {
      p_name: v.name,
      p_legal_name: v.legalName || undefined,
      p_tax_id: v.taxId || undefined,
      p_currency: v.currency,
      p_timezone: v.timezone,
    });
    if (rpcError) {
      setError(errorMessage(rpcError));
      return;
    }
    await enter(data.id);
  });

  const createDemo = async () => {
    setError(null);
    setDemoLoading(true);
    const { data, error: rpcError } = await supabase.rpc('create_demo_organization');
    setDemoLoading(false);
    if (rpcError) {
      setError(errorMessage(rpcError));
      return;
    }
    await enter(data.id);
  };

  return (
    <div className="min-h-dvh bg-mist">
      <header className="flex h-14 items-center justify-between border-b border-line bg-white px-4 md:px-8">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-8" />
          <span className="font-semibold tracking-tight text-ink">{env.appName}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden max-w-[40vw] truncate text-sm text-zinc-500 sm:inline">{user?.email}</span>
          <Button variant="ghost" size="sm" icon={<LogOut className="size-4" aria-hidden />} onClick={() => void signOut()}>
            Salir
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 md:py-14">
        <h1 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          {orgs.length > 0 ? 'Crear otra organización' : 'Empecemos por tu organización'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-600">
          Una organización es tu empresa dentro del sistema: sus sucursales, depósitos, productos y equipo. Si te invitaron a una existente, abrí el
          enlace que te llegó por correo.
        </p>
        {orgs.length > 0 && (
          <Link to="/" className="mt-3 inline-block text-sm font-medium text-wine hover:underline">
            Volver a {orgs[0]?.name}
          </Link>
        )}

        {error && (
          <p role="alert" className="mt-6 rounded-[var(--radius-control)] border border-red-200 bg-danger-bg px-4 py-3 text-sm text-danger">
            {error}
          </p>
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="crear-org" className="rounded-[var(--radius-panel)] border border-line bg-white p-5 md:p-7">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-[var(--radius-control)] bg-wine-50 text-wine">
                <Building2 className="size-5" aria-hidden />
              </span>
              <h2 id="crear-org" className="text-base font-semibold text-ink">
                Crear mi organización
              </h2>
            </div>
            <p className="mt-3 text-sm text-zinc-600">
              Vas a ser su administrador. Creamos una sucursal y un depósito iniciales, unidades de medida y categorías de gastos que podés editar.
            </p>
            <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
              <Field label="Nombre comercial" error={errors.name?.message} required>
                {(f) => <Input {...f} autoComplete="organization" {...form.register('name')} />}
              </Field>
              <FormGrid>
                <Field label="Razón social" error={errors.legalName?.message}>
                  {(f) => <Input {...f} {...form.register('legalName')} />}
                </Field>
                <Field label="CUIT" error={errors.taxId?.message} hint="Opcional.">
                  {(f) => <Input {...f} inputMode="numeric" {...form.register('taxId')} />}
                </Field>
                <Field label="Moneda" error={errors.currency?.message} required>
                  {(f) => (
                    <Select {...f} {...form.register('currency')}>
                      <option value="ARS">Peso argentino (ARS)</option>
                      <option value="USD">Dólar estadounidense (USD)</option>
                      <option value="UYU">Peso uruguayo (UYU)</option>
                      <option value="CLP">Peso chileno (CLP)</option>
                      <option value="PYG">Guaraní (PYG)</option>
                      <option value="BRL">Real (BRL)</option>
                      <option value="EUR">Euro (EUR)</option>
                    </Select>
                  )}
                </Field>
                <Field label="Zona horaria" error={errors.timezone?.message} required>
                  {(f) => (
                    <Select {...f} {...form.register('timezone')}>
                      {TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </FormGrid>
              <div className="pt-2">
                <Button type="submit" size="lg" loading={isSubmitting} className="w-full sm:w-auto">
                  Crear organización
                </Button>
              </div>
            </form>
          </section>

          <section aria-labelledby="demo-org" className="rounded-[var(--radius-panel)] bg-ink p-5 text-white md:p-7">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-[var(--radius-control)] bg-white/10">
                <FlaskConical className="size-5" aria-hidden />
              </span>
              <h2 id="demo-org" className="text-base font-semibold">
                Explorar con datos de demostración
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">
              Creamos una organización separada con productos, clientes, proveedores, compras, ventas y 90 días de movimientos ficticios. Queda marcada
              como demostración en todo momento y la podés eliminar desde Configuración.
            </p>
            <ul className="mt-4 space-y-1.5 text-sm text-zinc-400">
              <li>3 sucursales y 4 depósitos</li>
              <li>28 productos con stock, lotes y vencimientos</li>
              <li>Pedidos, órdenes de compra y una transferencia en curso</li>
            </ul>
            <Button variant="secondary" size="lg" className="mt-6 w-full sm:w-auto" loading={demoLoading} onClick={createDemo}>
              Crear demostración
            </Button>
          </section>
        </div>
      </main>
    </div>
  );
}
