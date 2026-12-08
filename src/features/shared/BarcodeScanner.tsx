import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Callout } from '@/components/ui/feedback';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

function getDetector(): BarcodeDetectorCtor | null {
  return (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/** true si el dispositivo puede leer códigos con la cámara (API nativa del navegador). */
export function canScanWithCamera(): boolean {
  return Boolean(getDetector()) && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf'];

/**
 * Lector de códigos de barras con la cámara trasera, usando BarcodeDetector
 * (Chrome/Edge en Android, ChromeOS, macOS). En navegadores sin soporte se
 * informa y se puede usar un lector USB/Bluetooth, que escribe como un teclado.
 */
export function BarcodeScanner({ open, onClose, onDetected }: { open: boolean; onClose: () => void; onDetected: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const Detector = getDetector();
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no puede leer códigos con la cámara. Usá un lector de códigos (USB o Bluetooth) o escribí el código.');
      return;
    }
    setError(null);
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const detector = new Detector({ formats: FORMATS });

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = s;
        await video.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            const value = codes[0]?.rawValue?.trim();
            if (value) {
              navigator.vibrate?.(60);
              onDetected(value);
              return;
            }
          } catch {
            /* frame sin datos: se reintenta */
          }
          timer = window.setTimeout(tick, 200);
        };
        void tick();
      })
      .catch((e: unknown) => {
        const name = e instanceof DOMException ? e.name : '';
        setError(
          name === 'NotAllowedError'
            ? 'No diste permiso para usar la cámara. Habilitalo en la configuración del navegador para este sitio.'
            : 'No se pudo abrir la cámara del dispositivo.',
        );
      });

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onDetected]);

  return (
    <Dialog open={open} onClose={onClose} title="Escanear código" description="Apuntá la cámara al código de barras." size="sm">
      {error ? (
        <Callout tone="warn">{error}</Callout>
      ) : (
        <div className="relative overflow-hidden rounded-[var(--radius-control)] bg-ink">
          <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline aria-label="Vista de la cámara" />
          <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-wine-200/80" />
        </div>
      )}
    </Dialog>
  );
}
