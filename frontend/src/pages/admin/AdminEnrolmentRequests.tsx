import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
// A18 — enrolment approval (ENR005).
import { FormEvent, useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import SubjectPicker from "../../components/SubjectPicker";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Req = {
  id: string;
  studentName: string;
  studentNumber: string | null;
  unitCode: string | null;
  unitTitle: string | null;
  semester: string;
  status: string;
  reason: string | null;
  decisionNote: string | null;
  source: string;
  createdAt: string;
};
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/registry", label: "Registry Actions" },
  ...A18_LINKS,
];
const tone = (s: string) =>
  (s === "approved" ? "ok" : s === "pending" ? "warn" : "danger") as "ok" | "warn" | "danger";

export default function AdminEnrolmentRequests() {
  const userName = useCurrentUserName();
  const [rows, setRows] = useState<Req[]>([]);
  const [status, setStatus] = useState("pending");
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [f, setF] = useState({ studentNumber: "", unitId: "", semester: "", reason: "" });
  const load = useCallback(() => {
    apiFetch<Req[]>(`/enrolment-requests?status=${status}`)
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, [status]);
  useEffect(load, [load]);

  async function decide(id: string, decision: "approve" | "reject", overridePrerequisite = false) {
    try {
      await apiFetch(`/enrolment-requests/${id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, note: notes[id], overridePrerequisite }),
      });
      load();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not decide.";
      if (
        /prerequisite/i.test(m) &&
        (await confirmAction(`${m}\n\nApprove anyway, overriding the prerequisite?`))
      )
        return decide(id, decision, true);
      setError(m);
    }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/enrolment-requests", { method: "POST", body: JSON.stringify(f) });
      setF({ studentNumber: "", unitId: "", semester: "", reason: "" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the request.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Enrolment requests</h1>
      <p className="mt-1 text-sm text-ink/60">
        Approving a request enrols the student with the same checks as the registry: programme,
        academic standing, duplicates and prerequisites.
      </p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <PortalSection
          title="Requests"
          action={
            <select
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Status"
            >
              {["pending", "approved", "rejected", "cancelled"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          }
        >
          {rows.length === 0 ? (
            <p className="text-sm text-ink/60">No {status} requests.</p>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {r.studentName} <span className="text-xs text-ink/55">{r.studentNumber}</span>
                    </span>
                    <Badge tone={tone(r.status)}>{r.status}</Badge>
                  </div>
                  <div className="text-xs text-ink/55">
                    {r.unitCode} {r.unitTitle} · {r.semester} ·{" "}
                    {r.source === "self" ? "asked by the student" : "asked by staff"}
                  </div>
                  {r.reason && <div className="text-xs">Reason: {r.reason}</div>}
                  {r.decisionNote && <div className="text-xs">Decision: {r.decisionNote}</div>}
                  {r.status === "pending" && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input
                        className="input flex-1"
                        value={notes[r.id] ?? ""}
                        onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                        placeholder="Note (needed to reject)"
                      />
                      <button className="btn-primary" onClick={() => decide(r.id, "approve")}>
                        Approve
                      </button>
                      <button className="btn-secondary" onClick={() => decide(r.id, "reject")}>
                        Reject
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PortalSection>
        <PortalSection title="Request on a student's behalf">
          <form onSubmit={create} className="grid gap-3">
            <input
              required
              className="input"
              value={f.studentNumber}
              onChange={(e) => setF({ ...f, studentNumber: e.target.value })}
              placeholder="Student number"
            />
            <SubjectPicker
              type="unit"
              label="unit"
              value={f.unitId}
              onChange={(id) => setF({ ...f, unitId: id })}
            />
            <input
              required
              className="input"
              value={f.semester}
              onChange={(e) => setF({ ...f, semester: e.target.value })}
              placeholder="Semester, e.g. 2026/1"
            />
            <textarea
              className="input"
              rows={2}
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
              placeholder="Reason (optional)"
            />
            <button disabled={!f.unitId} className="btn-primary">
              Create request
            </button>
          </form>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
