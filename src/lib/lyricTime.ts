/** Vurgu geçişi ve kaydırma süresi kadar önden gidilir. */
export const LEAD_MS = 150;
/** Motor yanıt vermezse (arabellek, ağ) tahmin bu kadardan fazla ileri gitmez. */
export const MAX_DRIFT_MS = 1500;

export function estimateTimeMs(reportedMs: number, elapsedMs: number): number {
  return reportedMs + Math.min(Math.max(0, elapsedMs), MAX_DRIFT_MS) + LEAD_MS;
}
