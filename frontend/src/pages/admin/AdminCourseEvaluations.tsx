import { useEffect, useState } from "react";
import { QualityEvidencePanel } from "../../components/portal/QualityEvidencePanel"; // A31 FDB020
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge, StatCard } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import PeerReviewModeration from "../../components/portal/PeerReviewModeration"; // A30 COL024
import { LoadingState } from "../../components/portal/StateViews";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/command-centre", label: "Command Centre" },
  { to: "/admin/admissions", label: "Admissions" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/staff", label: "Staff Management" },
  { to: "/admin/academic-calendar", label: "Academic Calendar" },
  { to: "/admin/timetable-admin", label: "Timetable Management" },
  { to: "/admin/communication", label: "Communication Centre" },
  { to: "/admin/permission-audit", label: "Permission Audit" },
  { to: "/admin/security", label: "Security Centre" },
  { to: "/admin/reports", label: "Report Builder" },
  { to: "/admin/admin-assistant", label: "AI Admin Assistant" },
  { to: "/admin/ai-governance", label: "AI Governance Centre" },
  { to: "/admin/registry", label: "Registry Actions" },
  { to: "/admin/statistics", label: "Academic Statistics" },
  { to: "/admin/qualifications", label: "Qualification Register" },
  { to: "/admin/exams", label: "Examinations" },
  { to: "/admin/results-approval", label: "Results Approval" },
  { to: "/admin/curriculum", label: "Curriculum" },
  { to: "/admin/library", label: "Digital Library" },
  { to: "/admin/library-admin", label: "Library Administration" },
  { to: "/admin/finance", label: "Finance" },
  { to: "/admin/ledger", label: "General Ledger" },
  { to: "/admin/receivable-payable", label: "AR / AP" },
  { to: "/admin/installments", label: "Installment Plans" },
  { to: "/admin/budgets", label: "Budgets" },
  { to: "/admin/inventory", label: "Inventory" },
  { to: "/admin/financial-planning", label: "Financial Planning" },
  { to: "/admin/fee-structure", label: "Fee Structure" },
  { to: "/admin/procurement", label: "Procurement & Assets" },
  { to: "/admin/compliance", label: "Compliance & QA" },
  { to: "/admin/qa-governance", label: "QA Governance" },
  { to: "/admin/course-evaluations", label: "Course & Trainer Evaluations" },
  { to: "/admin/internal-audits", label: "Internal Audits" },
  { to: "/admin/corrective-actions", label: "Corrective Actions" },
  { to: "/admin/complaints", label: "Complaints" },
  { to: "/admin/governance", label: "Governance" },
  { to: "/admin/integrity", label: "Academic Integrity" },
  { to: "/admin/appeals", label: "Appeals" },
  { to: "/admin/rpl", label: "RPL Applications" },
  { to: "/admin/graduation", label: "Graduation Audit" },
  { to: "/admin/kuccps", label: "KUCCPS Exchange" },
  { to: "/admin/users", label: "Users & RBAC" },
  { to: "/admin/audit-log", label: "Audit Log" },
  { to: "/admin/operations", label: "Operations & Data Governance" },
  { to: "/admin/departments", label: "Departments & Tasks" },
  { to: "/admin/research", label: "Research & Innovation" },
  { to: "/admin/trainers", label: "Trainers & HR" },
  { to: "/admin/support-tickets", label: "Support Tickets" },
  { to: "/admin/documents", label: "Document Management" },
  { to: "/admin/data-export", label: "Data Export" },
  { to: "/admin/data-import", label: "Data Import" },
  { to: "/admin/integrations", label: "Integration Centre" },
  { to: "/admin/role-permissions", label: "Role Permissions" },
  { to: "/admin/semesters", label: "Semester Management" },
  { to: "/admin/programme-accreditation", label: "Programme Accreditation" },
  { to: "/admin/credit-transfer", label: "Credit Transfer" },
  { to: "/admin/exam-security", label: "Exam Security" },
  { to: "/admin/similarity-checking", label: "Similarity Checking" },
  { to: "/admin/knowledge-base", label: "Knowledge Base" },
  { to: "/admin/notifications", label: "Notifications" },
  { to: "/admin/workflows", label: "Workflow Engine" },
  { to: "/admin/institutional-analytics", label: "Institutional Analytics" },
  { to: "/admin/decision-centre", label: "Executive Decision Centre" },
];

type CourseRow = {
  id: string;
  title: string;
  unitCode: string;
  trainerName: string | null;
  responses: number;
  open: boolean;
  reason: string | null;
};

type SummaryPart = {
  count: number;
  suppressed: boolean;
  minResponses: number;
  average: number | null;
  distribution: Record<string, number>;
  comments: string[];
};
type Summary = { course: SummaryPart; trainer: SummaryPart };

type Settings = {
  enabled: boolean;
  opensAt: string | null;
  closesAt: string | null;
  askTrainerRating: boolean;
  allowComments: boolean;
  minResponses: number;
};

// CRS041 — how this course's evaluation runs: on/off, window, trainer question, comments, minimum responses before results show.
function EvaluationSettings({ course, onSaved }: { course: CourseRow; onSaved: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
  useEffect(() => {
    setS(null);
    setMsg(null);
    apiFetch<{ settings: Settings }>(`/feedback/course/${course.id}/settings`)
      .then((r) => setS(r.settings))
      .catch((err) =>
        setMsg({
          ok: false,
          text: err instanceof Error ? err.message : "Could not load settings.",
        }),
      );
  }, [course.id]);
  async function save() {
    if (!s) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiFetch<{ settings: Settings }>(`/feedback/course/${course.id}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          enabled: s.enabled,
          opensAt: s.opensAt ? new Date(`${day(s.opensAt)}T00:00:00+03:00`).toISOString() : null,
          closesAt: s.closesAt ? new Date(`${day(s.closesAt)}T23:59:59+03:00`).toISOString() : null,
          askTrainerRating: s.askTrainerRating,
          allowComments: s.allowComments,
          minResponses: s.minResponses,
        }),
      });
      setS(r.settings);
      setMsg({ ok: true, text: "Evaluation settings saved." });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Could not save settings." });
    } finally {
      setBusy(false);
    }
  }
  if (!s) return msg ? <p className="text-sm text-navy-dark">{msg.text}</p> : <LoadingState />;
  return (
    <div className="space-y-3 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={s.enabled}
          onChange={(e) => setS({ ...s, enabled: e.target.checked })}
        />{" "}
        Evaluation is on for this course
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs text-ink/50">
          Opens
          <input
            type="date"
            className="input mt-1 w-full"
            value={day(s.opensAt)}
            onChange={(e) => setS({ ...s, opensAt: e.target.value || null })}
          />
        </label>
        <label className="block text-xs text-ink/50">
          Closes
          <input
            type="date"
            className="input mt-1 w-full"
            value={day(s.closesAt)}
            onChange={(e) => setS({ ...s, closesAt: e.target.value || null })}
          />
        </label>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={s.askTrainerRating}
          onChange={(e) => setS({ ...s, askTrainerRating: e.target.checked })}
        />{" "}
        Ask students to rate the trainer
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={s.allowComments}
          onChange={(e) => setS({ ...s, allowComments: e.target.checked })}
        />{" "}
        Allow written comments
      </label>
      <label className="block text-xs text-ink/50">
        Responses needed before results are shown (protects anonymity)
        <input
          type="number"
          min={1}
          max={50}
          className="input mt-1 w-24"
          value={s.minResponses}
          onChange={(e) => setS({ ...s, minResponses: Number(e.target.value) })}
        />
      </label>
      <button
        className="btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
        disabled={busy}
        onClick={save}
      >
        {busy ? "Saving…" : "Save settings"}
      </button>
      {msg && (
        <p className={msg.ok ? "text-forest" : "text-navy-dark"} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}

function SummaryBlock({ title, part }: { title: string; part: SummaryPart }) {
  if (part.suppressed) {
    return (
      <div>
        <h3 className="text-sm font-medium text-ink/80">
          {title} ({part.count})
        </h3>
        <p className="mt-2 text-xs text-ink/50">
          Results are hidden until at least {part.minResponses} students have responded, so no
          individual can be identified.
        </p>
      </div>
    );
  }
  return (
    <div>
      <h3 className="text-sm font-medium text-ink/80">
        {title} ({part.count})
      </h3>
      <p className="mt-1 text-xs text-ink/50">
        Ratings 1–5:{" "}
        {[1, 2, 3, 4, 5].map((n) => `${n}★ ${part.distribution[String(n)] ?? 0}`).join(" · ")}
      </p>
      <ul className="mt-2 space-y-1.5">
        {part.comments.length === 0 && <li className="text-xs text-ink/40">No comments.</li>}
        {part.comments.map((c, i) => (
          <li key={i} className="rounded-lg bg-paper px-3 py-2 text-sm text-ink/70">
            {c}
          </li>
        ))}
      </ul>
    </div>
  );
}

// FDB017 — improvement action plan for the selected course: what was decided after reading the evaluation, who owns it, when it
// is due and what came of it. Closing an action asks what was done, so the plan is evidence rather than a tick.
type PlanAction = {
  id: string;
  title: string;
  detail: string | null;
  source: string | null;
  ownerName: string | null;
  dueDate: string | null;
  status: "OPEN" | "IN_PROGRESS" | "DONE" | "DROPPED";
  outcomeNote: string | null;
  overdue: boolean;
};
type PlanData = {
  summary: {
    OPEN: number;
    IN_PROGRESS: number;
    DONE: number;
    DROPPED: number;
    overdue: number;
    completionPercent: number | null;
  };
  actions: PlanAction[];
};
const STATUS_LABEL = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  DONE: "Done",
  DROPPED: "Dropped",
} as const;

function ActionPlan({ courseId }: { courseId: string }) {
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    detail: "",
    source: "",
    ownerName: "",
    dueDate: "",
  });
  const [busy, setBusy] = useState(false);
  const load = () =>
    apiFetch<PlanData>(`/feedback/course/${courseId}/actions`)
      .then(setPlan)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the plan."));
  useEffect(() => {
    setPlan(null);
    setError(null);
    void load();
  }, [courseId]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/feedback/course/${courseId}/actions`, {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          detail: form.detail || null,
          source: form.source || null,
          ownerName: form.ownerName || null,
          dueDate: form.dueDate ? new Date(`${form.dueDate}T23:59:00`).toISOString() : null,
        }),
      });
      setForm({ title: "", detail: "", source: "", ownerName: "", dueDate: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the action.");
    } finally {
      setBusy(false);
    }
  }
  async function move(a: PlanAction, status: PlanAction["status"]) {
    let outcomeNote: string | null = null;
    if (status === "DONE" || status === "DROPPED") {
      outcomeNote = window.prompt(
        status === "DONE" ? "What was done?" : "Why is this being dropped?",
      );
      if (outcomeNote === null) return;
    }
    setError(null);
    try {
      await apiFetch(`/feedback/actions/${a.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, outcomeNote }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the action.");
    }
  }

  return (
    <>
      {error && (
        <p className="mb-3 text-sm text-navy-dark" role="alert">
          {error}
        </p>
      )}
      {plan && plan.actions.length > 0 && (
        <p className="mb-3 text-xs text-ink/55">
          {plan.summary.OPEN + plan.summary.IN_PROGRESS} open · {plan.summary.DONE} done
          {plan.summary.DROPPED ? ` · ${plan.summary.DROPPED} dropped` : ""}
          {plan.summary.overdue ? ` · ${plan.summary.overdue} overdue` : ""}
          {plan.summary.completionPercent !== null
            ? ` · ${plan.summary.completionPercent}% complete`
            : ""}
        </p>
      )}
      {plan && plan.actions.length === 0 && (
        <p className="mb-3 text-sm text-ink/50">
          No actions yet. Add what will change as a result of this course's feedback.
        </p>
      )}
      <ul className="divide-y divide-line text-sm">
        {plan?.actions.map((a) => (
          <li key={a.id} className="py-3">
            <div className="flex items-start justify-between gap-3">
              <p
                className={
                  a.status === "DONE" || a.status === "DROPPED" ? "text-ink/50" : "font-medium"
                }
              >
                {a.title}
              </p>
              <Badge
                tone={
                  a.overdue
                    ? "danger"
                    : a.status === "DONE"
                      ? "ok"
                      : a.status === "DROPPED"
                        ? "neutral"
                        : "warn"
                }
              >
                {a.overdue ? "Overdue" : STATUS_LABEL[a.status]}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink/55">
              {a.ownerName ? `Owner: ${a.ownerName}` : "No owner yet"}
              {a.dueDate ? ` · due ${new Date(a.dueDate).toLocaleDateString()}` : ""}
              {a.source ? ` · ${a.source}` : ""}
            </p>
            {a.detail && <p className="mt-1 text-xs text-ink/65">{a.detail}</p>}
            {a.outcomeNote && <p className="mt-1 text-xs text-ink/65">Outcome: {a.outcomeNote}</p>}
            <div className="mt-1.5 flex gap-3 text-xs">
              {a.status === "OPEN" && (
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => void move(a, "IN_PROGRESS")}
                >
                  Start
                </button>
              )}
              {(a.status === "OPEN" || a.status === "IN_PROGRESS") && (
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => void move(a, "DONE")}
                >
                  Mark done
                </button>
              )}
              {(a.status === "OPEN" || a.status === "IN_PROGRESS") && (
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => void move(a, "DROPPED")}
                >
                  Drop
                </button>
              )}
              {(a.status === "DONE" || a.status === "DROPPED") && (
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => void move(a, "OPEN")}
                >
                  Reopen
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-4 grid gap-2 sm:grid-cols-2">
        <input
          required
          minLength={3}
          maxLength={120}
          className="input sm:col-span-2"
          placeholder="Action (e.g. Add worked examples to unit 3)"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          maxLength={80}
          className="input"
          placeholder="Owner"
          value={form.ownerName}
          onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
        />
        <input
          type="date"
          className="input"
          value={form.dueDate}
          onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          aria-label="Due date"
        />
        <input
          maxLength={300}
          className="input sm:col-span-2"
          placeholder="Why (e.g. low trainer rating, Term 2)"
          value={form.source}
          onChange={(e) => setForm({ ...form, source: e.target.value })}
        />
        <textarea
          maxLength={2000}
          className="input sm:col-span-2"
          rows={2}
          placeholder="Details (optional)"
          value={form.detail}
          onChange={(e) => setForm({ ...form, detail: e.target.value })}
        />
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? "Adding…" : "Add action"}
          </button>
        </div>
      </form>
    </>
  );
}

// QA033/QA034 — the summary endpoint (GET /feedback/course/:courseId/summary)
// has existed since course surveys shipped; this page is the missing entry
// point QA/programme staff need to actually reach it, starting from a real
// list of courses that have feedback rather than requiring a course ID to
// already be known.
export default function AdminCourseEvaluations() {
  const userName = useCurrentUserName();
  const [courses, setCourses] = useState<CourseRow[] | null>(null);
  const [selected, setSelected] = useState<CourseRow | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  function loadCourses() {
    apiFetch<CourseRow[]>("/feedback/courses")
      .then(setCourses)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load courses."));
  }
  useEffect(loadCourses, []);

  async function select(course: CourseRow) {
    setSelected(course);
    setSummary(null);
    try {
      setSummary(await apiFetch<Summary>(`/feedback/course/${course.id}/summary`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load summary.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Course &amp; Trainer Evaluations</h1>
      <p className="mt-2 text-sm text-ink/60">
        Aggregated, anonymized student feedback per course and trainer. Individual ratings are never
        attributed to a specific student.
      </p>

      {error && <p className="mt-3 text-sm text-navy-dark">{error}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
        <PortalSection title="Courses">
          {courses === null && <LoadingState />}
          {courses && courses.length === 0 && (
            <p className="text-sm text-ink/50">There are no live courses yet.</p>
          )}
          <ul className="divide-y divide-line">
            {courses?.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => select(c)}
                  className={`flex w-full items-center justify-between py-2.5 text-left text-sm hover:text-navy ${
                    selected?.id === c.id ? "text-navy font-medium" : ""
                  }`}
                >
                  <span>
                    {c.title} <span className="text-ink/40">({c.unitCode})</span>
                    {c.trainerName && (
                      <span className="block text-xs text-ink/50">{c.trainerName}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge tone={c.open ? "ok" : "warn"}>{c.open ? "open" : "closed"}</Badge>
                    <Badge tone="neutral">{c.responses} responses</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PortalSection>

        <div className="space-y-6">
          {selected && (
            <PortalSection title={`Evaluation settings — ${selected.title}`}>
              <EvaluationSettings course={selected} onSaved={loadCourses} />
            </PortalSection>
          )}
          {selected && (
            <PortalSection title={`Improvement action plan — ${selected.title}`}>
              <QualityEvidencePanel targetType="course_evaluation" targetId={selected.id} />
              <ActionPlan courseId={selected.id} />
            </PortalSection>
          )}
          <PortalSection title={selected ? `Summary — ${selected.title}` : "Summary"}>
            {!selected && (
              <p className="text-sm text-ink/50">Select a course to view its evaluation summary.</p>
            )}
            {selected && !summary && <LoadingState />}
            {summary && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <StatCard
                    label="Course rating"
                    value={
                      summary.course.average !== null ? summary.course.average.toFixed(1) : "—"
                    }
                  />
                  <StatCard
                    label="Trainer rating"
                    value={
                      summary.trainer.average !== null ? summary.trainer.average.toFixed(1) : "—"
                    }
                  />
                </div>
                <SummaryBlock title="Course feedback" part={summary.course} />
                <SummaryBlock title="Trainer feedback" part={summary.trainer} />
              </div>
            )}
          </PortalSection>
        </div>
      </div>
      <div className="mt-8">
        <PortalSection title="Reported peer reviews">
          <PeerReviewModeration />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
