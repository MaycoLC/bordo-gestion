import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from './Dialog';

function setup(onConfirm: () => Promise<unknown> | void) {
  const onClose = vi.fn();
  render(
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={onConfirm}
      title="Eliminar depósito"
      description="Se dará de baja «Depósito Norte». No se puede deshacer."
      confirmLabel="Eliminar depósito"
    />,
  );
  return { onClose };
}

describe('ConfirmDialog (acciones destructivas)', () => {
  it('nombra lo que se va a borrar y no actúa hasta confirmar', () => {
    const onConfirm = vi.fn();
    setup(onConfirm);
    expect(screen.getByText(/Depósito Norte/)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancelar cierra sin ejecutar', async () => {
    const onConfirm = vi.fn();
    const { onClose } = setup(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('confirmar ejecuta una vez y cierra', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const { onClose } = setup(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar depósito' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('si falla, queda abierto para reintentar', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('tiene stock'));
    const { onClose } = setup(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar depósito' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Eliminar depósito' })).toBeEnabled();
  });
});
