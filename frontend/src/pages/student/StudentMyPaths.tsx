// A42 PATH002-PATH024 — the learner's view of their learning paths: every step with what unlocks it (prerequisites, order, score, release date, attendance, competency), optional vs mandatory, assigned and remedial paths, revision recommendations, goals and the completion certificate.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { STUDENT_LINKS_A24 } from "../../lib/student-links";

type Path = { id: string; title: string; description: string | null };
type Step = {
  stepId: string;
  unitId: string;
  mandatory: boolean;
  completed: boolean;
  credited: boolean;
  status: "completed" | "available" | "locked";
  blockedBy: { code: string; detail: string }[];
  releasesAt: string | null;
};
type Mand = {
  mandatoryTotal: number;
  mandatoryDone: number;
  progressPct: number;
  complete: boolean;
};
type Reco = { id: string; title: string; reason: string; kind: string };
type Goal = {
  id: string;
  title: string;
  status: string;
  targetDate: string | null;
  progress: {
    done: number;
    total: number;
    pct: number;
    daysLeft: number | null;
    onTrack: boolean | null;
  };
};
type Assign = {
  id: string;
  pathId: string;
  title: string;
  source: string;
  reason: string | null;
  dueAt: string | null;
};

export default function StudentMyPaths() {
  const userName = useCurrentUserName();
  const [paths, setPaths] = useState<Path[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<string, { title: string; steps: Step[]; mand: Mand }>>(
    {},
  );
  const [recs, setRecs] = useState<Reco[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [assigned, setAssigned] = useState<Assign[]>([]);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDate, setGoalDate] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const fail = (e: unknown) => setErr((e as Error).message || "Something went wrong.");
  const loadAll = useCallback(() => {
    apiFetch<Path[]>("/learning-paths/mine").then(setPaths).catch(fail);
    apiFetch<{ items: Reco[]; saved: number }>("/registry-path42/recommendations/revision")
      .then((r) =>
        setRecs(
          (r.items as unknown as { unitId: string; title: string; reason: string }[]).map(
            (x, i) => ({
              id: String(i),
              title: `Revise ${x.title}`,
              reason: x.reason,
              kind: "revision",
            }),
          ),
        ),
      )
      .catch(() => undefined);
    apiFetch<Goal[]>("/registry-path42/goals")
      .then(setGoals)
      .catch(() => undefined);
    apiFetch<Assign[]>("/registry-path42/assignments/mine")
      .then(setAssigned)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadAll();
  }, [loadAll]);
  async function toggle(p: Path) {
    if (open === p.id) {
      setOpen(null);
      return;
    }
    setOpen(p.id);
    setErr("");
    try {
      const [s, m] = await Promise.all([
        apiFetch<{ title: string; steps: Step[] }>(`/registry-path42/paths/${p.id}/prerequisites`),
        apiFetch<Mand>(`/registry-path42/paths/${p.id}/mandatory`),
      ]);
      setSteps((o) => ({ ...o, [p.id]: { title: s.title, steps: s.steps, mand: m } }));
    } catch (e) {
      fail(e);
    }
  }
  async function claim(p: Path) {
    setErr("");
    setMsg("");
    try {
      const r = await apiFetch<{
        issued: boolean;
        reason?: string;
        certificate?: { code: string };
      }>(`/registry-path42/paths/${p.id}/certificate/claim`, { method: "POST" });
      setMsg(
        r.issued
          ? `Certificate issued. Code ${r.certificate?.code}.`
          : (r.reason ?? "Not eligible yet."),
      );
    } catch (e) {
      fail(e);
    }
  }
  async function addGoal(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await apiFetch("/registry-path42/goals", {
        method: "POST",
        body: JSON.stringify({
          title: goalTitle,
          targetDate: goalDate ? new Date(goalDate + "T00:00:00Z").toISOString() : undefined,
        }),
      });
      setGoalTitle("");
      setGoalDate("");
      loadAll();
    } catch (e2) {
      fail(e2);
    }
  }
  async function closeGoal(id: string, status: "achieved" | "dropped") {
    try {
      await apiFetch(`/registry-path42/goals/${id}/close`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      loadAll();
    } catch (e) {
      fail(e);
    }
  }
  const label = (s: Step) =>
    s.status === "completed"
      ? s.credited
        ? "Credited (RPL)"
        : "Completed"
      : s.status === "available"
        ? "Open"
        : "Locked";
  return (
    <PortalShell role="Student portal" links={STUDENT_LINKS_A24} userName={userName}>
      <h1 className="font-display text-2xl">My learning paths</h1>
      <p role="status" aria-live="polite" className="mt-2 text-sm text-forest">
        {msg}
      </p>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {assigned.length > 0 && (
        <PortalSection title="Assigned to you">
          <ul className="divide-y divide-line text-sm">
            {assigned.map((a) => (
              <li key={a.id} className="py-2">
                <strong>{a.title}</strong> <span className="text-ink/70">({a.source})</span>
                {a.reason && <div className="text-ink/70">{a.reason}</div>}
                {a.dueAt && <div>Due {new Date(a.dueAt).toLocaleDateString()}</div>}
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
      <PortalSection title="Paths">
        {paths.length === 0 && (
          <p className="text-sm text-ink/70">
            No learning paths are published for your programme yet.
          </p>
        )}
        <ul className="space-y-3">
          {paths.map((p) => {
            const d = steps[p.id];
            return (
              <li key={p.id} className="border border-line p-3">
                <button
                  type="button"
                  aria-expanded={open === p.id}
                  onClick={() => toggle(p)}
                  className="flex w-full items-center justify-between text-left font-medium"
                >
                  <span>{p.title}</span>
                  <span aria-hidden="true">{open === p.id ? "−" : "+"}</span>
                </button>
                {p.description && <p className="mt-1 text-sm text-ink/70">{p.description}</p>}
                {open === p.id && d && (
                  <div className="mt-3 space-y-3">
                    <div>
                      <div className="text-sm">
                        Mandatory steps: {d.mand.mandatoryDone} of {d.mand.mandatoryTotal} (
                        {d.mand.progressPct}%)
                      </div>
                      <progress
                        className="mt-1 w-full"
                        max={100}
                        value={d.mand.progressPct}
                        aria-label={`${p.title} progress`}
                      />
                    </div>
                    <ol className="divide-y divide-line text-sm">
                      {d.steps.map((s) => (
                        <li key={s.stepId} className="py-2">
                          <span className="font-medium">{s.unitId}</span> ·{" "}
                          {s.mandatory ? "Mandatory" : "Optional"} · <span>{label(s)}</span>
                          {s.status === "locked" && (
                            <ul className="ml-4 mt-1 list-disc text-ink/80">
                              {s.blockedBy.map((b, i) => (
                                <li key={i}>{b.detail}</li>
                              ))}
                              {s.releasesAt && (
                                <li>Opens {new Date(s.releasesAt).toLocaleDateString()}</li>
                              )}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ol>
                    {d.mand.complete && (
                      <button type="button" onClick={() => claim(p)} className="btn-primary">
                        Get my certificate
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </PortalSection>
      <PortalSection title="What to revise next">
        {recs.length === 0 ? (
          <p className="text-sm text-ink/70">Nothing to revise right now. Keep going.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {recs.map((r) => (
              <li key={r.id} className="py-2">
                <strong>{r.title}</strong>
                <div className="text-ink/70">{r.reason}</div>
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="My goals">
        <form onSubmit={addGoal} className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">
            Goal
            <input
              required
              minLength={3}
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="input mt-1"
            />
          </label>
          <label className="text-sm font-medium">
            Target date
            <input
              type="date"
              value={goalDate}
              onChange={(e) => setGoalDate(e.target.value)}
              className="input mt-1"
            />
          </label>
          <button className="btn-primary">Add goal</button>
        </form>
        <ul className="mt-3 divide-y divide-line text-sm">
          {goals.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <strong>{g.title}</strong> · {g.status}
                {g.targetDate && ` · by ${new Date(g.targetDate).toLocaleDateString()}`}
                {g.progress.total > 0 && ` · ${g.progress.done}/${g.progress.total} units`}
              </span>
              {g.status === "active" && (
                <span className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => closeGoal(g.id, "achieved")}
                    className="underline"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => closeGoal(g.id, "dropped")}
                    className="underline"
                  >
                    Drop
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
