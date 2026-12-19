import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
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

type Resource = {
  id: string;
  title: string;
  author: string | null;
  subject?: string | null;
  type: string;
  licence: string | null;
  metadata: Record<string, string> | null;
};
type UsageRow = {
  resourceId: string;
  title: string;
  views: number;
  bookmarks: number;
  checkouts: number;
  total?: number;
};
type UsageReport = {
  windowDays: number | null;
  rows: UsageRow[];
  totals: {
    views: number;
    bookmarks: number;
    checkouts: number;
    uniqueReaders: number;
    resourcesUsed: number;
    resourcesUnused: number;
  };
};

// LB005–010 — the fields a librarian can record per resource type, kept in
// sync with resourceMetadataKeysByType in backend/src/routes/library.ts.
const metadataFieldsByType: Record<string, { key: string; label: string }[]> = {
  ebook: [
    { key: "isbn", label: "ISBN" },
    { key: "edition", label: "Edition" },
    { key: "publisher", label: "Publisher" },
  ],
  journal: [
    { key: "volume", label: "Volume" },
    { key: "issue", label: "Issue" },
    { key: "doi", label: "DOI" },
    { key: "publisher", label: "Publisher" },
  ],
  oer: [
    { key: "license", label: "Open licence (e.g. CC-BY)" },
    { key: "format", label: "Format" },
  ],
  video: [
    { key: "durationMinutes", label: "Duration (minutes)" },
    { key: "transcriptUrl", label: "Transcript URL" },
  ],
  case_study: [
    { key: "industry", label: "Industry" },
    { key: "organisation", label: "Organisation" },
  ],
  government_doc: [
    { key: "agency", label: "Issuing agency" },
    { key: "referenceNumber", label: "Reference number" },
    { key: "publicationDate", label: "Publication date" },
  ],
};

// LIB010: every type can record a publication year (used by the year filter and by citations).
for (const fields of Object.values(metadataFieldsByType))
  fields.push({ key: "year", label: "Publication year (e.g. 2021)" });

export default function AdminLibraryAdmin() {
  const userName = useCurrentUserName();
  const [resources, setResources] = useState<Resource[] | null>(null);
  const [report, setReport] = useState<UsageReport | null>(null);
  const [days, setDays] = useState("");
  const [editing, setEditing] = useState<{
    id: string;
    title: string;
    author: string;
    subject: string;
    licence: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [type, setType] = useState<
    "ebook" | "journal" | "oer" | "video" | "case_study" | "government_doc"
  >("ebook");
  const [licence, setLicence] = useState<"open" | "licensed" | "restricted">("open");
  const [content, setContent] = useState("");
  const [metadata, setMetadata] = useState<Record<string, string>>({});
  const [grantUserId, setGrantUserId] = useState("");
  const [grantResourceId, setGrantResourceId] = useState("");

  function load() {
    apiFetch<Resource[]>("/library")
      .then(setResources)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load resources."));
    apiFetch<UsageReport>(`/library/analytics/report${days ? `?days=${days}` : ""}`)
      .then(setReport)
      .catch(() => undefined);
  }
  useEffect(load, [days]);

  async function saveEdit() {
    if (!editing) return;
    setError(null);
    try {
      await apiFetch(`/library/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editing.title,
          author: editing.author,
          subject: editing.subject,
          licence: editing.licence,
        }),
      });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    }
  }

  async function removeResource(r: Resource) {
    if (
      !(await confirmAction(
        `Remove "${r.title}" from the catalogue? Students' bookmarks, reading-list entries, annotations and access grants for it are removed too.`,
      ))
    )
      return;
    setError(null);
    try {
      await apiFetch(`/library/${r.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the resource.");
    }
  }

  async function addResource(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/library", {
        method: "POST",
        body: JSON.stringify({
          title,
          author: author || undefined,
          type,
          licence,
          content: content || undefined,
          metadata: Object.keys(metadata).length ? metadata : undefined,
        }),
      });
      setTitle("");
      setAuthor("");
      setContent("");
      setMetadata({});
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add resource.");
    }
  }

  async function grantAccess(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/library/${grantResourceId}/grant-access`, {
        method: "POST",
        body: JSON.stringify({ userId: grantUserId }),
      });
      setGrantUserId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grant access.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Library administration</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Manage the catalogue (add, edit, remove), grant access to restricted resources, and see real
        usage analytics.
      </p>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Catalogue">
          <ul className="divide-y divide-line">
            {resources?.map((r) => (
              <li key={r.id} className="py-2 text-sm">
                {editing?.id === r.id ? (
                  <div className="space-y-1">
                    <input
                      value={editing.title}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                      className="input"
                      placeholder="Title"
                    />
                    <input
                      value={editing.author}
                      onChange={(e) => setEditing({ ...editing, author: e.target.value })}
                      className="input"
                      placeholder="Author"
                    />
                    <input
                      value={editing.subject}
                      onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                      className="input"
                      placeholder="Subject"
                    />
                    <select
                      value={editing.licence}
                      onChange={(e) => setEditing({ ...editing, licence: e.target.value })}
                      className="input"
                    >
                      <option value="open">Open</option>
                      <option value="licensed">Licensed</option>
                      <option value="restricted">Restricted</option>
                    </select>
                    <div className="flex gap-2">
                      <button className="btn-primary text-xs" onClick={saveEdit}>
                        Save
                      </button>
                      <button className="btn-secondary text-xs" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {r.title} {r.author ? `— ${r.author}` : ""}
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge
                          tone={
                            r.licence === "restricted"
                              ? "danger"
                              : r.licence === "licensed"
                                ? "warn"
                                : "ok"
                          }
                        >
                          {r.licence ?? "open"}
                        </Badge>
                        <button
                          className="text-xs text-ink/50 hover:text-navy"
                          onClick={() =>
                            setEditing({
                              id: r.id,
                              title: r.title,
                              author: r.author ?? "",
                              subject: r.subject ?? "",
                              licence: r.licence ?? "open",
                            })
                          }
                        >
                          Edit
                        </button>
                        <button
                          className="text-xs text-ink/50 hover:text-navy-dark"
                          onClick={() => removeResource(r)}
                        >
                          Remove
                        </button>
                      </span>
                    </div>
                    {/* LB005–010 — per-type fields, when a librarian recorded any. */}
                    {r.metadata && Object.keys(r.metadata).length > 0 && (
                      <p className="mt-0.5 text-xs text-ink/45">
                        {Object.entries(r.metadata)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(" · ")}
                      </p>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          <form onSubmit={addResource} className="mt-4 space-y-2 border-t border-line pt-3">
            <input
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              className="input"
            />
            <input
              aria-label="Author (optional)"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Author (optional)"
              className="input"
            />
            <select
              aria-label="Type"
              value={type}
              onChange={(e) => {
                setType(e.target.value as typeof type);
                setMetadata({});
              }}
              className="input"
            >
              <option value="ebook">E-book</option>
              <option value="journal">Journal</option>
              <option value="oer">OER</option>
              <option value="video">Video</option>
              <option value="case_study">Case study</option>
              <option value="government_doc">Government document</option>
            </select>
            <select
              aria-label="Licence"
              value={licence}
              onChange={(e) => setLicence(e.target.value as typeof licence)}
              className="input"
            >
              <option value="open">Open</option>
              <option value="licensed">Licensed</option>
              <option value="restricted">Restricted</option>
            </select>
            {/* LB005–010 — fields specific to the chosen type. */}
            {metadataFieldsByType[type]?.map((f) => (
              <input
                key={f.key}
                value={metadata[f.key] ?? ""}
                onChange={(e) => setMetadata((m) => ({ ...m, [f.key]: e.target.value }))}
                placeholder={f.label}
                className="input"
              />
            ))}
            {/* LB004 — optional plain-text excerpt/abstract so this resource
                becomes findable by real full-text search. */}
            <textarea
              aria-label="Abstract or excerpt (optional — enables full-text search)"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Abstract or excerpt (optional — enables full-text search)"
              rows={2}
              className="input"
            />
            <button type="submit" className="btn-primary">
              Add resource
            </button>
          </form>
        </PortalSection>

        <div className="space-y-6">
          <PortalSection title="Grant restricted access">
            <form onSubmit={grantAccess} className="space-y-2">
              <select
                aria-label="Choose a restricted resource"
                value={grantResourceId}
                onChange={(e) => setGrantResourceId(e.target.value)}
                className="input"
                required
              >
                <option value="">Choose a restricted resource…</option>
                {resources
                  ?.filter((r) => r.licence === "restricted")
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
              </select>
              <input
                aria-label="User ID"
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                placeholder="User ID"
                className="input"
              />
              <button type="submit" className="btn-secondary">
                Grant access
              </button>
            </form>
          </PortalSection>

          <PortalSection title="Usage analytics">
            <select
              aria-label="All time"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="input mb-3 w-auto text-xs"
            >
              <option value="">All time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last year</option>
            </select>
            {report && (
              <p className="mb-2 text-xs text-ink/60">
                {report.totals.views} views · {report.totals.bookmarks} bookmarks ·{" "}
                {report.totals.uniqueReaders} readers · {report.totals.resourcesUsed} used,{" "}
                {report.totals.resourcesUnused} never used
              </p>
            )}
            {report && report.rows.length === 0 && (
              <p className="text-sm text-ink/50">No usage recorded for this period.</p>
            )}
            <ul className="divide-y divide-line">
              {report?.rows.map((u) => (
                <li key={u.resourceId} className="py-2 text-sm">
                  <p>{u.title}</p>
                  <p className="text-xs text-ink/45">
                    {u.views} views · {u.bookmarks} bookmarks · {u.checkouts} checkouts
                  </p>
                </li>
              ))}
            </ul>
          </PortalSection>
        </div>
      </div>
    </PortalShell>
  );
}
