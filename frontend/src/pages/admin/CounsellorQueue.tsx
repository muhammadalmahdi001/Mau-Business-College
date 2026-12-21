import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/portal/StateViews";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";

// A24 (WEL001, WEL006, WEL007, WEL011, WEL012) — staff queue for counselling requests and accessibility accommodations.
type Student = { id: string; fullName: string; cardId: string | null };
type Counselling = {
  id: string;
  reason: string;
  preferredMode: string;
  status: string;
  scheduledAt: string | null;
  referredTo: string | null;
  counsellorNote: string | null;
  createdAt: string;
  overdue: boolean;
  student: Student;
};
type Accommodation = {
  id: string;
  needDescription: string;
  status: string;
  decisionNote: string | null;
  createdAt: string;
  student: Student;
};

const links = [
  ...(getRole() === "COUNSELLOR" ? [] : [{ to: "/admin/dashboard", label: "Dashboard" }]),
  { to: "/admin/counsellor-queue", label: "Counselling & accommodations" },
  { to: "/admin/counselling-casework-desk", label: "Counselling casework" },
  { to: "/admin/wellbeing-desk", label: "Wellbeing" },
  { to: "/admin/wellbeing-reporting-desk", label: "Wellbeing reporting" },
  { to: "/admin/support-desk", label: "Support desk" },
  { to: "/admin/support-actions-desk", label: "Support actions" },
  { to: "/admin/support-tickets", label: "Support tickets" },
  { to: "/admin/learner-support-desk", label: "Learner support" },
  { to: "/admin/my-settings", label: "My settings" },
  { to: "/admin/my-notifications", label: "My notifications" },
  { to: "/admin/help-centre", label: "Help centre" },
];
const tone = (s: string) =>
  (s === "completed" || s === "approved" || s === "in_place"
    ? "ok"
    : s === "denied"
      ? "danger"
      : s === "requested" || s === "submitted"
        ? "warn"
        : "neutral") as "ok" | "warn" | "danger" | "neutral";

export default function CounsellorQueue() {
  const userName = useCurrentUserName();
  const role = getRole();
  const canCounsel = role === "COUNSELLOR" || role === "SUPER_ADMIN"; // matches requireRole on /wellbeing/counselling (trap 1)
  const [counselling, setCounselling] = useState<Counselling[] | null>(null);
  const [accommodations, setAccommodations] = useState<Accommodation[] | null>(null);
  const [services, setServices] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, c, s] = await Promise.all([
        apiFetch<Accommodation[]>("/wellbeing/accommodations"),
        canCounsel ? apiFetch<Counselling[]>("/wellbeing/counselling") : Promise.resolve(null),
        canCounsel ? apiFetch<string[]>("/wellbeing/referral-services") : Promise.resolve([]),
      ]);
      setAccommodations(a);
      setCounselling(c);
      setServices(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the queue.");
    }
  }, [canCounsel]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, path: string, body: object) {
    setBusy(id);
    setNotice(null);
    setError(null);
    try {
      await apiFetch(path, { method: "PATCH", body: JSON.stringify(body) });
      setNotice("Saved. The student has been notified.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <PortalShell role="Student support" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Counselling & accommodations</h1>
      <p className="mt-1 text-sm text-ink/60">
        Confidential. Every time you open this list it is recorded in the audit log.
      </p>
      {error && (
        <div className="mt-4">
          <ErrorState message={error} onRetry={load} />
        </div>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm text-forest">
          {notice}
        </p>
      )}
      {accommodations && (
        <section aria-label="Support workload summary" className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-white p-4">
            <p className="text-xs text-ink/60">Accommodation requests</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{accommodations.length}</p>
          </div>
          {canCounsel && counselling && (
            <>
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-xs text-ink/60">Counselling requests</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{counselling.length}</p>
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-xs text-ink/60">Waiting 3+ days</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {counselling.filter((request) => request.overdue).length}
                </p>
              </div>
            </>
          )}
        </section>
      )}
      {!accommodations && !error && <LoadingState />}

      {canCounsel && counselling && (
        <div className="mt-8">
          <PortalSection title="Counselling requests">
            {counselling.length === 0 && (
              <EmptyState
                title="No counselling requests"
                hint="New requests from students appear here."
              />
            )}
            <ul className="divide-y divide-line">
              {counselling.map((r) => (
                <CounsellingRow
                  key={r.id}
                  r={r}
                  services={services}
                  busy={busy === r.id}
                  onAct={(body) => act(r.id, `/wellbeing/counselling/${r.id}`, body)}
                />
              ))}
            </ul>
          </PortalSection>
        </div>
      )}

      {accommodations && (
        <div className="mt-8">
          <PortalSection title="Accommodation requests">
            {accommodations.length === 0 && <EmptyState title="No accommodation requests" />}
            <ul className="divide-y divide-line">
              {accommodations.map((r) => (
                <AccommodationRow
                  key={r.id}
                  r={r}
                  busy={busy === r.id}
                  onAct={(body) => act(r.id, `/wellbeing/accommodations/${r.id}`, body)}
                />
              ))}
            </ul>
          </PortalSection>
        </div>
      )}
    </PortalShell>
  );
}

function Header({
  s,
  status,
  overdue,
  when,
}: {
  s: Student;
  status: string;
  overdue?: boolean;
  when: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-medium">
        {s.fullName} <span className="font-mono text-xs text-ink/45">{s.cardId ?? ""}</span>
      </p>
      <div className="flex items-center gap-2">
        {overdue && <Badge tone="danger">Waiting 3+ days</Badge>}
        <Badge tone={tone(status)}>{status.replace("_", " ")}</Badge>
        <time className="text-xs text-ink/45">{new Date(when).toLocaleDateString()}</time>
      </div>
    </div>
  );
}

function CounsellingRow({
  r,
  services,
  busy,
  onAct,
}: {
  r: Counselling;
  services: string[];
  busy: boolean;
  onAct: (b: object) => void;
}) {
  const [at, setAt] = useState("");
  const [svc, setSvc] = useState("");
  const [note, setNote] = useState(r.counsellorNote ?? "");
  const closed = r.status === "completed" || r.status === "referred";
  return (
    <li className="space-y-2 py-4 text-sm">
      <Header s={r.student} status={r.status} overdue={r.overdue} when={r.createdAt} />
      <p>{r.reason}</p>
      <p className="text-xs text-ink/55">
        Preferred: {r.preferredMode.replace("_", " ")}
        {r.scheduledAt ? ` · Appointment ${new Date(r.scheduledAt).toLocaleString()}` : ""}
        {r.referredTo ? ` · Referred to ${r.referredTo}` : ""}
      </p>
      {!closed && (
        <div className="space-y-2">
          <textarea
            aria-label="Private note (never shown to the student)"
            className="input"
            rows={2}
            placeholder="Private note (never shown to the student)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
          />
          <div className="flex flex-wrap gap-2">
            <input
              type="datetime-local"
              className="input w-auto"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              aria-label="Appointment time"
            />
            <button
              type="button"
              disabled={busy || !at}
              className="btn-primary"
              onClick={() =>
                onAct({ status: "scheduled", scheduledAt: new Date(at).toISOString(), note })
              }
            >
              Schedule
            </button>
            <select
              className="input w-auto"
              value={svc}
              onChange={(e) => setSvc(e.target.value)}
              aria-label="Refer to"
            >
              <option value="">Refer to…</option>
              {services.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !svc}
              className="btn-secondary"
              onClick={() => onAct({ status: "referred", referredTo: svc, note })}
            >
              Refer
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn-secondary"
              onClick={() => onAct({ status: "completed", note })}
            >
              Mark complete
            </button>
          </div>
        </div>
      )}
      {closed && r.counsellorNote && (
        <p className="text-xs text-ink/55">Note: {r.counsellorNote}</p>
      )}
    </li>
  );
}

function AccommodationRow({
  r,
  busy,
  onAct,
}: {
  r: Accommodation;
  busy: boolean;
  onAct: (b: object) => void;
}) {
  const [note, setNote] = useState("");
  const closed = r.status === "denied";
  return (
    <li className="space-y-2 py-4 text-sm">
      <Header s={r.student} status={r.status} when={r.createdAt} />
      <p>{r.needDescription}</p>
      {r.decisionNote && <p className="text-xs text-ink/55">Decision note: {r.decisionNote}</p>}
      {!closed && (
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Reason (required to deny)"
            className="input min-w-[12rem] flex-1"
            placeholder="Reason (required to deny)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
          {r.status === "submitted" && (
            <button
              type="button"
              disabled={busy}
              className="btn-primary"
              onClick={() => onAct({ status: "approved", note })}
            >
              Approve
            </button>
          )}
          {r.status === "approved" && (
            <button
              type="button"
              disabled={busy}
              className="btn-primary"
              onClick={() => onAct({ status: "in_place", note })}
            >
              Mark in place
            </button>
          )}
          <button
            type="button"
            disabled={busy || !note.trim()}
            className="btn-secondary"
            onClick={() => onAct({ status: "denied", note })}
          >
            Deny
          </button>
        </div>
      )}
    </li>
  );
}
