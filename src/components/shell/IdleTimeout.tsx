import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthProvider';
import { useOrg } from '@/features/org/OrgProvider';

const WARNING_MS = 60_000;
/** Compartido entre pestañas: la actividad en una mantiene viva la sesión en todas. */
const SHARED_KEY = 'bordo.lastActivity';
const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Cierra la sesión tras el tiempo de inactividad configurado en la
 * organización (Configuración → Seguridad). Avisa un minuto antes.
 */
export function IdleTimeout() {
  const { settings } = useOrg();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const minutes = settings?.session_timeout_minutes ?? 0;
  const lastActivity = useRef(0);
  const [warning, setWarning] = useState(false);
  const [remaining, setRemaining] = useState(60);

  useEffect(() => {
    if (!minutes) return;
    const limit = minutes * 60_000;
    lastActivity.current = Date.now();
    let lastWrite = 0;
    const mark = () => {
      const now = Date.now();
      lastActivity.current = now;
      if (now - lastWrite > 5000) {
        lastWrite = now;
        localStorage.setItem(SHARED_KEY, String(now));
      }
    };
    ACTIVITY.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = window.setInterval(() => {
      const shared = Number(localStorage.getItem(SHARED_KEY)) || 0;
      const idle = Date.now() - Math.max(lastActivity.current, shared);
      if (idle >= limit) {
        window.clearInterval(timer);
        setWarning(false);
        void signOut().then(() => navigate('/ingresar?motivo=inactividad', { replace: true }));
      } else if (idle >= limit - WARNING_MS) {
        setWarning(true);
        setRemaining(Math.ceil((limit - idle) / 1000));
      } else {
        setWarning(false);
      }
    }, 1000);
    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, mark));
      window.clearInterval(timer);
    };
  }, [minutes, signOut, navigate]);

  return (
    <Dialog
      open={warning}
      onClose={() => {
        lastActivity.current = Date.now();
        setWarning(false);
      }}
      title="¿Seguís ahí?"
      size="sm"
      footer={
        <Button
          onClick={() => {
            lastActivity.current = Date.now();
            setWarning(false);
          }}
        >
          Seguir conectado
        </Button>
      }
    >
      <p className="text-sm text-graphite" aria-live="polite">
        Por seguridad, la sesión se va a cerrar en {remaining} segundos por inactividad.
      </p>
    </Dialog>
  );
}
