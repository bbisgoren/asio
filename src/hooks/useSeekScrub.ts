import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Süre çubuğu sürüklemesi: sürüklerken yalnızca yerel önizleme gösterilir,
 * bırakınca tek bir seek gönderilir. Klavye değişiklikleri hemen uygulanır.
 */
export function useSeekScrub(
  positionMs: number,
  trackKey: string | undefined,
  onSeek: (ms: number) => void
) {
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const valueRef = useRef<number | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;

  const finish = useCallback((commit: boolean) => {
    detachRef.current?.();
    detachRef.current = null;
    const value = valueRef.current;
    draggingRef.current = false;
    valueRef.current = null;
    setPreviewMs(null);
    if (commit && value !== null) onSeekRef.current(value);
  }, []);

  // Sürüklerken şarkı değişirse eski konum yeni şarkıya uygulanmaz
  useEffect(() => () => finish(false), [trackKey, finish]);

  const onPointerDown = () => {
    finish(false);
    draggingRef.current = true;
    // Bırakma çubuğun dışında da olabilir
    const up = () => finish(true);
    const cancel = () => finish(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    detachRef.current = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
    };
  };

  const onChange = (ms: number) => {
    if (!draggingRef.current) {
      onSeekRef.current(ms);
      return;
    }
    valueRef.current = ms;
    setPreviewMs(ms);
  };

  return { displayMs: previewMs ?? positionMs, onPointerDown, onChange };
}
