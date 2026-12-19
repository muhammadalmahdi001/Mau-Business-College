// What a person has done in the lab, read from the lab's own records (their saved attempts and their submitted work).
import { listWork, runService, ApiError } from "./api.js";

export async function loadAttempts(model) {
  const work = await listWork();
  return work
    .map((w) => ({
      ex: model.byId.get(w.id),
      attempts: w.attempts,
      lastAt: w.lastAt,
      lastInput: w.lastInput,
    }))
    .filter((a) => a.ex && !a.ex.unlisted)
    .sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
}
/** Submitted work, grouped by exercise: the portfolio manifest lists one entry per version. */
export async function loadPortfolio(model) {
  let result;
  try {
    ({ result } = await runService("EVL-010", { action: "export" }));
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) return { tasks: [], manifest: null };
    throw e;
  } // 422 = nothing submitted yet
  const tasks = new Map();
  for (const e of result.manifest?.entries || []) {
    if (e.kind !== "submission") continue;
    const [id, v] = String(e.ref).split("#v"),
      t = tasks.get(id) || { id, ex: model.byId.get(id) || null, versions: 0, status: e.status };
    t.versions = Math.max(t.versions, Number(v) || 1);
    t.status = e.status;
    tasks.set(id, t);
  }
  return { tasks: [...tasks.values()], manifest: result.manifest };
}
export async function loadTask(id) {
  return (await runService("EVL-004", { action: "list", taskId: id })).result;
}
export async function submitWork(ex, values, result, note) {
  const content =
    `${ex.title}\nArea: ${ex.area}\nRun on: ${new Date().toISOString()}\n\nInputs\n${JSON.stringify(values, null, 2)}\n\nResult\n${JSON.stringify(result, null, 2)}`.slice(
      0,
      190000,
    );
  return (
    await runService("EVL-004", {
      action: "submit",
      taskId: ex.id,
      content,
      note: note || `Submitted from ${ex.title}`.slice(0, 120),
    })
  ).result;
}
export const statusKind = (s) =>
  /^competent$/i.test(s) ? "good" : /not|resubmit|return|reject/i.test(s) ? "warn" : "neutral";
export async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        try {
          out[k] = await fn(items[k]);
        } catch {
          out[k] = null;
        }
      }
    }),
  );
  return out;
}
