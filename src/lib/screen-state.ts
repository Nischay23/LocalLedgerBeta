/** Screen states demonstrated in Batch B (loading, empty, error, stale, disconnected, denied). */
export const SCREEN_STATES = [
  "ready",
  "loading",
  "empty",
  "error",
  "stale",
  "disconnected",
  "denied",
] as const;

export type ScreenState = (typeof SCREEN_STATES)[number];
export type ProblemState = Exclude<ScreenState, "ready">;

export const SCREEN_STATE_LABELS: Record<ScreenState, string> = {
  ready: "Ready",
  loading: "Loading",
  empty: "Empty",
  error: "Error",
  stale: "Stale data",
  disconnected: "Disconnected",
  denied: "Permission denied",
};

/** Reads the ?state= query value; anything unknown falls back to "ready". */
export function parseScreenState(value: string | string[] | undefined): ScreenState {
  const first = Array.isArray(value) ? value[0] : value;
  return (SCREEN_STATES as readonly string[]).includes(first ?? "")
    ? (first as ScreenState)
    : "ready";
}
