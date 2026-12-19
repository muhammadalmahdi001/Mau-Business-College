// A18 — external examiner appointments (IAM008, EXT007).
import { FormEvent, useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import SubjectPicker from "../../components/SubjectPicker";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Appt = {
  id: string;
  examinerName: string;
  scope: string;
  validFrom: string;
  validTo: string;
  state: string;
  daysLeft: number | null;
  conflictNote: string | null;
  revokedReason: string | null;
};
type Person = { id: string; name: string };
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/exams", label: "Examinations" },
  ...A18_LINKS,
];
const tone = (s: string) =>
  (s === "active" ? "ok" : s === "invited" || s === "upcoming" ? "warn" : "danger") as
    | "ok"
    | "warn"
    | "danger";

export default function AdminExaminers() {
  const userName = useCurrentUserName();
  const [rows, setRows] = useState<Appt[]>([]);
  const [examiners, setExaminers] = useState<Person[]>([]);
  const [error, setError] = useState("");
  const [scopeType, setScopeType] = useState<"programme" | "course">("programme");
  const [f, setF] = useState({ examinerUserId: "", scopeId: "", validFrom: "", validTo: "" });
  const load = useCallback(() => {
    apiFetch<Appt[]>("/examiner/appointments")
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    load();
    apiFetch<Person[]>("/examiner/examiners")
      .then(setExaminers)
      .catch(() => undefined);
  }, [load]);

  async function appoint(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/examiner/appointments", {
        method: "POST",
        body: JSON.stringify({
          examinerUserId: f.examinerUserId,
          [scopeType === "programme" ? "programmeId" : "courseId"]: f.scopeId,
          validFrom: f.validFrom,
          validTo: f.validTo,
        }),
      });
      setF({ examinerUserId: "", scopeId: "", validFrom: "", validTo: "" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not appoint.");
    }
  }
  async function revoke(id: string) {
    const reason = window.prompt("Why is the appointment ending?");
    if (!reason) return;
    try {
      await apiFetch(`/examiner/appointments/${id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end it.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">External examiners</h1>
      <p className="mt-1 text-sm text-ink/60">
        An examiner sees only the papers of the programme or course they are appointed to, only
        between the dates, and only after declaring any conflict of interest and accepting
        confidentiality.
      </p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <PortalSection title="Appointments">
          {rows.length === 0 ? (
            <p className="text-sm text-ink/60">No appointments yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{r.examinerName}</span>
                    <Badge tone={tone(r.state)}>
                      {r.state}
                      {r.daysLeft !== null ? ` · ${r.daysLeft} days left` : ""}
                    </Badge>
                  </div>
                  <div className="text-xs text-ink/55">
                    {r.scope} · {r.validFrom.slice(0, 10)} to {r.validTo.slice(0, 10)}
                  </div>
                  {r.conflictNote && (
                    <div className="text-xs">Conflict declared: {r.conflictNote}</div>
                  )}
                  {r.revokedReason && <div className="text-xs">Ended: {r.revokedReason}</div>}
                  {r.state !== "revoked" && r.state !== "declined" && r.state !== "expired" && (
                    <button className="mt-1 text-xs underline" onClick={() => revoke(r.id)}>
                      End appointment
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PortalSection>
        <PortalSection title="Appoint an examiner">
          <form onSubmit={appoint} className="grid gap-3">
            <select
              required
              className="input"
              value={f.examinerUserId}
              onChange={(e) => setF({ ...f, examinerUserId: e.target.value })}
              aria-label="Examiner"
            >
              <option value="">Examiner…</option>
              {examiners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {examiners.length === 0 && (
              <p className="text-xs text-ink/55">
                No accounts have the external examiner role yet. Create one under Users.
              </p>
            )}
            <select
              className="input"
              value={scopeType}
              onChange={(e) => {
                setScopeType(e.target.value as "programme" | "course");
                setF({ ...f, scopeId: "" });
              }}
              aria-label="Scope"
            >
              <option value="programme">A whole programme</option>
              <option value="course">One course</option>
            </select>
            <SubjectPicker
              key={scopeType}
              type={scopeType}
              label={scopeType}
              value={f.scopeId}
              onChange={(id) => setF({ ...f, scopeId: id })}
            />
            <label className="text-xs text-ink/60">
              From
              <input
                required
                type="date"
                className="input mt-1 w-full"
                value={f.validFrom}
                onChange={(e) => setF({ ...f, validFrom: e.target.value })}
              />
            </label>
            <label className="text-xs text-ink/60">
              To
              <input
                required
                type="date"
                className="input mt-1 w-full"
                value={f.validTo}
                onChange={(e) => setF({ ...f, validTo: e.target.value })}
              />
            </label>
            <button disabled={!f.scopeId} className="btn-primary">
              Send invitation
            </button>
          </form>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
