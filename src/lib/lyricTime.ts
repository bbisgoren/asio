/** Leads by the duration of highlight transitions and scrolling. */
export const LEAD_MS = 150;
/** Caps forward estimation when the engine stops reporting (buffering, network). */
export const MAX_DRIFT_MS = 1500;

export function estimateTimeMs(reportedMs: number, elapsedMs: number): number {
  return reportedMs + Math.min(Math.max(0, elapsedMs), MAX_DRIFT_MS) + LEAD_MS;
}
