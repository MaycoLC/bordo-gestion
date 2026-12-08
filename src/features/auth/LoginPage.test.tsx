import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

const signInWithPassword = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signInWithPassword } } }));
vi.mock('./AuthProvider', () => ({ useAuth: () => ({ user: null, loading: false }) }));

const { default: LoginPage } = await import('./LoginPage');

function Where() {
  const loc = useLocation();
  return <p>Destino: {loc.pathname}</p>;
}

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/ingresar" element={<LoginPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => signInWithPassword.mockReset());

describe('Ingreso', () => {
  it('valida en el cliente antes de llamar al servidor y conecta el error con el campo', async () => {
    renderAt('/ingresar');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    const email = screen.getByLabelText(/Email/);
    expect(await screen.findByText('Ingresá un email válido.')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Ingresá un email válido.');
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('muestra un mensaje claro si las credenciales son incorrectas', async () => {
    signInWithPassword.mockResolvedValue({ error: { name: 'AuthApiError', message: 'Invalid login credentials' } });
    renderAt('/ingresar');
    await userEvent.type(screen.getByLabelText(/Email/), '  Ana@Empresa.com ');
    await userEvent.type(screen.getByLabelText(/Contraseña/), 'incorrecta1');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El email o la contraseña no son correctos.');
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'ana@empresa.com', password: 'incorrecta1' });
  });

  it('al ingresar vuelve a la ruta interna pedida', async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    renderAt('/ingresar?next=%2Finventario%2Fmovimientos');
    await userEvent.type(screen.getByLabelText(/Email/), 'ana@empresa.com');
    await userEvent.type(screen.getByLabelText(/Contraseña/), 'correcta123');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    await waitFor(() => expect(screen.getByText('Destino: /inventario/movimientos')).toBeInTheDocument());
  });

  it('ignora un next externo (sin redirección abierta)', async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    renderAt('/ingresar?next=%2F%2Fsitio-externo.test');
    await userEvent.type(screen.getByLabelText(/Email/), 'ana@empresa.com');
    await userEvent.type(screen.getByLabelText(/Contraseña/), 'correcta123');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    await waitFor(() => expect(screen.getByText('Destino: /')).toBeInTheDocument());
  });
});
