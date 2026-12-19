// A34 STU043 — the learner device's offline queue (UNTESTED in a browser: see the register note). Changes made without a connection wait in localStorage and are sent to /student-hub/sync when the connection returns; the server de-duplicates by clientOpId, so a retry after a half-finished sync is safe.
import { apiFetch } from "./api";
export type QueuedOp = {
  clientOpId: string;
  kind: "lesson_complete" | "reflection_add" | "goal_progress" | "self_assessment";
  clientTime: string;
  payload: Record<string, unknown>;
};
const KEY = "a34.offlineQueue";
const read = (): QueuedOp[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as QueuedOp[];
  } catch {
    return [];
  }
};
const write = (q: QueuedOp[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(q.slice(-200)));
  } catch {
    /* storage full or blocked: the change stays online-only */
  }
};
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const pendingCount = () => read().length;
export function enqueue(kind: QueuedOp["kind"], payload: Record<string, unknown>): QueuedOp {
  const op = { clientOpId: newId(), kind, clientTime: new Date().toISOString(), payload };
  write([...read(), op]);
  return op;
}
export async function flush(): Promise<{
  sent: number;
  applied: number;
  rejected: number;
  conflicts: number;
}> {
  const q = read();
  if (!q.length || (typeof navigator !== "undefined" && !navigator.onLine))
    return { sent: 0, applied: 0, rejected: 0, conflicts: 0 };
  let applied = 0,
    rejected = 0,
    conflicts = 0,
    sent = 0;
  const keep: QueuedOp[] = [];
  for (let i = 0; i < q.length; i += 50) {
    const batch = q.slice(i, i + 50);
    try {
      const r = await apiFetch<{
        results: { clientOpId: string; status: string }[];
        applied: number;
        rejected: number;
        conflicts: number;
      }>("/student-hub/sync", { method: "POST", body: JSON.stringify({ ops: batch }) });
      sent += batch.length;
      applied += r.applied;
      rejected += r.rejected;
      conflicts += r.conflicts;
    } catch {
      keep.push(...batch);
    } // network or server trouble: keep them for the next try
  }
  write(keep);
  return { sent, applied, rejected, conflicts };
}
export function startAutoFlush() {
  if (typeof window === "undefined") return () => undefined;
  const on = () => void flush();
  window.addEventListener("online", on);
  const t = setInterval(on, 60_000);
  return () => {
    window.removeEventListener("online", on);
    clearInterval(t);
  };
}
