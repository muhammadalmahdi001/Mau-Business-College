import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import FormField from "../../components/portal/FormField"; // A30 UX004
import { splitServerError } from "../../lib/field-errors";
import { apiFetch, useCurrentUserName } from "../../lib/api";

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

type RplEv = {
  id: string;
  title: string;
  description: string;
  evidenceUrl: string | null;
  status: string;
  reviewNote: string | null;
};

function EvidencePanel({
  appId,
  locked,
  onError,
}: {
  appId: string;
  locked: boolean;
  onError: (m: string) => void;
}) {
  const [items, setItems] = useState<RplEv[] | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  function load() {
    apiFetch<RplEv[]>(`/rpl/applications/${appId}/evidence`)
      .then(setItems)
      .catch((e) => onError(e instanceof Error ? e.message : "Could not load evidence."));
  }
  useEffect(load, [appId]);

  async function add() {
    setFieldError(null);
    try {
      await apiFetch(`/rpl/applications/${appId}/evidence`, {
        method: "POST",
        body: JSON.stringify({ title, description, evidenceUrl: url || null }),
      });
      setTitle("");
      setDescription("");
      setUrl("");
      load();
    } catch (e) {
      setFieldError(e instanceof Error ? e.message : "Could not add evidence.");
    }
  }
  async function review(id: string, status: "accepted" | "rejected") {
    const note =
      status === "rejected" ? (window.prompt("Why is this evidence rejected?") ?? "") : null;
    if (status === "rejected" && !note) return;
    try {
      await apiFetch(`/rpl/evidence/${id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ status, note }),
      });
      load();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not review evidence.");
    }
  }

  return (
    <div className="mt-3 rounded border border-line p-3">
      <p className="text-xs font-medium">Evidence ({items?.length ?? 0})</p>
      <ul className="mt-2 space-y-2">
        {items?.map((e) => (
          <li key={e.id} className="text-xs">
            <span className="font-medium">{e.title}</span>{" "}
            <Badge tone={e.status === "accepted" ? "ok" : "warn"}>{e.status}</Badge>
            <p className="text-ink/60">{e.description}</p>
            {e.evidenceUrl && (
              <a
                className="text-navy hover:underline"
                href={e.evidenceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open evidence
              </a>
            )}
            {e.reviewNote && <p className="text-ink/50">Note: {e.reviewNote}</p>}
            {e.status === "pending" && (
              <span className="ml-2">
                <button
                  onClick={() => review(e.id, "accepted")}
                  className="text-forest hover:underline"
                >
                  Accept
                </button>{" "}
                <button
                  onClick={() => review(e.id, "rejected")}
                  className="text-red-700 hover:underline"
                >
                  Reject
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!locked && (
        <div className="mt-3 grid gap-2">
          {(() => {
            const where = splitServerError(fieldError, {
              "rpl-title": ["title"],
              "rpl-desc": ["describe", "description"],
              "rpl-url": ["link", "file", "attach"],
            });
            const e = (id: string) => (where.field === id ? (fieldError ?? undefined) : undefined);
            return (
              <>
                <FormField id="rpl-title" label="Title" required error={e("rpl-title")}>
                  {(f) => (
                    <input
                      {...f}
                      className="rounded border border-line px-2 py-1 text-xs"
                      value={title}
                      onChange={(ev) => setTitle(ev.target.value)}
                    />
                  )}
                </FormField>
                <FormField id="rpl-desc" label="What this shows" required error={e("rpl-desc")}>
                  {(f) => (
                    <textarea
                      {...f}
                      className="rounded border border-line px-2 py-1 text-xs"
                      value={description}
                      onChange={(ev) => setDescription(ev.target.value)}
                    />
                  )}
                </FormField>
                <FormField
                  id="rpl-url"
                  label="Link to the evidence"
                  hint="Certificate, logbook or work sample (https://)"
                  error={e("rpl-url")}
                >
                  {(f) => (
                    <input
                      {...f}
                      className="rounded border border-line px-2 py-1 text-xs"
                      value={url}
                      onChange={(ev) => setUrl(ev.target.value)}
                    />
                  )}
                </FormField>
                {where.form && (
                  <p role="alert" className="text-xs text-red-700">
                    {where.form}
                  </p>
                )}
              </>
            );
          })()}
          <button
            onClick={add}
            className="justify-self-start text-xs font-medium text-navy hover:underline"
          >
            Add evidence
          </button>
        </div>
      )}
    </div>
  );
}

type RplApp = {
  id: string;
  applicantName: string;
  applicantEmail: string;
  experienceSummary: string;
  status: string;
  decision: string | null;
  programme: { name: string };
};

export default function AdminRpl() {
  const userName = useCurrentUserName();
  const [apps, setApps] = useState<RplApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiFetch<RplApp[]>("/rpl/applications")
      .then(setApps)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load RPL applications."),
      );
  }
  useEffect(load, []);

  async function advance(id: string, status: "portfolio_requested" | "assessing") {
    try {
      await apiFetch(`/rpl/applications/${id}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update stage.");
    }
  }

  async function decide(id: string, decision: "full_credit" | "partial_credit" | "denied") {
    try {
      await apiFetch(`/rpl/applications/${id}/decision`, {
        method: "PATCH",
        body: JSON.stringify({ decision, creditedUnits: [] }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record decision.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Recognition of Prior Learning</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Evidence in → portfolio requested → assessed → decided. Credit is never awarded
        automatically — every decision needs a named assessor.
      </p>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      <div className="mt-8">
        <PortalSection title="Applications">
          {apps && apps.length === 0 && (
            <p className="text-sm text-ink/50">No RPL applications yet.</p>
          )}
          <ul className="divide-y divide-line">
            {apps?.map((a) => (
              <li key={a.id} className="py-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">
                      {a.applicantName}{" "}
                      <span className="text-xs text-ink/40">({a.applicantEmail})</span>
                    </p>
                    <p className="mt-1 text-xs text-navy">{a.programme.name}</p>
                    <p className="mt-2 text-sm text-ink/65">{a.experienceSummary}</p>
                  </div>
                  <Badge tone={a.status === "decided" ? "ok" : "warn"}>
                    {a.status.replace("_", " ")}
                  </Badge>
                </div>
                {a.status === "submitted" && (
                  <button
                    onClick={() => advance(a.id, "portfolio_requested")}
                    className="mt-3 text-xs font-medium text-navy hover:underline"
                  >
                    Request portfolio
                  </button>
                )}
                {a.status === "portfolio_requested" && (
                  <button
                    onClick={() => advance(a.id, "assessing")}
                    className="mt-3 text-xs font-medium text-navy hover:underline"
                  >
                    Move to assessment
                  </button>
                )}
                {a.status === "assessing" && (
                  <div className="mt-3 flex gap-3">
                    <button
                      onClick={() => decide(a.id, "full_credit")}
                      className="text-xs font-medium text-forest hover:underline"
                    >
                      Full credit
                    </button>
                    <button
                      onClick={() => decide(a.id, "partial_credit")}
                      className="text-xs font-medium text-gold-dark hover:underline"
                    >
                      Partial credit
                    </button>
                    <button
                      onClick={() => decide(a.id, "denied")}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Deny
                    </button>
                  </div>
                )}
                <EvidencePanel appId={a.id} locked={a.status === "decided"} onError={setError} />
                {a.decision && (
                  <p className="mt-2 text-xs text-ink/50">
                    Decision: {a.decision.replace("_", " ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
