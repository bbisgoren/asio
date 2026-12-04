import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Seek bar scrubbing: shows a local preview while dragging,
 * and sends a single seek on release. Keyboard changes apply immediately.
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

  // If the track changes while dragging, do not apply the old position to the new track
  useEffect(() => () => finish(false), [trackKey, finish]);

  const onPointerDown = () => {
    finish(false);
    draggingRef.current = true;
    // Pointer release may happen outside the bar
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
