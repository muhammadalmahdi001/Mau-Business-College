// A41 GAM001/003/004/007/009/015 — a learner's own points, level, forgiving streak, optional challenges, goals and any new celebrations. Everything here can be hidden from Settings; nothing is shown to anyone else unless the learner opted in.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
type Summary = {
  total: number;
  level: number;
  next: number;
  toNext: number;
  pctToNext: number;
  recent: { source: string; points: number; reason: string | null }[];
};
type Streak = { enabled: boolean; current?: number; longest?: number; message?: string };
type Challenge = {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardPoints: number;
  state: string;
  joined: boolean;
  progress: number;
  completed: boolean;
};
type Celebration = {
  reduceMotion: boolean;
  items: { id: string; title: string; message: string }[];
};
export default function GrowthPanel() {
  const [sum, setSum] = useState<Summary | null>(null),
    [streak, setStreak] = useState<Streak | null>(null),
    [ch, setCh] = useState<Challenge[]>([]),
    [cel, setCel] = useState<Celebration | null>(null),
    [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    try {
      await apiFetch("/registry-gam41/points/sync", { method: "POST" });
    } catch {
      /* back-fill is best effort */
    }
    const [a, b, c, d] = await Promise.allSettled([
      apiFetch<Summary>("/registry-gam41/points/summary"),
      apiFetch<Streak>("/registry-gam41/streak"),
      apiFetch<Challenge[]>("/registry-gam41/challenges"),
      apiFetch<Celebration>("/registry-gam41/celebrations"),
    ]);
    if (a.status === "fulfilled") setSum(a.value);
    if (b.status === "fulfilled") setStreak(b.value);
    if (c.status === "fulfilled") setCh(c.value);
    if (d.status === "fulfilled") setCel(d.value);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = (path: string, ok: string) =>
    apiFetch(path, { method: "POST" })
      .then(() => {
        setMsg(ok);
        return load();
      })
      .catch((e: Error) => setMsg(e.message));
  if (!sum && !streak) return null;
  return (
    <section aria-label="Your progress" className="rounded-sm border border-line p-4 space-y-3">
      <h2 className="font-semibold">Your progress</h2>
      {cel && cel.items.length > 0 && (
        <div role="status" className={cel.reduceMotion ? "" : "animate-pulse"}>
          {cel.items.map((c) => (
            <p key={c.id} className="rounded bg-emerald-50 p-2">
              <strong>{c.title}</strong> {c.message}{" "}
              <button
                className="ml-2 underline text-sm"
                onClick={() =>
                  apiFetch("/registry-gam41/celebrations/seen", {
                    method: "POST",
                    body: JSON.stringify({ ids: [c.id] }),
                  })
                    .then(load)
                    .catch(() => undefined)
                }
              >
                Dismiss
              </button>
            </p>
          ))}
        </div>
      )}
      {sum && (
        <div>
          <p>
            Level {sum.level} · {sum.total} points
            {sum.toNext ? ` · ${sum.toNext} to level ${sum.level + 1}` : ""}
          </p>
          <div
            className="h-2 w-full rounded bg-slate-200"
            role="progressbar"
            aria-valuenow={sum.pctToNext}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-2 rounded bg-emerald-600" style={{ width: `${sum.pctToNext}%` }} />
          </div>
        </div>
      )}
      {streak?.enabled && (
        <p>
          {streak.message}
          {streak.longest ? ` Longest: ${streak.longest} days.` : ""}
        </p>
      )}
      {ch.length > 0 && (
        <div>
          <h3 className="font-medium">Optional challenges</h3>
          <ul className="space-y-2">
            {ch.map((c) => (
              <li key={c.id} className="rounded border border-line p-2 text-sm">
                <strong>{c.title}</strong> — {c.description}{" "}
                <span className="text-slate-600">
                  ({c.progress}/{c.target}, {c.rewardPoints} points)
                </span>
                {c.completed ? (
                  <span className="ml-2">Done</span>
                ) : c.joined ? (
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      act(`/registry-gam41/challenges/${c.id}/leave`, "You left the challenge.")
                    }
                  >
                    Leave
                  </button>
                ) : (
                  <button
                    className="ml-2 underline"
                    onClick={() => act(`/registry-gam41/challenges/${c.id}/join`, "Joined.")}
                  >
                    Join
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {sum && sum.recent.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">Recent points</summary>
          <ul className="text-sm">
            {sum.recent.map((r, i) => (
              <li key={i}>
                +{r.points} {r.reason ?? r.source}
              </li>
            ))}
          </ul>
        </details>
      )}
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
    </section>
  );
}
