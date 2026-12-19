import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";

// Must match BROADCAST_ROLES in backend/src/lib/notification-audience-rules.ts (the API is the real gate).
const BROADCAST_ROLES = [
  "REGISTRAR",
  "ADMISSIONS_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ICT_ADMIN",
  "SUPER_ADMIN",
];
const AUDIENCE_ROLES = [
  "STUDENT",
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "LIBRARIAN",
  "COUNSELLOR",
  "ALUMNUS",
  "APPLICANT",
];
type Preview = {
  count: number;
  inactive: number;
  truncated: boolean;
  sample: { id: string; email: string; role: string }[];
};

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

type Notice = {
  id: string;
  channel: string;
  title: string;
  body: string;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
};

export default function AdminNotifications() {
  const userName = useCurrentUserName();
  const [mine, setMine] = useState<Notice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canBroadcast = BROADCAST_ROLES.includes(getRole() ?? "");
  const [kind, setKind] = useState<"users" | "roles" | "course">("roles");
  const [roles, setRoles] = useState<string[]>(["STUDENT"]);
  const [courseId, setCourseId] = useState("");
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [userIds, setUserIds] = useState("");
  const [channel, setChannel] = useState<"email" | "sms" | "push" | "in_app">("in_app");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  function loadMine() {
    apiFetch<Notice[]>("/notifications/mine")
      .then(setMine)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load notifications."),
      );
  }
  useEffect(loadMine, []);
  useEffect(() => {
    if (canBroadcast)
      apiFetch<{ id: string; title: string }[]>("/notifications/broadcast/courses")
        .then(setCourses)
        .catch(() => setCourses([]));
  }, [canBroadcast]);

  function audienceBody() {
    const ids = userIds
      .split(/[\n,]/)
      .map((x) => x.trim())
      .filter(Boolean);
    return kind === "users"
      ? { kind, userIds: ids }
      : kind === "roles"
        ? { kind, roles }
        : { kind, courseId };
  }

  async function previewAudience() {
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      setPreview(
        await apiFetch<Preview>("/notifications/broadcast/preview", {
          method: "POST",
          body: JSON.stringify(audienceBody()),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not work out who would receive this.");
    }
  }

  async function markRead(id: string) {
    try {
      await apiFetch(`/notifications/${id}/read`, { method: "PATCH" });
      loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark as read.");
    }
  }

  async function sendBroadcast(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiFetch<{
        results: { userId: string; sent?: boolean }[];
        summary?: { message: string };
        truncated?: boolean;
      }>("/notifications/broadcast", {
        method: "POST",
        body: JSON.stringify({ ...audienceBody(), channel, title, body }),
      });
      setNotice(
        (res.summary?.message ?? `Sent to ${res.results.length} recipients.`) +
          (res.truncated
            ? " The audience was larger than 2,000, so only the first 2,000 were messaged."
            : ""),
      );
      setPreview(null);
      setUserIds("");
      setTitle("");
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send broadcast.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Notifications</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Your own notifications are listed first.
        {canBroadcast
          ? " You can also broadcast to people, roles or a course."
          : " Broadcasting is limited to the Registrar, Admissions Officer, Principal, Deputy Principal, ICT Admin and Super Admin."}
      </p>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}
      {notice && <p className="mt-4 text-sm text-forest">{notice}</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="My notifications">
          {mine && mine.length === 0 && <p className="text-sm text-ink/50">Nothing yet.</p>}
          <ul aria-live="polite" aria-label="Notifications" className="divide-y divide-line">
            {mine?.map((n) => (
              <li key={n.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="mt-1 text-xs text-ink/55">{n.body}</p>
                    <p className="mt-1 text-xs text-ink/40">
                      {n.channel} · {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {n.readAt ? (
                      <Badge tone="neutral">Read</Badge>
                    ) : (
                      <Badge tone="warn">Unread</Badge>
                    )}
                    {!n.readAt && (
                      <button
                        onClick={() => markRead(n.id)}
                        className="text-xs font-medium text-forest hover:underline"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </PortalSection>

        {canBroadcast && (
          <PortalSection title="Broadcast">
            <form onSubmit={sendBroadcast} className="space-y-3">
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind);
                  setPreview(null);
                }}
                className="input"
                aria-label="Audience"
              >
                <option value="roles">A role (for example all students)</option>
                <option value="course">Students of a course</option>
                <option value="users">Specific people (user IDs)</option>
              </select>
              {kind === "roles" && (
                <div className="flex flex-wrap gap-3 text-sm">
                  {AUDIENCE_ROLES.map((r) => (
                    <label key={r} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={roles.includes(r)}
                        onChange={(e) => {
                          setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r));
                          setPreview(null);
                        }}
                      />
                      {r.replace(/_/g, " ").toLowerCase()}
                    </label>
                  ))}
                </div>
              )}
              {kind === "course" && (
                <select
                  aria-label="Choose a course"
                  value={courseId}
                  onChange={(e) => {
                    setCourseId(e.target.value);
                    setPreview(null);
                  }}
                  className="input"
                  required
                >
                  <option value="">Choose a course…</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              )}
              {kind === "users" && (
                <textarea
                  aria-label="Recipient user IDs, one per line or comma-separated"
                  value={userIds}
                  onChange={(e) => {
                    setUserIds(e.target.value);
                    setPreview(null);
                  }}
                  placeholder="Recipient user IDs, one per line or comma-separated"
                  rows={3}
                  className="input"
                  required
                />
              )}
              <button
                type="button"
                onClick={previewAudience}
                className="text-xs font-medium text-forest hover:underline"
              >
                Check who would receive this
              </button>
              {preview && (
                <p className="text-xs text-ink/60">
                  {preview.count} active recipient{preview.count === 1 ? "" : "s"}
                  {preview.inactive
                    ? `, ${preview.inactive} inactive account${preview.inactive === 1 ? "" : "s"} skipped`
                    : ""}
                  {preview.truncated ? " (capped at 2,000)" : ""}.
                  {preview.sample.length > 0 &&
                    ` For example: ${preview.sample.map((p) => p.email).join(", ")}.`}
                </p>
              )}
              <select
                aria-label="Channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as typeof channel)}
                className="input"
              >
                <option value="in_app">In-app</option>
                <option value="email">Email</option>
                <option value="sms">SMS</option>
                <option value="push">Push</option>
              </select>
              <input
                aria-label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                maxLength={120}
                className="input"
                required
              />
              <textarea
                aria-label="Message"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Message"
                rows={4}
                maxLength={2000}
                className="input"
                required
              />
              <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">
                {busy ? "Sending…" : "Send broadcast"}
              </button>
            </form>
          </PortalSection>
        )}
      </div>
    </PortalShell>
  );
}
