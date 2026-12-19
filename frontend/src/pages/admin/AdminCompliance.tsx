import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";
import { LoadingState } from "../../components/portal/StateViews";
import { A18_LINKS } from "../../lib/a18-links";

const links = [
  ...A18_LINKS,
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

type ComplianceRow = {
  id: string;
  regulator: string;
  category: string;
  requirement: string;
  mandatory: boolean;
  status: string;
  evidenceDocUrl: string | null;
  nextReviewDue: string | null;
};

const statusTone: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  met: "ok",
  in_progress: "warn",
  pending: "neutral",
  expired: "danger",
};

export default function AdminCompliance() {
  const userName = useCurrentUserName();
  const [rows, setRows] = useState<ComplianceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [version, setVersion] = useState(0); // A25: bumped after a create/edit so the list and the counts reload
  const canEdit = ["QA_OFFICER", "SUPER_ADMIN"].includes(getRole() ?? ""); // same list as the API (POST/PATCH /compliance)
  useEffect(() => {
    apiFetch<ComplianceRow[]>("/compliance")
      .then(setRows)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load the evidence vault."),
      );
  }, [version]);

  const grouped = rows?.reduce<Record<string, ComplianceRow[]>>((acc, r) => {
    (acc[r.regulator] ??= []).push(r);
    return acc;
  }, {});

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Accreditation evidence vault</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Every regulatory requirement, its current status, and the evidence behind it — ready to show
        an inspector directly from this screen.
      </p>

      {error && <p className="mt-6 text-sm text-navy-dark">{error}</p>}

      <div className="mt-6">
        <RegisterStatusPanel version={version} />
      </div>
      {canEdit && (
        <div className="mt-6">
          <RequirementCreate onSaved={() => setVersion((v) => v + 1)} />
        </div>
      )}

      {grouped &&
        Object.entries(grouped).map(([regulator, items]) => (
          <div key={regulator} className="mt-8">
            <PortalSection title={regulator}>
              <div className="divide-y divide-line">
                {items.map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-3 text-sm">
                    <div>
                      <p>{r.requirement}</p>
                      {r.nextReviewDue && (
                        <p className="text-xs text-ink/40">
                          Next review: {new Date(r.nextReviewDue).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      {r.category !== "general" && (
                        <Badge tone="neutral">{r.category.replace("_", " ")}</Badge>
                      )}
                      {r.evidenceDocUrl ? (
                        <a href={r.evidenceDocUrl} className="text-xs text-navy hover:underline">
                          Evidence
                        </a>
                      ) : (
                        <span className="text-xs text-ink/30">No evidence filed</span>
                      )}
                      {canEdit ? (
                        <StatusSelect
                          id={r.id}
                          status={r.status}
                          onSaved={() => setVersion((v) => v + 1)}
                        />
                      ) : (
                        <Badge tone={statusTone[r.status] ?? "neutral"}>
                          {r.status.replace("_", " ")}
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </PortalSection>
          </div>
        ))}

      {/* AI022/QA040 — AI QA assistant, grounded in real compliance data. */}
      <div className="mt-8">
        <QaAssistant />
      </div>

      {/* AD020 — institutional records: policy documents plus an
          aggregated real view combining them with meeting minutes and
          calendar events. */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <PolicyDocuments />
        <InstitutionalRecords />
      </div>
    </PortalShell>
  );
}

function PolicyDocuments() {
  type Doc = { id: string; title: string; category: string; version: number; documentUrl: string };
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<
    "academic" | "financial" | "hr" | "it" | "safeguarding" | "other"
  >("academic");
  const [documentUrl, setDocumentUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiFetch<Doc[]>("/compliance/policy-documents")
      .then(setDocs)
      .catch(() => setDocs([]));
  }
  useEffect(load, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/compliance/policy-documents", {
        method: "POST",
        body: JSON.stringify({ title, category, documentUrl }),
      });
      setTitle("");
      setDocumentUrl("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add document.");
    }
  }

  return (
    <PortalSection title="Policy documents">
      <ul className="divide-y divide-line">
        {docs?.map((d) => (
          <li key={d.id} className="py-2 text-sm">
            <a href={d.documentUrl} target="_blank" rel="noreferrer" className="underline">
              {d.title}
            </a>
            <span className="ml-2 text-xs text-ink/45">
              v{d.version} · {d.category}
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="mt-3 space-y-2 border-t border-line pt-3">
        <input
          aria-label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          className="input"
        />
        <select
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}
          className="input"
        >
          <option value="academic">Academic</option>
          <option value="financial">Financial</option>
          <option value="hr">HR</option>
          <option value="it">IT</option>
          <option value="safeguarding">Safeguarding</option>
          <option value="other">Other</option>
        </select>
        <input
          aria-label="Document URL"
          value={documentUrl}
          onChange={(e) => setDocumentUrl(e.target.value)}
          placeholder="Document URL"
          className="input"
        />
        <button type="submit" className="btn-primary">
          Add policy document
        </button>
      </form>
      {error && <p className="mt-2 text-xs text-navy-dark">{error}</p>}
    </PortalSection>
  );
}

function InstitutionalRecords() {
  type Records = {
    policyDocuments: { id: string; title: string; category: string }[];
    meetingMinutes: { id: string; committee: string; title: string; scheduledAt: string }[];
    calendarEvents: { id: string; title: string; type: string; startDate: string }[];
  };
  const [records, setRecords] = useState<Records | null>(null);

  useEffect(() => {
    apiFetch<Records>("/compliance/institutional-records")
      .then(setRecords)
      .catch(() => undefined);
  }, []);

  return (
    <PortalSection title="Institutional records archive">
      {records && (
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Meeting minutes
            </p>
            <ul className="mt-1 space-y-1">
              {records.meetingMinutes.slice(0, 5).map((m) => (
                <li key={m.id} className="text-sm">
                  {m.committee} — {m.title}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              Calendar events
            </p>
            <ul className="mt-1 space-y-1">
              {records.calendarEvents.slice(0, 5).map((c) => (
                <li key={c.id} className="text-sm">
                  {c.title} ({c.type.replace("_", " ")})
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </PortalSection>
  );
}

function QaAssistant() {
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    const userMessage = { role: "user" as const, content: input };
    setMessages((m) => [...m, userMessage]);
    setInput("");
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ reply: string }>("/ai/qa-assistant", {
        method: "POST",
        body: JSON.stringify({ message: userMessage.content }),
      });
      setMessages((m) => [...m, { role: "assistant", content: res.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the assistant.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <PortalSection title="AI QA assistant">
      <p className="text-xs text-ink/50">
        Grounded in real compliance-requirement and corrective-action data — it identifies risks
        from what's on record, but cannot certify actual regulatory compliance on the institution's
        behalf.
      </p>
      <div className="mt-3 space-y-2">
        {messages.map((m, i) => (
          <div key={i} className={`text-sm ${m.role === "user" ? "font-medium" : "text-ink/75"}`}>
            {m.content}
          </div>
        ))}
        {loading && <p className="text-sm text-ink/40">Thinking…</p>}
        {error && <p className="text-sm text-navy-dark">{error}</p>}
      </div>
      <form onSubmit={submit} className="mt-3 flex gap-3">
        <input
          aria-label="e.g. Which requirements have overdue reviews?"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. Which requirements have overdue reviews?"
          className="input flex-1"
        />
        <button type="submit" className="btn-primary" disabled={loading}>
          Ask
        </button>
      </form>
    </PortalSection>
  );
}

// A25 (REG025) — status counts for the whole register, from GET /compliance/status-counts.
type Counts = {
  total: number;
  byStatus: Record<string, number>;
  overdueReview: number;
  reviewDueSoon: number;
  mandatoryNotMet: number;
  noEvidence: number;
  percentMet: number;
  byRegulator: { regulator: string; total: number; met: number; percentMet: number }[];
};
function RegisterStatusPanel({ version }: { version: number }) {
  const [c, setC] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<Counts>("/compliance/status-counts")
      .then(setC)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the status counts."));
  }, [version]);
  if (error)
    return (
      <p role="alert" className="text-sm text-navy-dark">
        {error}
      </p>
    );
  if (!c) return <LoadingState label="Counting requirements…" />;
  const cell = (label: string, value: number | string, tone = "") => (
    <div className="border border-line bg-white p-3">
      <p className="text-xs text-ink/50">{label}</p>
      <p className={`font-display text-xl ${tone}`}>{value}</p>
    </div>
  );
  return (
    <PortalSection title="Compliance status">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cell("Requirements", c.total)}
        {cell("Met", `${c.byStatus.met ?? 0} (${c.percentMet}%)`)}
        {cell("In progress", c.byStatus.in_progress ?? 0)}
        {cell("Pending", c.byStatus.pending ?? 0)}
        {cell(
          "Expired",
          c.byStatus.expired ?? 0,
          (c.byStatus.expired ?? 0) > 0 ? "text-red-700" : "",
        )}
        {cell("Reviews overdue", c.overdueReview, c.overdueReview > 0 ? "text-red-700" : "")}
        {cell("Reviews due in 30 days", c.reviewDueSoon)}
        {cell("Mandatory, not met", c.mandatoryNotMet, c.mandatoryNotMet > 0 ? "text-red-700" : "")}
      </div>
      <p className="mt-2 text-xs text-ink/50">
        {c.noEvidence} requirement(s) have no evidence filed.
      </p>
      <ul className="mt-2 divide-y divide-line text-sm">
        {c.byRegulator.map((r) => (
          <li key={r.regulator} className="flex justify-between py-1.5">
            <span>{r.regulator}</span>
            <span className="text-ink/60">
              {r.met} of {r.total} met ({r.percentMet}%)
            </span>
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}

// A25 (REG001) — add a requirement to the register (QA officer, super admin).
const CATEGORIES = [
  "general",
  "odel",
  "facility",
  "ict",
  "learner_support",
  "assessment",
  "course_material",
];
function RequirementCreate({ onSaved }: { onSaved: () => void }) {
  const [f, setF] = useState({
    regulator: "",
    requirement: "",
    category: "general",
    mandatory: true,
    nextReviewDue: "",
    sourceDocument: "",
    sourceVersion: "",
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(undefined);
    try {
      await apiFetch("/compliance", {
        method: "POST",
        body: JSON.stringify({
          regulator: f.regulator,
          requirement: f.requirement,
          category: f.category,
          mandatory: f.mandatory,
          status: "pending",
          ...(f.nextReviewDue ? { nextReviewDue: new Date(f.nextReviewDue).toISOString() } : {}),
          ...(f.sourceDocument ? { sourceDocument: f.sourceDocument } : {}),
          ...(f.sourceVersion ? { sourceVersion: f.sourceVersion } : {}),
        }),
      });
      setF({ ...f, requirement: "", nextReviewDue: "", sourceDocument: "", sourceVersion: "" });
      setMsg({ ok: true, text: "Requirement added." });
      onSaved();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Could not add the requirement.",
      });
    }
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <PortalSection title="Add a requirement">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Regulator
          <input
            required
            value={f.regulator}
            onChange={set("regulator")}
            placeholder="TVETA"
            className="input mt-1"
          />
        </label>
        <label className="block text-sm">
          Category
          <select value={f.category} onChange={set("category")} className="input mt-1">
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          Requirement
          <textarea
            required
            rows={2}
            value={f.requirement}
            onChange={set("requirement")}
            className="input mt-1"
          />
        </label>
        <label className="block text-sm">
          Source document
          <input value={f.sourceDocument} onChange={set("sourceDocument")} className="input mt-1" />
        </label>
        <label className="block text-sm">
          Edition / version
          <input value={f.sourceVersion} onChange={set("sourceVersion")} className="input mt-1" />
        </label>
        <label className="block text-sm">
          Next review
          <input
            type="date"
            value={f.nextReviewDue}
            onChange={set("nextReviewDue")}
            className="input mt-1"
          />
        </label>
        <label className="flex items-center gap-2 pt-6 text-sm">
          <input
            type="checkbox"
            checked={f.mandatory}
            onChange={(e) => setF({ ...f, mandatory: e.target.checked })}
          />
          Mandatory
        </label>
        <div className="sm:col-span-2 flex items-center gap-3">
          <button type="submit" className="btn-primary">
            Add requirement
          </button>
          {msg && (
            <span
              role={msg.ok ? "status" : "alert"}
              className={`text-xs ${msg.ok ? "text-ink/60" : "text-red-700"}`}
            >
              {msg.text}
            </span>
          )}
        </div>
      </form>
    </PortalSection>
  );
}

// A25 (REG001) — change a requirement's status in place.
function StatusSelect({
  id,
  status,
  onSaved,
}: {
  id: string;
  status: string;
  onSaved: () => void;
}) {
  const [err, setErr] = useState<string | null>(null);
  async function change(next: string) {
    setErr(null);
    try {
      await apiFetch(`/compliance/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    }
  }
  return (
    <span className="flex flex-col items-end">
      <select
        aria-label="Requirement status"
        value={status}
        onChange={(e) => void change(e.target.value)}
        className="input w-auto py-1 text-xs"
      >
        {["pending", "in_progress", "met", "expired"].map((x) => (
          <option key={x} value={x}>
            {x.replace("_", " ")}
          </option>
        ))}
      </select>
      {err && (
        <span role="alert" className="text-[11px] text-red-700">
          {err}
        </span>
      )}
    </span>
  );
}
