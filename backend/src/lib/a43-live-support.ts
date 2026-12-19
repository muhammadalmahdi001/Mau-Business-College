// A43 LIVE — re-exports the live core and adds the join-window rule used by several services.
export * from "./a43-live-core.js";
export function joinStateOf(
  s: { scheduledAt: Date; durationMinutes: number; status: string; endedAt: Date | null },
  now: Date,
): "early" | "open" | "live" | "ended" | "cancelled" {
  if (s.status === "CANCELLED") return "cancelled";
  if (s.status === "ENDED" || s.endedAt) return "ended";
  const start = s.scheduledAt.getTime(),
    end = start + s.durationMinutes * 60_000 + 30 * 60_000;
  if (now.getTime() < start - 10 * 60_000) return "early";
  if (now.getTime() > end) return "ended";
  return s.status === "LIVE" ? "live" : "open";
}
