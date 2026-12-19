import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import {
  LabActivity,
  LabResult,
  launchVirtualLab,
  statusLabel,
  statusTone,
} from "../../lib/virtualLab";
import { LoadingState, EmptyState } from "../../components/portal/StateViews";
const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/profile", label: "My Profile" },
  { to: "/student/id-card", label: "Digital ID" },
  { to: "/student/roadmap", label: "Programme Roadmap" },
  { to: "/student/courses", label: "My Courses" },
  { to: "/student/assignments", label: "Assignment Centre" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/alerts", label: "Academic Alerts" },
  { to: "/student/notebook", label: "Knowledge Notebook" },
  { to: "/student/portfolio", label: "Digital Portfolio" },
  { to: "/student/advisor", label: "AI Study Advisor" },
  { to: "/student/letters", label: "Official Letters" },
  { to: "/student/receipts", label: "Payment Receipts" },
  { to: "/student/research", label: "Research Workspace" },
  { to: "/student/messages", label: "Messages & Office Hours" },
  { to: "/student/forums", label: "Discussion Forums" },
  { to: "/student/timetable", label: "Timetable" },
  { to: "/student/attendance", label: "Attendance" },
  { to: "/student/achievements", label: "Achievements" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/tutor", label: "AI Tutor" },
  { to: "/student/viva", label: "AI Viva Practice" },
  { to: "/student/career", label: "Career Services" },
  { to: "/student/job-matches", label: "Job Matches" },
  { to: "/student/simulation", label: "Business Simulation Lab" },
  { to: "/student/virtual-lab", label: "Virtual Business Lab" },
  { to: "/student/passport", label: "Competency Passport" },
  { to: "/student/grades", label: "Grades & Transcript" },
  { to: "/student/appeals", label: "Appeals" },
  { to: "/student/fees", label: "Fees" },
  { to: "/student/attachment", label: "Industrial Attachment" },
  { to: "/student/graduation", label: "Graduation Status" },
  { to: "/student/wellbeing", label: "Counselling & Support" },
  { to: "/student/events", label: "Clubs & Events" },
  { to: "/student/support", label: "Support" },
  { to: "/student/accessibility", label: "Accessibility Settings" },
  { to: "/student/credit-transfer", label: "Credit Transfer" },
  { to: "/student/tutor-sessions", label: "Tutor Session History" },
];

export default function StudentVirtualLab() {
  const userName = useCurrentUserName();
  const [results, setResults] = useState<LabResult[] | null>(null);
  const [activity, setActivity] = useState<LabActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<LabActivity[]>("/integration/v1/me/lab-activity")
      .then(setActivity)
      .catch(() => setActivity([]));
    apiFetch<LabResult[]>("/integration/v1/me/lab-results")
      .then(setResults)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your Lab results."),
      );
  }, []);

  async function open() {
    setError(await launchVirtualLab());
  }

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Virtual Business Lab</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Practise in a simulated company. You sign in once, here — the Lab opens without another
        password. A trainer reviews each assessed result before it counts towards your official
        grade.
      </p>
      <button onClick={open} className="btn-primary mt-4">
        Open the Virtual Business Lab
      </button>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      <LabTasks />
      <LabProgress />
      <PortalSection title="My Lab assessments">
        {results === null && !error && <LoadingState />}
        {results?.length === 0 && (
          <EmptyState
            title="No assessed Lab work yet."
            hint="Complete a Virtual Lab exercise and, once it is assessed, the result appears here."
          />
        )}
        {results && results.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-ink/45">
                <tr>
                  <th className="py-2">Unit</th>
                  <th>Competency</th>
                  <th>Outcome</th>
                  <th>Status</th>
                  <th>Assessed</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="py-2">
                      {r.unit.code} — {r.unit.title}
                    </td>
                    <td>{r.competencyCode ?? "—"}</td>
                    <td>
                      {r.outcome === "COMPETENT" ? "Competent" : "Not yet competent"}
                      {r.supersedesResultId ? " (resubmission)" : ""}
                    </td>
                    <td>
                      <Badge tone={statusTone(r.status)}>{statusLabel(r.status)}</Badge>
                      {r.status === "REVERSED" && r.reversalReason && (
                        <p className="mt-1 text-xs text-ink/50">{r.reversalReason}</p>
                      )}
                      {r.reviewNote && <p className="mt-1 text-xs text-ink/50">{r.reviewNote}</p>}
                      {r.criteria && r.criteria.length > 0 && (
                        <ul className="mt-1 text-xs text-ink/60">
                          {r.criteria.map((c) => (
                            <li key={c.code}>
                              {c.met ? "✓" : "✗"} {c.name ?? c.code}
                              {c.comment ? ` — ${c.comment}` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>{new Date(r.decidedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PortalSection>

      <PortalSection title="My recent Lab activity">
        {activity === null && <LoadingState />}
        {activity?.length === 0 && (
          <p className="text-sm text-ink/50">Nothing synchronized from the Lab yet.</p>
        )}
        {activity?.slice(0, 20).map((a) => (
          <div
            key={a.id}
            className="flex flex-wrap items-baseline gap-3 border-t border-line py-2 text-sm first:border-t-0"
          >
            <span className="font-medium">{a.summary ?? a.activityType}</span>
            <span className="text-xs text-ink/50">
              {a.unit ? `${a.unit.code} · ` : ""}
              {new Date(a.occurredAt).toLocaleString()}
            </span>
          </div>
        ))}
      </PortalSection>
    </PortalShell>
  );
}

// A16 (SIM005/006/007) — where I am in each unit's lab work, with every attempt.
type Progress = {
  unit: { code: string; title: string };
  status: string;
  activities: number;
  attempts: number;
  lastActivityAt: string | null;
  families?: Record<
    "scenario" | "accounting" | "other",
    { started: number; completed: number; lastAt: string | null }
  >; // A29 SIM021/SIM022
  attemptHistory: {
    attemptNo: number;
    outcome: string;
    status: string;
    decidedAt: string;
    feedback: string | null;
    superseded: boolean;
  }[];
};
const PROGRESS_LABEL: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  awaiting_review: "Awaiting trainer review",
  competent: "Competent",
  not_yet_competent: "Not yet competent",
};
function LabProgress() {
  const [rows, setRows] = useState<Progress[] | null>(null);
  useEffect(() => {
    apiFetch<Progress[]>("/integration/v1/me/lab-progress")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <PortalSection title="My Lab progress">
      <ul className="space-y-3 text-sm">
        {rows.map((r) => (
          <li key={r.unit.code} className="border-b border-line pb-3 last:border-0">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">
                {r.unit.code} · {r.unit.title}
              </p>
              <Badge
                tone={
                  r.status === "competent"
                    ? "ok"
                    : r.status === "not_yet_competent"
                      ? "warn"
                      : "neutral"
                }
              >
                {PROGRESS_LABEL[r.status] ?? r.status}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-ink/60">
              {r.activities} activities · {r.attempts} assessed attempt(s)
              {r.lastActivityAt
                ? ` · last active ${new Date(r.lastActivityAt).toLocaleDateString()}`
                : ""}
            </p>
            {r.families &&
              r.families.scenario.started +
                r.families.scenario.completed +
                r.families.accounting.started +
                r.families.accounting.completed >
                0 && (
                <p className="text-xs text-ink/60">
                  {(["scenario", "accounting"] as const)
                    .filter((f) => r.families![f].started + r.families![f].completed > 0)
                    .map(
                      (f) =>
                        `${f === "scenario" ? "Business scenarios" : "Accounting exercises"}: ${r.families![f].completed} finished of ${r.families![f].started} started`,
                    )
                    .join(" · ")}
                </p>
              )}
            {r.attemptHistory.map((a) => (
              <p key={a.attemptNo} className="text-xs text-ink/60">
                Attempt {a.attemptNo} · {new Date(a.decidedAt).toLocaleDateString()} ·{" "}
                {a.outcome === "COMPETENT" ? "competent" : "not yet competent"} (
                {a.status.toLowerCase().replace("_", " ")})
                {a.superseded ? " · replaced by a later attempt" : ""}
                {a.feedback ? ` — ${a.feedback}` : ""}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}

// A21 (SIM012) — lab tasks my trainers have set for units I am enrolled in.
type LabTask = {
  unitCode: string;
  unitTitle: string;
  assessmentTitle: string;
  dueAt: string | null;
  status: string;
  overdue: boolean;
};
export function LabTasks() {
  const [rows, setRows] = useState<LabTask[] | null>(null);
  useEffect(() => {
    apiFetch<LabTask[]>("/integration/v1/my-lab-tasks")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <PortalSection title="My Lab tasks">
      <ul className="space-y-2 text-sm">
        {rows.map((t) => (
          <li key={t.unitCode} className="flex items-center justify-between gap-3">
            <span>
              <span className="font-medium">{t.assessmentTitle}</span>{" "}
              <span className="text-xs text-ink/60">
                {t.unitCode}
                {t.dueAt ? ` · due ${new Date(t.dueAt).toLocaleDateString()}` : ""}
              </span>
            </span>
            <Badge tone={t.overdue ? "warn" : t.status === "competent" ? "ok" : "neutral"}>
              {t.overdue ? "Overdue" : (PROGRESS_LABEL[t.status] ?? t.status)}
            </Badge>
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}
