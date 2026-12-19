import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  apiFetch,
  apiFetchBlob,
  openOrDownloadBlob,
  useCurrentUserName,
  getRole,
} from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";
import { LoadingState } from "../../components/portal/StateViews";

const baseLinks = [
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

const links = [...baseLinks, ...A18_LINKS];

type LogRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  user: { email: string; role: string } | null;
};
type Result = { total: number; page: number; pageSize: number; rows: LogRow[] };
type Facets = { actions: string[]; entityTypes: string[] };
const CAN_EXPORT = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"];
const field = "border border-line bg-white px-3 py-2 text-sm";

// A19 (ADM030, ADM037, DATA029) — searchable audit log with an administrative-actions view and CSV export.
export default function AdminAuditLog() {
  const userName = useCurrentUserName();
  const role = getRole();
  const [data, setData] = useState<Result | null>(null);
  const [facets, setFacets] = useState<Facets>({ actions: [], entityTypes: [] });
  const [error, setError] = useState<string | null>(null);
  const [adminOnly, setAdminOnly] = useState(false);
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const query = useCallback(
    (withPage: boolean) => {
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim());
      if (action) p.set("action", action);
      if (entityType) p.set("entityType", entityType);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (withPage) {
        p.set("page", String(page));
        p.set("pageSize", "50");
      }
      const s = p.toString();
      return s ? `?${s}` : "";
    },
    [q, action, entityType, from, to, page],
  );

  const load = useCallback(() => {
    setError(null);
    apiFetch<Result>(`/admin-overview/${adminOnly ? "admin-actions" : "audit"}${query(true)}`)
      .then(setData)
      .catch((err) => {
        setData(null);
        setError(err instanceof Error ? err.message : "Could not load the audit log.");
      });
  }, [adminOnly, query]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    apiFetch<Facets>("/admin-overview/audit/facets")
      .then(setFacets)
      .catch(() => undefined);
  }, []);

  async function download() {
    try {
      const { blob, filename } = await apiFetchBlob(
        `/admin-overview/${adminOnly ? "admin-actions" : "audit"}.csv${query(false)}`,
      );
      openOrDownloadBlob(blob, filename ?? "audit-log.csv");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export the audit log.");
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Audit log</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Every sensitive action — admissions decisions, grading, user changes, credential issuance —
        is recorded here with who did it and when.
      </p>

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className="text-xs text-ink/60">
          Search
          <input
            className={`${field} mt-1 block w-56`}
            placeholder="action, entity, id or e-mail"
            value={q}
            onChange={(e) => reset(() => setQ(e.target.value))}
          />
        </label>
        <label className="text-xs text-ink/60">
          Action
          <select
            className={`${field} mt-1 block`}
            value={action}
            onChange={(e) => reset(() => setAction(e.target.value))}
          >
            <option value="">Any action</option>
            {facets.actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-ink/60">
          Entity
          <select
            className={`${field} mt-1 block`}
            value={entityType}
            onChange={(e) => reset(() => setEntityType(e.target.value))}
          >
            <option value="">Any entity</option>
            {facets.entityTypes.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-ink/60">
          From
          <input
            type="date"
            className={`${field} mt-1 block`}
            value={from}
            onChange={(e) => reset(() => setFrom(e.target.value))}
          />
        </label>
        <label className="text-xs text-ink/60">
          To
          <input
            type="date"
            className={`${field} mt-1 block`}
            value={to}
            onChange={(e) => reset(() => setTo(e.target.value))}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={adminOnly}
            onChange={(e) => reset(() => setAdminOnly(e.target.checked))}
          />{" "}
          Administrative actions only
        </label>
        {role && CAN_EXPORT.includes(role) && (
          <button type="button" className="btn-primary" onClick={download}>
            Export CSV
          </button>
        )}
      </div>

      {error && <p className="mt-6 text-sm text-navy-dark">{error}</p>}

      <div className="mt-6">
        <PortalSection title={adminOnly ? "Administrative action history" : "Activity"}>
          {!data && !error && <LoadingState />}
          {data && data.rows.length === 0 && (
            <p className="text-sm text-ink/50">No entries match these filters.</p>
          )}
          {data && data.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-ink/50">
                    <th className="pb-3 pr-4 font-medium">When</th>
                    <th className="pb-3 pr-4 font-medium">Actor</th>
                    <th className="pb-3 pr-4 font-medium">Action</th>
                    <th className="pb-3 font-medium">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rows.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 pr-4 text-ink/60">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4">
                        {l.user ? `${l.user.email} (${l.user.role})` : "System"}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{l.action}</td>
                      <td className="py-3 font-mono text-xs text-ink/50">
                        {l.entityType} · {l.entityId.slice(0, 8)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && (
            <div className="mt-4 flex items-center justify-between text-sm text-ink/60">
              <span>
                {data.total} entr{data.total === 1 ? "y" : "ies"} · page {data.page} of {pages}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className="border border-line px-3 py-1 disabled:opacity-40"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="border border-line px-3 py-1 disabled:opacity-40"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </span>
            </div>
          )}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
