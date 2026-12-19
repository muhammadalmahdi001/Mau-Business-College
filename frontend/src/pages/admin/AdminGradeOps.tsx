// A32 GRD014,024,025,033-037,039,040 — grading operations console.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/grade-ops", label: "Grade operations" },
];
type Over = {
  id: string;
  submissionId: string;
  oldScore: number | null;
  newScore: number;
  reason: string;
  status: string;
};
type Cons = {
  id: string;
  assessmentId: string;
  studentUserId: string;
  kind: string;
  evidenceNote: string;
  status: string;
};
type Reopen = { id: string; assessmentId: string; reason: string; status: string };
type Preview = {
  id: string;
  rowCount: number;
  okCount: number;
  errorCount: number;
  errors: { line: number; studentNumber: string; message: string }[];
};
type Cand = {
  passPercent: number;
  items: { id: string; studentUserId: string; score: number; reviewed: boolean }[];
};
type Missing = {
  studentUserId: string;
  studentNumber: string;
  fullName: string;
  treatment: string | null;
}[];
type Recon = { checked: number; issues: { id: string | null; issue: string }[] };
type LockRep = { locked: boolean; lockedBy: string | null; changedAfterLock: string[] };
const send = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/grade-ops${path}`, { method, body: JSON.stringify(body) });
const ask = (q: string) => window.prompt(q) ?? "";

export default function AdminGradeOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [over, setOver] = useState<Over[]>([]);
  const [cons, setCons] = useState<Cons[]>([]);
  const [reo, setReo] = useState<Reopen[]>([]);
  const [aid, setAid] = useState("");
  const [csv, setCsv] = useState("");
  const [prev, setPrev] = useState<Preview | null>(null);
  const [cand, setCand] = useState<Cand | null>(null);
  const [miss, setMiss] = useState<Missing | null>(null);
  const [rec, setRec] = useState<Recon | null>(null);
  const [lock, setLock] = useState<LockRep | null>(null);
  const [f, setF] = useState({
    submissionId: "",
    newScore: "",
    reason: "",
    studentUserId: "",
    caseId: "",
    effect: "hold",
    cap: "50",
    attempt: "",
  });
  const load = useCallback(async () => {
    try {
      const [o, c, r] = await Promise.all([
        apiFetch<Over[]>("/grade-ops/overrides?status=pending"),
        apiFetch<Cons[]>("/grade-ops/considerations?status=pending"),
        apiFetch<Reopen[]>("/grade-ops/reopenings?status=pending"),
      ]);
      setOver(o);
      setCons(c);
      setReo(r);
      setErr(null);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      setErr(null);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "That did not work.");
    }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Grade operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Assessment tools">
        <label className="text-sm">
          Assessment ID
          <input className="input" value={aid} onChange={(e) => setAid(e.target.value)} />
        </label>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          <button
            className="underline"
            disabled={!aid}
            onClick={() =>
              void act(async () =>
                setRec(await apiFetch<Recon>(`/grade-ops/reconcile/assessment/${aid}`)),
              )
            }
          >
            Reconcile
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={() =>
              void act(async () => setCand(await apiFetch<Cand>(`/grade-ops/borderline/${aid}`)))
            }
          >
            Borderline marks
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={() =>
              void act(async () => setMiss(await apiFetch<Missing>(`/grade-ops/missing/${aid}`)))
            }
          >
            Missing work
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={() =>
              void act(async () =>
                setLock(await apiFetch<LockRep>(`/grade-ops/locks/${aid}/report`)),
              )
            }
          >
            Lock report
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={async () => {
              const r = ask("Why lock grades?");
              if (r) await act(() => send(`/locks/${aid}`, { reason: r }));
            }}
          >
            Lock
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={() => void act(() => send(`/locks/${aid}`, {}, "DELETE"))}
          >
            Unlock
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={async () => {
              const r = ask("Why must approved grades be reopened?");
              if (r) await act(() => send("/reopenings", { assessmentId: aid, reason: r }));
            }}
          >
            Request reopening
          </button>
        </div>
        {rec && (
          <div className="mt-2 text-sm">
            <p>{rec.checked} submissions checked.</p>
            <ul>
              {rec.issues.map((i, n) => (
                <li key={n} className="border-b border-line py-1">
                  {i.id ?? "assessment"} — {i.issue}
                </li>
              ))}
              {rec.issues.length === 0 && <li className="text-ink/50">No problems found.</li>}
            </ul>
          </div>
        )}
        {lock && (
          <p className="mt-2 text-sm">
            <Badge tone={lock.locked ? "warn" : "neutral"}>
              {lock.locked ? `locked by ${lock.lockedBy}` : "not locked"}
            </Badge>{" "}
            {lock.changedAfterLock.length} mark(s) changed after the lock.
          </p>
        )}
        {cand && (
          <ul className="mt-2 text-sm">
            {cand.items.map((c) => (
              <li key={c.id} className="border-b border-line py-1">
                {c.studentUserId} · {c.score} (pass {cand.passPercent}%){" "}
                {c.reviewed ? (
                  <Badge tone="ok">reviewed</Badge>
                ) : (
                  <>
                    <button
                      className="ml-2 underline"
                      onClick={async () => {
                        const n = ask("New mark (up to the pass mark)");
                        const note = n ? ask("Reason") : "";
                        if (n && note)
                          await act(() =>
                            send(`/borderline/${c.id}/review`, {
                              decision: "raise",
                              newScore: Number(n),
                              note,
                            }),
                          );
                      }}
                    >
                      Raise
                    </button>
                    <button
                      className="ml-2 underline"
                      onClick={async () => {
                        const note = ask("Reason for keeping");
                        if (note)
                          await act(() =>
                            send(`/borderline/${c.id}/review`, { decision: "keep", note }),
                          );
                      }}
                    >
                      Keep
                    </button>
                  </>
                )}
              </li>
            ))}
            {cand.items.length === 0 && <li className="text-ink/50">No borderline marks.</li>}
          </ul>
        )}
        {miss && (
          <ul className="mt-2 text-sm">
            {miss.map((m) => (
              <li key={m.studentUserId} className="border-b border-line py-1">
                {m.studentNumber} {m.fullName} · {m.treatment ?? "not treated"}
                {(["zero", "excused", "deferred", "incomplete"] as const).map((t) => (
                  <button
                    key={t}
                    className="ml-2 underline"
                    onClick={async () => {
                      const r = ask(`Reason for "${t}"`);
                      if (r)
                        await act(async () => {
                          await send("/missing", {
                            assessmentId: aid,
                            studentUserId: m.studentUserId,
                            treatment: t,
                            reason: r,
                          });
                          setMiss(await apiFetch<Missing>(`/grade-ops/missing/${aid}`));
                        });
                    }}
                  >
                    {t}
                  </button>
                ))}
              </li>
            ))}
            {miss.length === 0 && <li className="text-ink/50">Nobody is missing work.</li>}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Import marks (CSV with student number, score, feedback)">
        <textarea
          aria-label="Csv"
          className="input h-28 w-full"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={"student number,score,feedback\nS001,45,Good"}
        />
        <div className="mt-2 flex gap-3 text-sm">
          <button
            className="btn-primary"
            disabled={!aid || !csv}
            onClick={() =>
              void act(async () =>
                setPrev(
                  await apiFetch<Preview>("/grade-ops/imports/preview", {
                    method: "POST",
                    body: JSON.stringify({ assessmentId: aid, csv }),
                  }),
                ),
              )
            }
          >
            Preview
          </button>
          {prev && prev.okCount > 0 && (
            <button
              className="btn-primary"
              onClick={() =>
                void act(async () => {
                  await send(`/imports/${prev.id}/commit`, { allowPartial: prev.errorCount > 0 });
                  setPrev(null);
                  setCsv("");
                })
              }
            >
              Apply {prev.okCount} valid row(s)
            </button>
          )}
        </div>
        {prev && (
          <div className="mt-2 text-sm">
            <p>
              {prev.rowCount} rows · {prev.okCount} valid · {prev.errorCount} with errors
            </p>
            <ul>
              {prev.errors.map((e) => (
                <li key={e.line} className="border-b border-line py-1">
                  Line {e.line} {e.studentNumber} — {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Per-student actions">
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <label>
            Submission ID
            <input className="input" value={f.submissionId} onChange={set("submissionId")} />
          </label>
          <label>
            New mark
            <input className="input" value={f.newScore} onChange={set("newScore")} />
          </label>
          <label>
            Reason / evidence
            <input className="input" value={f.reason} onChange={set("reason")} />
          </label>
          <label>
            Student user ID
            <input className="input" value={f.studentUserId} onChange={set("studentUserId")} />
          </label>
          <label>
            Integrity case ID
            <input className="input" value={f.caseId} onChange={set("caseId")} />
          </label>
          <label>
            Effect
            <select className="input" value={f.effect} onChange={set("effect")}>
              {["hold", "zero", "cap", "none"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Cap %<input className="input" value={f.cap} onChange={set("cap")} />
          </label>
          <label>
            Reassessment mark
            <input className="input" value={f.attempt} onChange={set("attempt")} />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/overrides", {
                  submissionId: f.submissionId,
                  newScore: Number(f.newScore),
                  reason: f.reason,
                }),
              )
            }
          >
            Override mark
          </button>
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/integrity-links", {
                  submissionId: f.submissionId,
                  caseId: f.caseId,
                  effect: f.effect,
                  capPercent: f.effect === "cap" ? Number(f.cap) : null,
                }),
              )
            }
          >
            Link to integrity case
          </button>
          <button
            className="btn-primary"
            disabled={!aid}
            onClick={() =>
              void act(() =>
                send("/reassessments", {
                  assessmentId: aid,
                  studentUserId: f.studentUserId,
                  attemptScore: Number(f.attempt),
                }),
              )
            }
          >
            Record reassessment
          </button>
          <button
            className="btn-primary"
            disabled={!aid}
            onClick={() =>
              void act(() =>
                send("/considerations", {
                  assessmentId: aid,
                  studentUserId: f.studentUserId,
                  kind: "illness",
                  evidenceNote: f.reason,
                }),
              )
            }
          >
            Special consideration
          </button>
        </div>
      </PortalSection>
      <PortalSection title="Waiting for a decision">
        <ul className="text-sm">
          {over.map((o) => (
            <li key={o.id} className="border-b border-line py-1">
              Override {o.oldScore ?? "—"} → {o.newScore} · {o.reason}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/overrides/${o.id}/decide`, { approve: true }))}
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() => send(`/overrides/${o.id}/decide`, { approve: false, note: n }));
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {cons.map((c) => (
            <li key={c.id} className="border-b border-line py-1">
              Special consideration · {c.kind} · {c.evidenceNote}
              {(["resit", "exclude", "extension"] as const).map((x) => (
                <button
                  key={x}
                  className="ml-2 underline"
                  onClick={() =>
                    void act(() =>
                      send(`/considerations/${c.id}/decide`, { approve: true, outcome: x }),
                    )
                  }
                >
                  Approve: {x}
                </button>
              ))}
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() =>
                      send(`/considerations/${c.id}/decide`, { approve: false, note: n }),
                    );
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {reo.map((r) => (
            <li key={r.id} className="border-b border-line py-1">
              Reopen approved grades · {r.reason}
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() => send(`/reopenings/${r.id}/decide`, { approve: true }))
                }
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() =>
                      send(`/reopenings/${r.id}/decide`, { approve: false, note: n }),
                    );
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {over.length + cons.length + reo.length === 0 && (
            <li className="text-ink/50">Nothing waiting.</li>
          )}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
