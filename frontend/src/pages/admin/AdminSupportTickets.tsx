import TicketWorkflowActions from "../../components/portal/TicketWorkflowActions"; // A31 SUP
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import SupportKbAdmin from "../../components/portal/SupportKbAdmin"; // A30 SUP022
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

type Sla = {
  state: "met" | "missed" | "due" | "overdue";
  dueAt: string;
  hoursToFirstResponse: number | null;
};
type Ticket = {
  id: string;
  subject: string;
  body: string;
  status: string;
  priority: string;
  category: string;
  assignedToId: string | null;
  handledByAi: boolean;
  createdAt: string;
  sla: Sla;
  student: { fullName: string; studentNumber: string } | null;
};
type Message = {
  id: string;
  authorRole: string;
  body: string;
  internal: boolean;
  createdAt: string;
};
type TicketEvent = {
  id: string;
  type: string;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};
type Staff = { id: string; email: string; role: string };
type Report = {
  days: number;
  overall: {
    tickets: number;
    answered: number;
    avgFirstResponseHours: number | null;
    medianFirstResponseHours: number | null;
    withinTargetPercent: number | null;
    overdueNow: number;
  };
};

const STATUSES = ["open", "in_progress", "resolved", "escalated"];
const PRIORITIES = ["low", "normal", "high", "urgent"];
const CATEGORY_LABEL: Record<string, string> = {
  learning_support: "Learning support",
  technical: "Technical",
  academic_appeal: "Academic appeal",
  other: "Other",
};
const SLA_TONE = { met: "ok", missed: "warn", due: "neutral", overdue: "warn" } as const;

export default function AdminSupportTickets() {
  const userName = useCurrentUserName();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [thread, setThread] = useState<{ messages: Message[]; events: TicketEvent[] } | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState("");

  function load() {
    apiFetch<Ticket[]>(`/support/tickets${mineOnly ? "?mine=true" : ""}`)
      .then(setTickets)
      .catch((err) =>
        setError(
          err instanceof Error
            ? `${err.message} — you need a support, registry, ICT or admin role.`
            : "Could not load tickets.",
        ),
      );
    apiFetch<Report>("/support/tickets/response-times")
      .then(setReport)
      .catch(() => setReport(null));
  }
  useEffect(load, [mineOnly]);
  useEffect(() => {
    apiFetch<Staff[]>("/support/staff")
      .then(setStaff)
      .catch(() => setStaff([]));
  }, []);

  function loadThread(id: string) {
    apiFetch<{ messages: Message[]; events: TicketEvent[] }>(`/support/tickets/${id}`)
      .then(setThread)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not open the ticket."));
  }
  function toggle(id: string) {
    if (openId === id) {
      setOpenId(null);
      setThread(null);
      return;
    }
    setOpenId(id);
    setThread(null);
    setReply("");
    setResolution("");
    setInternal(false);
    loadThread(id);
  }
  async function patch(id: string, body: Record<string, unknown>) {
    setError(null);
    try {
      await apiFetch(`/support/tickets/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      load();
      if (openId === id) loadThread(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the ticket.");
    }
  }
  async function send(id: string) {
    setError(null);
    try {
      await apiFetch(`/support/tickets/${id}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: reply, internal }),
      });
      setReply("");
      load();
      loadThread(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the reply.");
    }
  }
  const nameOf = (id: string | null) =>
    id ? (staff.find((s) => s.id === id)?.email ?? "Staff member") : "Unassigned";

  const visible = tickets?.filter((t) => filter === "all" || t.status === filter) ?? null;

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Support ticket centre</h1>
      <p className="mt-1 text-sm text-ink/60">
        Every helpdesk ticket you are allowed to see, with replies, assignment, resolution notes and
        response-time targets.
      </p>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      {report && report.overall.tickets > 0 && (
        <p className="mt-4 text-sm text-ink/70">
          Last {report.days} days: {report.overall.tickets} tickets, first reply on average{" "}
          {report.overall.avgFirstResponseHours === null
            ? "—"
            : `${report.overall.avgFirstResponseHours} h`}{" "}
          (median {report.overall.medianFirstResponseHours ?? "—"} h),{" "}
          {report.overall.withinTargetPercent === null
            ? "no settled tickets yet"
            : `${report.overall.withinTargetPercent}% within target`}
          , {report.overall.overdueNow} overdue now.
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {["all", ...STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`rounded-sm px-3 py-1.5 text-xs font-medium ${filter === s ? "bg-navy text-paper" : "bg-navy/[0.06] text-ink/70"}`}
          >
            {s.replace("_", " ")}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-xs text-ink/70">
          <input
            type="checkbox"
            checked={mineOnly}
            onChange={(e) => setMineOnly(e.target.checked)}
          />{" "}
          Assigned to me
        </label>
      </div>

      <div className="mt-6">
        <PortalSection title={visible ? `Tickets (${visible.length})` : "Tickets"}>
          {!tickets && !error && <LoadingState />}
          {visible && visible.length === 0 && (
            <p className="text-sm text-ink/50">No tickets in this view.</p>
          )}
          {visible && visible.length > 0 && (
            <ul className="space-y-4 text-sm">
              {visible.map((t) => (
                <li key={t.id} className="border-b border-line pb-4 last:border-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <button
                        onClick={() => toggle(t.id)}
                        className="text-left font-medium underline-offset-2 hover:underline"
                      >
                        {t.subject}
                      </button>
                      <p className="mt-1 text-xs text-ink/50">
                        {CATEGORY_LABEL[t.category] ?? t.category} ·{" "}
                        {t.student
                          ? `${t.student.fullName} (${t.student.studentNumber})`
                          : "Non-student user"}{" "}
                        · {new Date(t.createdAt).toLocaleString()}
                        {t.handledByAi && " · AI-assisted"}
                      </p>
                      <p className="mt-1 text-xs text-ink/50">
                        Assigned to: {nameOf(t.assignedToId)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                      <Badge tone={SLA_TONE[t.sla.state]}>
                        {t.sla.state === "overdue"
                          ? "reply overdue"
                          : t.sla.state === "due"
                            ? "reply due"
                            : t.sla.state === "met"
                              ? "reply on time"
                              : "reply late"}
                      </Badge>
                      <Badge
                        tone={
                          t.status === "resolved"
                            ? "ok"
                            : t.status === "escalated"
                              ? "warn"
                              : "neutral"
                        }
                      >
                        {t.status.replace("_", " ")}
                      </Badge>
                      <select
                        value={t.priority}
                        onChange={(e) => patch(t.id, { priority: e.target.value })}
                        className="input h-8 py-0 text-xs"
                        aria-label="Priority"
                      >
                        {PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <select
                        value={t.assignedToId ?? ""}
                        onChange={(e) => patch(t.id, { assignedToId: e.target.value || null })}
                        className="input h-8 py-0 text-xs"
                        aria-label="Assignee"
                      >
                        <option value="">Unassigned</option>
                        {staff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.email}
                          </option>
                        ))}
                      </select>
                      {t.status !== "resolved" && (
                        <select
                          value={t.status}
                          onChange={(e) => {
                            if (e.target.value === "resolved") {
                              toggle(t.id);
                              setError("Open the ticket and write how it was resolved.");
                            } else patch(t.id, { status: e.target.value });
                          }}
                          className="input h-8 py-0 text-xs"
                          aria-label="Status"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                      )}
                      {t.status === "resolved" && (
                        <button
                          onClick={() => patch(t.id, { status: "open" })}
                          className="rounded-sm bg-navy/[0.06] px-2 py-1 text-xs"
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>

                  {openId === t.id && (
                    <div className="mt-3 rounded-sm bg-navy/[0.03] p-3">
                      <p className="whitespace-pre-wrap text-ink/70">{t.body}</p>
                      {!thread && <LoadingState />}
                      {thread && (
                        <>
                          <ul className="mt-3 space-y-2">
                            {thread.messages.map((m) => (
                              <li
                                key={m.id}
                                className={`rounded-sm p-2 text-xs ${m.internal ? "bg-yellow-50" : m.authorRole === "STUDENT" ? "bg-white" : "bg-navy/[0.06]"}`}
                              >
                                <span className="font-medium">
                                  {m.authorRole === "STUDENT" ? "Student" : "Staff"}
                                  {m.internal ? " (internal note)" : ""}
                                </span>{" "}
                                · {new Date(m.createdAt).toLocaleString()}
                                <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
                              </li>
                            ))}
                          </ul>
                          {t.status !== "resolved" ? (
                            <div className="mt-3 space-y-2">
                              <textarea
                                aria-label="Write a reply or an internal note"
                                value={reply}
                                onChange={(e) => setReply(e.target.value)}
                                rows={3}
                                className="input w-full"
                                placeholder="Write a reply or an internal note"
                              />
                              <div className="flex items-center gap-3">
                                <label className="flex items-center gap-1 text-xs">
                                  <input
                                    type="checkbox"
                                    checked={internal}
                                    onChange={(e) => setInternal(e.target.checked)}
                                  />{" "}
                                  Internal note (student cannot see it)
                                </label>
                                <button
                                  disabled={!reply.trim()}
                                  onClick={() => send(t.id)}
                                  className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper disabled:opacity-50"
                                >
                                  Send
                                </button>
                              </div>
                              <div className="flex items-center gap-2 pt-2">
                                <input
                                  aria-label="How was this resolved?"
                                  value={resolution}
                                  onChange={(e) => setResolution(e.target.value)}
                                  className="input flex-1 text-xs"
                                  placeholder="How was this resolved?"
                                />
                                <button
                                  disabled={resolution.trim().length < 5}
                                  onClick={() =>
                                    patch(t.id, { status: "resolved", resolutionNote: resolution })
                                  }
                                  className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper disabled:opacity-50"
                                >
                                  Resolve
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-3 text-xs text-ink/60">
                              Resolved. Reopen the ticket to reply.
                            </p>
                          )}
                          <details className="mt-3 text-xs text-ink/60">
                            <summary>History ({thread.events.length})</summary>
                            <ul className="mt-1 space-y-0.5">
                              {thread.events.map((e) => (
                                <li key={e.id}>
                                  {new Date(e.createdAt).toLocaleString()} — {e.type}
                                  {e.fromValue || e.toValue
                                    ? `: ${e.fromValue ?? "—"} → ${e.toValue ?? "—"}`
                                    : ""}
                                </li>
                              ))}
                            </ul>
                          </details>
                          <TicketWorkflowActions
                            ticketId={t.id}
                            status={t.status}
                            staff={staff}
                            canAudit
                            onChanged={() => {
                              load();
                              loadThread(t.id);
                            }}
                          />
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PortalSection>
      </div>
      <div className="mt-8">
        <PortalSection title="Help articles (knowledge base)">
          <SupportKbAdmin />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
