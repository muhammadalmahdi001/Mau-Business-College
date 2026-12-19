// A32 EXM018,019,023,025,032,038,040,041,043,045,049,050 — examination operations console.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/exam-ops", label: "Exam operations" },
];
type Incident = {
  id: string;
  assessmentId: string;
  category: string;
  severity: string;
  description: string;
  status: string;
  location: string | null;
};
type TimeReq = {
  id: string;
  assessmentId: string;
  studentUserId: string;
  minutes: number;
  reason: string;
  status: string;
};
type Hold = {
  id: string;
  assessmentId: string;
  studentUserId: string;
  reasonCode: string;
  status: string;
};
type Exp = {
  id: string;
  assessmentId: string;
  kind: string;
  copies: number;
  reason: string;
  status: string;
};
type Entry = { id: string; kind: string; body: string; actorEmail: string; createdAt: string };
type Row = { at: string; source: string; userId: string; what: string };
type Review = {
  days: number;
  rating: string;
  reasons: string[];
  metrics: Record<string, number>;
  accessByKind: { kind: string; count: number }[];
};
type Policy = {
  maxExtraMinutes: number;
  secondApproverForTime: boolean;
  bankGrantsRequired: boolean;
  exportRequiresApproval: boolean;
  maxCopies: number;
  accessLogRetentionMonths: number;
  incidentRetentionMonths: number;
};
const send = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/exam-ops${path}`, { method, body: JSON.stringify(body) });
const ask = (q: string) => window.prompt(q) ?? "";

export default function AdminExamOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [times, setTimes] = useState<TimeReq[]>([]);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [exps, setExps] = useState<Exp[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [trail, setTrail] = useState<Entry[]>([]);
  const [audit, setAudit] = useState<Row[]>([]);
  const [aid, setAid] = useState("");
  const [f, setF] = useState({
    category: "malpractice",
    severity: "medium",
    description: "",
    level: "staff_only",
    releaseAt: "",
    studentUserId: "",
    minutes: "30",
    reason: "",
    reasonCode: "fees",
    kind: "print",
    copies: "1",
    userId: "",
    unitId: "",
    permission: "view",
  });
  const load = useCallback(async () => {
    try {
      const [i, t, h, e, p] = await Promise.all([
        apiFetch<Incident[]>("/exam-ops/incidents"),
        apiFetch<TimeReq[]>("/exam-ops/time-requests?status=pending"),
        apiFetch<Hold[]>("/exam-ops/result-holds?status=active"),
        apiFetch<Exp[]>("/exam-ops/exports?status=requested"),
        apiFetch<Policy>("/exam-ops/policy"),
      ]);
      setIncidents(i);
      setTimes(t);
      setHolds(h);
      setExps(e);
      setPolicy(p);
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
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Exam operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Work on one assessment">
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <label>
            Assessment ID
            <input className="input" value={aid} onChange={(e) => setAid(e.target.value)} />
          </label>
          <label>
            Student user ID
            <input
              className="input"
              value={f.studentUserId}
              onChange={(e) => setF({ ...f, studentUserId: e.target.value })}
            />
          </label>
          <label>
            Reason / description
            <input
              className="input"
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value, description: e.target.value })}
            />
          </label>
          <label>
            Incident kind
            <select
              className="input"
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value })}
            >
              {[
                "malpractice",
                "impersonation",
                "technical_failure",
                "disruption",
                "illness",
                "paper_error",
                "other",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Severity
            <select
              className="input"
              value={f.severity}
              onChange={(e) => setF({ ...f, severity: e.target.value })}
            >
              {["low", "medium", "high", "critical"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Extra minutes
            <input
              className="input"
              value={f.minutes}
              onChange={(e) => setF({ ...f, minutes: e.target.value })}
            />
          </label>
          <label>
            Paper open to
            <select
              className="input"
              value={f.level}
              onChange={(e) => setF({ ...f, level: e.target.value })}
            >
              {["staff_only", "invigilators", "open_to_candidates"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Paper opens at
            <input
              type="datetime-local"
              className="input"
              value={f.releaseAt}
              onChange={(e) => setF({ ...f, releaseAt: e.target.value })}
            />
          </label>
          <label>
            Withhold reason
            <select
              className="input"
              value={f.reasonCode}
              onChange={(e) => setF({ ...f, reasonCode: e.target.value })}
            >
              {["fees", "integrity_case", "missing_attendance", "documents", "other"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Print or export
            <select
              className="input"
              value={f.kind}
              onChange={(e) => setF({ ...f, kind: e.target.value })}
            >
              <option>print</option>
              <option>export</option>
            </select>
          </label>
          <label>
            Copies
            <input
              className="input"
              value={f.copies}
              onChange={(e) => setF({ ...f, copies: e.target.value })}
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button
            className="btn-primary"
            disabled={!aid}
            onClick={() =>
              void act(() =>
                send("/incidents", {
                  assessmentId: aid,
                  category: f.category,
                  severity: f.severity,
                  description: f.description,
                }),
              )
            }
          >
            Report incident
          </button>
          <button
            className="btn-primary"
            disabled={!aid || !f.studentUserId}
            onClick={() =>
              void act(() =>
                send("/time-requests", {
                  assessmentId: aid,
                  studentUserId: f.studentUserId,
                  minutes: Number(f.minutes),
                  reason: f.reason,
                }),
              )
            }
          >
            Request extra time
          </button>
          <button
            className="btn-primary"
            disabled={!aid}
            onClick={() =>
              void act(() =>
                send(
                  `/restriction/${aid}`,
                  {
                    level: f.level,
                    releaseAt: f.releaseAt ? new Date(f.releaseAt).toISOString() : null,
                  },
                  "PUT",
                ),
              )
            }
          >
            Set paper access
          </button>
          <button
            className="btn-primary"
            disabled={!aid || !f.studentUserId}
            onClick={() =>
              void act(() =>
                send("/result-holds", {
                  assessmentId: aid,
                  studentUserId: f.studentUserId,
                  reasonCode: f.reasonCode,
                  note: f.reason || null,
                }),
              )
            }
          >
            Withhold result
          </button>
          <button
            className="btn-primary"
            disabled={!aid}
            onClick={() =>
              void act(() =>
                send("/exports", {
                  assessmentId: aid,
                  kind: f.kind,
                  copies: Number(f.copies),
                  reason: f.reason,
                }),
              )
            }
          >
            Request {f.kind}
          </button>
          <button
            className="underline"
            disabled={!aid}
            onClick={() =>
              void act(async () => setAudit(await apiFetch<Row[]>(`/exam-ops/audit-trail/${aid}`)))
            }
          >
            Audit trail
          </button>
        </div>
        {audit.length > 0 && (
          <ul className="mt-2 text-sm">
            {audit.map((a, n) => (
              <li key={n} className="border-b border-line py-1">
                {new Date(a.at).toLocaleString()} · {a.source} · {a.what} · {a.userId}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Incidents">
        <ul className="text-sm">
          {incidents.map((i) => (
            <li key={i.id} className="border-b border-line py-1">
              <Badge
                tone={i.severity === "critical" || i.severity === "high" ? "danger" : "neutral"}
              >
                {i.severity}
              </Badge>{" "}
              {i.category.replace("_", " ")} · {i.status} — {i.description}
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const kind = ask("Record kind: note, evidence, interview, finding or outcome");
                  const body = kind ? ask("Record") : "";
                  if (kind && body)
                    await act(() => send(`/incidents/${i.id}/entries`, { kind, body }));
                }}
              >
                Add record
              </button>
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(async () =>
                    setTrail(await apiFetch<Entry[]>(`/exam-ops/incidents/${i.id}/trail`)),
                  )
                }
              >
                Trail
              </button>
              {i.status !== "resolved" ? (
                <button
                  className="ml-2 underline"
                  onClick={async () => {
                    const r = ask("Resolution");
                    if (r) await act(() => send(`/incidents/${i.id}/close`, { resolution: r }));
                  }}
                >
                  Close
                </button>
              ) : (
                <button
                  className="ml-2 underline"
                  onClick={async () => {
                    const r = ask("Why reopen?");
                    if (r) await act(() => send(`/incidents/${i.id}/reopen`, { reason: r }));
                  }}
                >
                  Reopen
                </button>
              )}
            </li>
          ))}
          {incidents.length === 0 && <li className="text-ink/50">No incidents.</li>}
        </ul>
        {trail.length > 0 && (
          <ul className="mt-2 text-sm">
            {trail.map((t) => (
              <li key={t.id} className="border-b border-line py-1">
                {new Date(t.createdAt).toLocaleString()} · {t.kind} · {t.actorEmail} — {t.body}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Waiting for a decision">
        <ul className="text-sm">
          {times.map((t) => (
            <li key={t.id} className="border-b border-line py-1">
              Extra time {t.minutes} min · {t.reason}
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() => send(`/time-requests/${t.id}/decide`, { approve: true }))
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
                      send(`/time-requests/${t.id}/decide`, { approve: false, note: n }),
                    );
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {exps.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              {x.kind} × {x.copies} · {x.reason}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/exports/${x.id}/decide`, { approve: true }))}
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() => send(`/exports/${x.id}/decide`, { approve: false, note: n }));
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {times.length + exps.length === 0 && <li className="text-ink/50">Nothing waiting.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Withheld results">
        <ul className="text-sm">
          {holds.map((h) => (
            <li key={h.id} className="border-b border-line py-1">
              {h.studentUserId} · <Badge tone="warn">{h.reasonCode}</Badge>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why release?");
                  if (n) await act(() => send(`/result-holds/${h.id}/release`, { note: n }));
                }}
              >
                Release
              </button>
            </li>
          ))}
          {holds.length === 0 && <li className="text-ink/50">No withheld results.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Question-bank access">
        <form
          className="grid gap-2 sm:grid-cols-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() =>
              send("/bank-grants", {
                userId: f.userId,
                unitId: f.unitId,
                permission: f.permission,
              }),
            );
          }}
        >
          <input
            className="input"
            placeholder="User ID"
            value={f.userId}
            onChange={(e) => setF({ ...f, userId: e.target.value })}
            required
          />
          <input
            className="input"
            placeholder="Unit ID"
            value={f.unitId}
            onChange={(e) => setF({ ...f, unitId: e.target.value })}
            required
          />
          <select
            className="input"
            value={f.permission}
            onChange={(e) => setF({ ...f, permission: e.target.value })}
          >
            <option>view</option>
            <option>edit</option>
          </select>
          <button className="btn-primary">Grant</button>
        </form>
      </PortalSection>
      <PortalSection title="Security review and retention">
        <div className="flex gap-3 text-sm">
          <button
            className="underline"
            onClick={() =>
              void act(async () =>
                setReview(await apiFetch<Review>("/exam-ops/security-review?days=30")),
              )
            }
          >
            Run 30-day review
          </button>
          <button
            className="underline"
            onClick={() =>
              void act(async () => {
                const r = (await send("/retention/run", { dryRun: true })) as unknown as {
                  accessLogs: number;
                };
                window.alert(`${r.accessLogs} access-log rows are past retention.`);
              })
            }
          >
            Retention dry run
          </button>
        </div>
        {review && (
          <div className="text-sm">
            <p>
              Rating:{" "}
              <Badge
                tone={
                  review.rating === "good" ? "ok" : review.rating === "risk" ? "danger" : "warn"
                }
              >
                {review.rating}
              </Badge>
            </p>
            <ul>
              {review.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}
      </PortalSection>
      {policy && (
        <PortalSection title="Exam policy">
          <div className="grid gap-1 text-sm">
            {(
              ["secondApproverForTime", "bankGrantsRequired", "exportRequiresApproval"] as const
            ).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={policy[k]}
                  onChange={(e) =>
                    void act(() => send("/policy", { ...policy, [k]: e.target.checked }, "PUT"))
                  }
                />{" "}
                {k.replace(/([A-Z])/g, " $1").toLowerCase()}
              </label>
            ))}
            {(
              [
                "maxExtraMinutes",
                "maxCopies",
                "accessLogRetentionMonths",
                "incidentRetentionMonths",
              ] as const
            ).map((k) => (
              <label key={k}>
                {k.replace(/([A-Z])/g, " $1").toLowerCase()}{" "}
                <input
                  type="number"
                  className="input w-24"
                  defaultValue={policy[k]}
                  onBlur={(e) =>
                    void act(() =>
                      send("/policy", { ...policy, [k]: Number(e.target.value) }, "PUT"),
                    )
                  }
                />
              </label>
            ))}
          </div>
        </PortalSection>
      )}
    </PortalShell>
  );
}
