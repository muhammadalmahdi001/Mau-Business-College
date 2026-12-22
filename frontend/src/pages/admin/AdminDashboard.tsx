import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Table, Badge } from "../../components/portal/Primitives";
import { NavIcon } from "../../components/portal/PortalSidebar";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";
import { LoadingState } from "../../components/portal/StateViews";
import { canAccessPath, portalHomeForRole } from "../../lib/role-access";
import { A18_LINKS } from "../../lib/a18-links";
import { groupNavLinks, type NavGroup } from "../../lib/nav-groups"; // A55
import { mergeNavLinks } from "../../lib/nav-links";
import LmsAtAGlance from "../../components/portal/LmsAtAGlance"; // A19
import AtRiskPanel from "../../components/portal/AtRiskPanel"; // A25
import {
  useDeniedScreens,
  useEffectiveRoleGrants,
  useEffectiveRoles,
} from "../../components/portal/EffectiveRoleContext";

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
  { to: "/admin/courses", label: "Courses & Trainers" },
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
  { to: "/admin/insights", label: "Insights & Reminders" },
  { to: "/admin/settings", label: "System Settings" },
  { to: "/admin/departments", label: "Departments & Tasks" },
  { to: "/admin/research", label: "Research & Innovation" },
  { to: "/admin/trainers", label: "Trainers & HR" },
  { to: "/admin/support-tickets", label: "Support Tickets" },
  { to: "/admin/documents", label: "Document Management" },
  { to: "/admin/data-export", label: "Data Export" },
  { to: "/admin/data-import", label: "Data Import" },
  { to: "/admin/integrations", label: "Integration Centre" },
  { to: "/admin/role-permissions", label: "Role Permissions" },
  { to: "/admin/semesters", label: "Term Setup & Management" },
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

type StudentRow = { programme: string; academicStatus: string };
type ActiveTerm = {
  id: string;
  programme: { name: string };
  semesterNumber: number;
  academicYear: string;
};
type Overview = {
  counts: {
    courses: number;
    publishedCourses: number;
    activeUsers: number;
    activeUsersLast30Days: number;
    activeEnrolments: number;
    submissionsThisWeek: number;
    awaitingMarking: number;
  } | null;
  health: { status: "healthy" | "degraded" | "down" };
};
const OVERVIEW_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
type TabKey = "overview" | "academics" | "finance" | "system";

// A55 — one KPI cell of the strip across the top, like the reference dashboard.
function Kpi({
  label,
  value,
  hint,
  to,
}: {
  label: string;
  value: string | number;
  hint?: string;
  to?: string;
}) {
  const inner = (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink/50">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold text-navy-dark">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink/50">{hint}</p>}
    </>
  );
  return to ? (
    <Link to={to} className="block px-5 py-4 transition-colors hover:bg-navy/[0.03]">
      {inner}
    </Link>
  ) : (
    <div className="px-5 py-4">{inner}</div>
  );
}

// A55 — a card that names a section of the system and lists where it leads, so people can see where to go before they open the menu.
function SectionCard({ group }: { group: NavGroup }) {
  return (
    <section className="rounded-lg border border-line bg-white p-5" aria-label={group.label}>
      <h3 className="flex items-center gap-2 font-display text-base font-semibold text-navy-dark">
        <span className="text-gold-dark">
          <NavIcon name={group.icon} className="h-5 w-5" />
        </span>
        {group.label}
      </h3>
      <ul className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {group.links.slice(0, 8).map((l) => (
          <li key={l.to}>
            <Link
              to={l.to}
              className="block truncate rounded px-1 py-1 text-ink/75 hover:bg-navy/[0.05] hover:text-navy-dark"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
      {group.links.length > 8 && (
        <p className="mt-2 text-xs text-ink/50">+ {group.links.length - 8} more in the menu</p>
      )}
    </section>
  );
}

export default function AdminDashboard() {
  const userName = useCurrentUserName();
  const role = getRole();
  const effectiveRoles = useEffectiveRoles();
  const effectiveGrants = useEffectiveRoleGrants();
  const deniedScreens = useDeniedScreens();
  const canViewStudents = canAccessPath(role, "/admin/students", effectiveRoles, effectiveGrants, deniedScreens);
  const canManageCourses = canAccessPath(role, "/admin/courses", effectiveRoles, effectiveGrants, deniedScreens);
  const canManageTerms = canAccessPath(role, "/admin/semesters", effectiveRoles, effectiveGrants, deniedScreens);
  const canSeeSystem =
    canAccessPath(role, "/admin/dashboard", effectiveRoles, effectiveGrants, deniedScreens) &&
    (OVERVIEW_ROLES.includes(role ?? "") ||
      effectiveGrants.some(
        (grant) =>
          OVERVIEW_ROLES.includes(grant.role) && grant.screenPaths.includes("/admin/dashboard"),
      ));
  const [students, setStudents] = useState<StudentRow[] | null>(null);
  const [activeTerms, setActiveTerms] = useState<ActiveTerm[] | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("overview");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(() => {
    if (canViewStudents) {
      apiFetch<StudentRow[]>("/students")
        .then((d) => {
          setStudents(d);
          setUpdatedAt(new Date());
        })
        .catch((err) =>
          setError(err instanceof Error ? err.message : "Could not load enrollment data."),
        );
    }
    if (canManageTerms) {
      apiFetch<ActiveTerm[]>("/semesters?isActive=true")
        .then(setActiveTerms)
        .catch((err) =>
          setError(err instanceof Error ? err.message : "Could not load current term status."),
        );
    }
    if (canSeeSystem) {
      apiFetch<Overview>("/admin-overview")
        .then((d) => {
          setOverview(d);
          setUpdatedAt(new Date());
        })
        .catch(() => undefined); // the System tab shows the error in full
    }
  }, [canManageTerms, canViewStudents, canSeeSystem]);
  useEffect(() => {
    load();
  }, [load]);

  const byProgramme = students?.reduce<Record<string, number>>((acc, s) => {
    acc[s.programme] = (acc[s.programme] ?? 0) + 1;
    return acc;
  }, {});
  const topProgrammes = byProgramme ? Object.entries(byProgramme).sort((a, b) => b[1] - a[1]) : [];

  // Sections the signed-in role may open, in the same groups as the sidebar.
  const groups = useMemo(
    () =>
      groupNavLinks(
        "admin",
        mergeNavLinks(links, A18_LINKS).filter((l) =>
          canAccessPath(role, l.to, effectiveRoles, effectiveGrants, deniedScreens),
        ),
      ),
    [deniedScreens, effectiveGrants, effectiveRoles, role],
  );
  const groupOf = (key: string) => groups.find((x) => x.key === key);
  const tabs: { key: TabKey; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "academics", label: "Academics" },
    ...(groupOf("finance") ? [{ key: "finance" as TabKey, label: "Finance" }] : []),
    ...(canSeeSystem ? [{ key: "system" as TabKey, label: "System" }] : []),
  ];
  const term = activeTerms && activeTerms.length > 0 ? activeTerms[0] : null;
  const c = overview?.counts;

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-navy-dark">
            Institutional overview
          </h1>
          <p className="mt-1 text-sm text-ink/70">
            <span className="font-semibold text-ink">
              {term
                ? `Term ${term.semesterNumber} · ${term.programme.name}`
                : activeTerms
                  ? "No current term set"
                  : "Checking current term…"}
            </span>
            {term && <span className="text-ink/50"> · {term.academicYear}</span>}
            {activeTerms && activeTerms.length > 1 && (
              <span className="text-ink/50"> · +{activeTerms.length - 1} more programme terms</span>
            )}
          </p>
          {updatedAt && (
            <p className="mt-2 text-xs text-ink/50">Last updated: {updatedAt.toLocaleString()}</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:border-ink/40"
          >
            Refresh
          </button>
          {canAccessPath(role, "/admin/data-export", effectiveRoles, effectiveGrants, deniedScreens) && (
            <Link
              to="/admin/data-export"
              className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:border-ink/40"
            >
              Export data
            </Link>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}

      <div
        className="mt-6 grid divide-y divide-line overflow-hidden rounded-lg border border-line bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x"
        data-testid="admin-kpis"
      >
        {canViewStudents && (
          <Kpi
            label="Students"
            value={students ? students.length : "…"}
            hint={
              students
                ? `${topProgrammes.length} programme${topProgrammes.length === 1 ? "" : "s"}`
                : undefined
            }
            to="/admin/students"
          />
        )}
        {canSeeSystem && (
          <Kpi
            label="Courses"
            value={c ? c.courses : "…"}
            hint={c ? `${c.publishedCourses} published` : undefined}
            to="/admin/courses"
          />
        )}
        {canSeeSystem && (
          <Kpi
            label="Active users"
            value={c ? c.activeUsers : "…"}
            hint={c ? `${c.activeUsersLast30Days} signed in, last 30 days` : undefined}
            to="/admin/users"
          />
        )}
        {canSeeSystem && (
          <Kpi
            label="Active enrolments"
            value={c ? c.activeEnrolments : "…"}
            to="/admin/enrolment-requests"
          />
        )}
        {canSeeSystem && (
          <Kpi
            label="Awaiting marking"
            value={c ? c.awaitingMarking : "…"}
            hint={c ? `${c.submissionsThisWeek} submissions this week` : undefined}
          />
        )}
      </div>

      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="mt-6 inline-flex rounded-lg border border-line bg-navy/[0.04] p-1"
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            id={`dash-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`dash-panel-${t.key}`}
            onClick={() => setTab(t.key)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${tab === t.key ? "bg-white text-navy-dark shadow-sm" : "text-ink/60 hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`dash-panel-${tab}`}
        aria-labelledby={`dash-tab-${tab}`}
        className="mt-5"
      >
        {tab === "overview" && (
          <>
            <div className="grid gap-4 lg:grid-cols-3">
              {canViewStudents && (
                <section
                  className="rounded-lg border border-line bg-white p-5"
                  aria-label="Students by programme"
                >
                  <h2 className="font-display text-base font-semibold text-navy-dark">
                    Students by programme
                  </h2>
                  {!students && !error && (
                    <div className="mt-3">
                      <LoadingState />
                    </div>
                  )}
                  {students && topProgrammes.length === 0 && (
                    <p className="mt-3 text-sm text-ink/50">No students on file yet.</p>
                  )}
                  {topProgrammes.length > 0 && (
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {topProgrammes.slice(0, 6).map(([name, n]) => (
                        <li
                          key={name}
                          className="flex items-center justify-between rounded bg-navy/[0.04] px-3 py-1.5"
                        >
                          <span className="truncate pr-2">{name}</span>
                          <Badge tone="neutral">{n}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {canManageTerms && (
                <section
                  className="rounded-lg border border-gold/50 bg-gold/10 p-5"
                  aria-label="Term setup and student registration"
                >
                  <h2 className="font-display text-base font-semibold text-navy-dark">
                    Term setup and registration
                  </h2>
                  <p className="mt-2 text-sm text-ink/70">
                    {activeTerms && activeTerms.length > 0
                      ? `Current terms: ${activeTerms.map((t) => `${t.programme.name} — Term ${t.semesterNumber}, ${t.academicYear}`).join("; ")}`
                      : activeTerms
                        ? "No current term is set. Students cannot register until a term is created and activated."
                        : "Checking current term status…"}
                  </p>
                  <Link to="/admin/semesters" className="btn-primary mt-4">
                    {activeTerms?.length ? "Manage or set a term" : "Set current term"}
                  </Link>
                </section>
              )}
              {canManageCourses && (
                <section
                  className="rounded-lg border border-line bg-white p-5"
                  aria-label="Course management"
                >
                  <h2 className="font-display text-base font-semibold text-navy-dark">
                    Course management
                  </h2>
                  <p className="mt-2 text-sm text-ink/70">
                    Create or remove courses and assign trainers from Courses &amp; Trainers.
                  </p>
                  <Link to="/admin/courses" className="btn-primary mt-4">
                    Manage courses &amp; trainers
                  </Link>
                </section>
              )}
            </div>

            <h2 className="mb-3 mt-8 font-display text-lg font-semibold text-navy-dark">
              Where do you want to go?
            </h2>
            <div
              className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
              data-testid="admin-section-cards"
            >
              {groups
                .filter((x) => x.key !== "overview" && x.key !== "more")
                .map((x) => (
                  <SectionCard key={x.key} group={x} />
                ))}
            </div>
            <div className="mt-6">
              <AtRiskPanel />
            </div>
          </>
        )}
        {tab === "academics" && (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {["registry", "academics", "exams"]
                .map((k) => groupOf(k))
                .filter((x): x is NavGroup => !!x)
                .map((x) => (
                  <SectionCard key={x.key} group={x} />
                ))}
            </div>
            {canViewStudents && byProgramme && topProgrammes.length > 0 && (
              <div className="mt-6">
                <PortalSection title="Enrollment by programme">
                  <Table
                    columns={["Programme", "Students"]}
                    rows={topProgrammes.map(([name, n]) => [
                      name,
                      <Badge tone="neutral">{n}</Badge>,
                    ])}
                  />
                </PortalSection>
              </div>
            )}
            <div className="mt-6">
              <AtRiskPanel />
            </div>
          </>
        )}
        {tab === "finance" && (
          <div className="grid gap-4 md:grid-cols-2">
            {["finance", "people"]
              .map((k) => groupOf(k))
              .filter((x): x is NavGroup => !!x)
              .map((x) => (
                <SectionCard key={x.key} group={x} />
              ))}
          </div>
        )}
        {tab === "system" && canSeeSystem && (
          <>
            <LmsAtAGlance />
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {["system", "quality", "support"]
                .map((k) => groupOf(k))
                .filter((x): x is NavGroup => !!x)
                .map((x) => (
                  <SectionCard key={x.key} group={x} />
                ))}
            </div>
          </>
        )}
      </div>

      {role && portalHomeForRole(role) !== "/admin/dashboard" && (
        <div className="mt-6 rounded-lg border border-line bg-white p-5">
          <h2 className="font-display text-lg">Your role workspace</h2>
          <p className="mt-1 text-sm text-ink/60">
            Open your main workspace to continue your role-specific tasks.
          </p>
          <Link to={portalHomeForRole(role)} className="btn-primary mt-4">
            Open my workspace
          </Link>
        </div>
      )}
    </PortalShell>
  );
}
