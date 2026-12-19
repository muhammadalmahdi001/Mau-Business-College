// A32 ENR006-008,012-015,017-020,022,025,027-030 — enrolment operations: history, dates, restrictions, late requests, exceptions, audit access, allocation, transfer, sync, reconciliation, policy.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/enrolment-ops", label: "Enrolment operations" },
];
type Hold = {
  id: string;
  enrollmentId: string;
  studentNumber: string;
  studentName: string;
  unitCode: string;
  reasonCode: string;
  studentMessage: string;
  status: string;
};
type Late = {
  id: string;
  studentNumber: string;
  studentName: string;
  unitCode: string;
  semester: string;
  reason: string;
  status: string;
};
type Exc = {
  id: string;
  studentNumber: string;
  kind: string;
  reason: string;
  status: string;
  raisedById: string;
};
type Fail = {
  id: string;
  enrollmentId: string;
  target: string;
  action: string;
  errorMessage: string;
  attempts: number;
};
type Audit = {
  id: string;
  auditorEmail: string;
  purpose: string;
  expiresAt: string;
  active: boolean;
};
type Hist = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorEmail: string | null;
  source: string;
  createdAt: string;
};
type Policy = {
  blockWithdrawn: boolean;
  allowCompletedReadOnly: boolean;
  allowFailedReadOnly: boolean;
  enforceWindows: boolean;
  enforceHolds: boolean;
};
type Recon = {
  checked: number;
  issues: { enrollmentId: string; issue: string }[];
  totals: Record<string, number>;
};
const post = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/enrolment-ops${path}`, { method, body: JSON.stringify(body) });

export default function AdminEnrolmentOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [late, setLate] = useState<Late[]>([]);
  const [exc, setExc] = useState<Exc[]>([]);
  const [fails, setFails] = useState<Fail[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [recon, setRecon] = useState<Recon | null>(null);
  const [reasons, setReasons] = useState<{ code: string; label: string }[]>([]);
  const [hist, setHist] = useState<Hist[]>([]);
  const [eid, setEid] = useState("");
  const [f, setF] = useState({
    reasonCode: "fees",
    staffNote: "",
    status: "withdrawn",
    reason: "",
    startsAt: "",
    endsAt: "",
    cohortCode: "",
    classGroup: "",
    toCourseId: "",
    auditor: "",
    purpose: "",
    expires: "",
    courseId: "",
  });
  const load = useCallback(async () => {
    try {
      const [h, l, x, s, a, p, r] = await Promise.all([
        apiFetch<Hold[]>("/enrolment-ops/holds?status=active"),
        apiFetch<Late[]>("/enrolment-ops/late?status=pending"),
        apiFetch<Exc[]>("/enrolment-ops/exceptions?status=open"),
        apiFetch<Fail[]>("/enrolment-ops/sync/failures"),
        apiFetch<Audit[]>("/enrolment-ops/audit-access").catch(() => [] as Audit[]),
        apiFetch<Policy>("/enrolment-ops/policy"),
        apiFetch<{ code: string; label: string }[]>("/enrolment-ops/hold-reasons"),
      ]);
      setHolds(h);
      setLate(l);
      setExc(x);
      setFails(s);
      setAudit(a);
      setPolicy(p);
      setReasons(r);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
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
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  const iso = (d: string) => (d ? new Date(d).toISOString() : null);
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Enrolment operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Work on one enrolment">
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <label>
            Enrolment ID
            <input className="input" value={eid} onChange={(e) => setEid(e.target.value)} />
          </label>
          <label>
            Reason / note
            <input
              className="input"
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
            />
          </label>
          <label>
            New status
            <select
              className="input"
              value={f.status}
              onChange={(e) => setF({ ...f, status: e.target.value })}
            >
              {["in_progress", "completed", "failed", "withdrawn"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Access opens
            <input
              type="date"
              className="input"
              value={f.startsAt}
              onChange={(e) => setF({ ...f, startsAt: e.target.value })}
            />
          </label>
          <label>
            Access ends
            <input
              type="date"
              className="input"
              value={f.endsAt}
              onChange={(e) => setF({ ...f, endsAt: e.target.value })}
            />
          </label>
          <label>
            Restriction reason
            <select
              className="input"
              value={f.reasonCode}
              onChange={(e) => setF({ ...f, reasonCode: e.target.value })}
            >
              {reasons.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cohort
            <input
              className="input"
              value={f.cohortCode}
              onChange={(e) => setF({ ...f, cohortCode: e.target.value })}
            />
          </label>
          <label>
            Class group
            <input
              className="input"
              value={f.classGroup}
              onChange={(e) => setF({ ...f, classGroup: e.target.value })}
            />
          </label>
          <label>
            Move to course ID
            <input
              className="input"
              value={f.toCourseId}
              onChange={(e) => setF({ ...f, toCourseId: e.target.value })}
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button
            className="btn-primary"
            disabled={!eid}
            onClick={() =>
              void act(() => post(`/status/${eid}`, { to: f.status, reason: f.reason || null }))
            }
          >
            Change status
          </button>
          <button
            className="btn-primary"
            disabled={!eid}
            onClick={() =>
              void act(() =>
                post(`/window/${eid}`, { startsAt: iso(f.startsAt), endsAt: iso(f.endsAt) }, "PUT"),
              )
            }
          >
            Set dates
          </button>
          <button
            className="btn-primary"
            disabled={!eid}
            onClick={() =>
              void act(() =>
                post(`/holds/${eid}`, { reasonCode: f.reasonCode, staffNote: f.reason || null }),
              )
            }
          >
            Restrict access
          </button>
          <button
            className="btn-primary"
            disabled={!eid}
            onClick={() =>
              void act(() =>
                post(
                  `/allocation/${eid}`,
                  { cohortCode: f.cohortCode || null, classGroup: f.classGroup || null },
                  "PUT",
                ),
              )
            }
          >
            Allocate
          </button>
          <button
            className="btn-primary"
            disabled={!eid || !f.toCourseId}
            onClick={() =>
              void act(() =>
                post(`/transfer/${eid}`, { toCourseId: f.toCourseId, reason: f.reason }),
              )
            }
          >
            Move course
          </button>
          <button
            className="underline"
            disabled={!eid}
            onClick={() =>
              void act(async () => setHist(await apiFetch<Hist[]>(`/enrolment-ops/history/${eid}`)))
            }
          >
            Show history
          </button>
        </div>
        {hist.length > 0 && (
          <ul className="mt-2 text-sm">
            {hist.map((h) => (
              <li key={h.id} className="border-b border-line py-1">
                {new Date(h.createdAt).toLocaleString()} · {h.fromStatus ?? "new"} → {h.toStatus} ·{" "}
                {h.source}
                {h.actorEmail ? ` · ${h.actorEmail}` : ""}
                {h.reason ? ` · ${h.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Access restrictions">
        <ul className="text-sm">
          {holds.map((h) => (
            <li key={h.id} className="border-b border-line py-1">
              {h.studentNumber} {h.studentName} · {h.unitCode} ·{" "}
              <Badge tone="warn">{h.reasonCode}</Badge>{" "}
              <span className="text-ink/60">{h.studentMessage}</span>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const note = window.prompt("Why is access being restored?");
                  if (note) await act(() => post(`/holds/${h.id}/lift`, { note }));
                }}
              >
                Restore
              </button>
            </li>
          ))}
          {holds.length === 0 && <li className="text-ink/50">No active restrictions.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Late-enrolment requests">
        <ul className="text-sm">
          {late.map((l) => (
            <li key={l.id} className="border-b border-line py-1">
              {l.studentNumber} {l.studentName} · {l.unitCode} · {l.semester} — {l.reason}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => post(`/late/${l.id}/decide`, { approve: true }))}
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const note = window.prompt("Reason for refusing (the student sees this)");
                  if (note) await act(() => post(`/late/${l.id}/decide`, { approve: false, note }));
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {late.length === 0 && <li className="text-ink/50">Nothing waiting.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Exceptions">
        <ul className="text-sm">
          {exc.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              {x.studentNumber} · {x.kind.replace("_", " ")} — {x.reason}
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const note = window.prompt("Outcome");
                  if (note) await act(() => post(`/exceptions/${x.id}/resolve`, { note }));
                }}
              >
                Resolve
              </button>
            </li>
          ))}
          {exc.length === 0 && <li className="text-ink/50">No open exceptions.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Audit access (max 30 days)">
        <form
          className="grid gap-2 sm:grid-cols-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() =>
              post("/audit-access", {
                auditorUserId: f.auditor,
                courseId: f.courseId || null,
                purpose: f.purpose,
                expiresAt: iso(f.expires),
              }),
            );
          }}
        >
          <input
            className="input"
            placeholder="Auditor user ID"
            value={f.auditor}
            onChange={(e) => setF({ ...f, auditor: e.target.value })}
            required
          />
          <input
            className="input"
            placeholder="Course ID"
            value={f.courseId}
            onChange={(e) => setF({ ...f, courseId: e.target.value })}
            required
          />
          <input
            className="input"
            placeholder="Purpose"
            value={f.purpose}
            onChange={(e) => setF({ ...f, purpose: e.target.value })}
            required
          />
          <input
            type="date"
            className="input"
            value={f.expires}
            onChange={(e) => setF({ ...f, expires: e.target.value })}
            required
          />
          <button className="btn-primary sm:col-span-4">Grant</button>
        </form>
        <ul className="mt-2 text-sm">
          {audit.map((a) => (
            <li key={a.id} className="border-b border-line py-1">
              {a.auditorEmail} · {a.purpose} · until {a.expiresAt.slice(0, 10)}{" "}
              <Badge tone={a.active ? "ok" : "neutral"}>{a.active ? "active" : "ended"}</Badge>
              {a.active && (
                <button
                  className="ml-2 underline"
                  onClick={async () => {
                    if (await confirmAction("End this audit access?"))
                      await act(() => post(`/audit-access/${a.id}`, {}, "DELETE"));
                  }}
                >
                  End
                </button>
              )}
            </li>
          ))}
        </ul>
      </PortalSection>
      <PortalSection title="Sync failures">
        <div className="flex gap-3 text-sm">
          <button
            className="underline"
            onClick={() => void act(() => post("/sync/alerts/run", {}))}
          >
            Send alerts
          </button>
          <button
            className="underline"
            onClick={() => void act(() => post("/sync/repair-withdrawals", {}))}
          >
            Repair withdrawals
          </button>
        </div>
        <ul className="text-sm">
          {fails.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              {x.target} {x.action} · {x.attempts}× · {x.errorMessage}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => post(`/sync/failures/${x.id}/retry`, {}))}
              >
                Retry
              </button>
              <button
                className="ml-2 underline"
                onClick={() => void act(() => post(`/sync/failures/${x.id}/resolve`, {}))}
              >
                Mark fixed
              </button>
            </li>
          ))}
          {fails.length === 0 && <li className="text-ink/50">No open failures.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Reconciliation">
        <button
          className="underline text-sm"
          onClick={() =>
            void act(async () => setRecon(await apiFetch<Recon>("/enrolment-ops/reconciliation")))
          }
        >
          Run report
        </button>
        {recon && (
          <div className="text-sm">
            <p>
              {recon.checked} enrolments checked ·{" "}
              {Object.entries(recon.totals)
                .map(([k, v]) => `${k}: ${v}`)
                .join(" · ")}
            </p>
            <ul>
              {recon.issues.map((i, n) => (
                <li key={n} className="border-b border-line py-1">
                  {i.enrollmentId} — {i.issue}
                </li>
              ))}
              {recon.issues.length === 0 && <li className="text-ink/50">No issues found.</li>}
            </ul>
          </div>
        )}
      </PortalSection>
      {policy && (
        <PortalSection title="Access policy">
          <div className="grid gap-1 text-sm">
            {(Object.keys(policy) as (keyof Policy)[]).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={policy[k]}
                  onChange={(e) =>
                    void act(() => post("/policy", { ...policy, [k]: e.target.checked }, "PUT"))
                  }
                />{" "}
                {k.replace(/([A-Z])/g, " $1").toLowerCase()}
              </label>
            ))}
          </div>
        </PortalSection>
      )}
    </PortalShell>
  );
}
