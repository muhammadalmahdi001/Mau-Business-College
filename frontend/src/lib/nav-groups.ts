// A55 (NAV-GRP) — sidebar grouping. The portals used to show one long flat list; this splits it into labelled sections
// (Registry, Finance, Examinations …) so a person sees where a link lives at a glance.
// Pure; no imports. A link whose path is not listed here lands in the portal's last group ("More tools") so a newly added screen is never hidden.
export type NavEntry = { to: string; label: string };
export type NavPortal = "admin" | "trainer" | "student" | "other";
export type NavGroupDef = { key: string; label: string; icon: string; paths: string[] };
export type NavGroup<T extends NavEntry = NavEntry> = {
  key: string;
  label: string;
  icon: string;
  links: T[];
};

const g = (key: string, label: string, icon: string, paths: string[]): NavGroupDef => ({
  key,
  label,
  icon,
  paths,
});

export const ADMIN_GROUPS: NavGroupDef[] = [
  g("overview", "Dashboard", "grid", [
    "dashboard",
    "command-centre",
    "decision-centre",
    "institutional-analytics",
    "statistics",
    "analytics-compare",
    "insights",
    "reports",
    "regulatory-reports",
  ]),
  g("registry", "Admissions & Registry", "users", [
    "admissions",
    "enrolment-requests",
    "enrolment-ops",
    "students",
    "registry",
    "registry-ops",
    "semesters",
    "credit-transfer",
    "rpl",
    "graduation",
    "qualifications",
    "certificate-ops",
    "kuccps",
    "record-exchange",
  ]),
  g("academics", "Academics", "book", [
    "curriculum",
    "courses",
    "departments",
    "timetable-admin",
    "academic-calendar",
    "attendance-ops",
    "competency-map",
    "learning-paths",
    "programme-accreditation",
  ]),
  g("exams", "Examinations & Results", "check", [
    "exams",
    "exam-ops",
    "exam-security",
    "results-approval",
    "grade-ops",
    "assignment-moderation",
    "similarity-checking",
    "integrity",
    "appeals",
    "examiners",
    "examiner",
  ]),
  g("elearning", "E-Learning & Content", "play", [
    "content-catalogue",
    "library",
    "library-admin",
    "knowledge-base",
    "virtual-lab",
    "a42-console",
    "a43-console",
    "a44-console",
    "a45-console",
    "a46-console",
  ]),
  g("finance", "Finance & Assets", "coins", [
    "finance",
    "fee-structure",
    "installments",
    "receivable-payable",
    "ledger",
    "budgets",
    "financial-planning",
    "inventory",
    "procurement",
  ]),
  g("people", "People & HR", "badge", ["staff", "trainers"]),
  g("quality", "Quality & Compliance", "shield", [
    "compliance",
    "compliance-mapping",
    "qa-governance",
    "quality-reviews",
    "course-evaluations",
    "internal-audits",
    "corrective-actions",
    "audit-packs",
    "complaints",
    "governance",
  ]),
  g("support", "Student Support & Communication", "chat", [
    "communication",
    "notifications",
    "support-tickets",
    "support-workflow",
    "support-analytics",
    "casework",
    "counsellor-queue",
    "accessibility-ops",
  ]),
  g("system", "System & Security", "cog", [
    "users",
    "role-permissions",
    "access-review",
    "access-scope",
    "access-ops",
    "permission-audit",
    "security",
    "audit-log",
    "settings",
    "institution-config",
    "integrations",
    "data-import",
    "data-export",
    "documents",
    "operations",
    "workflows",
    "admin-assistant",
    "ai-governance",
    "research",
  ]),
  g("more", "More tools", "dots", []),
];

export const TRAINER_GROUPS: NavGroupDef[] = [
  g("overview", "Overview", "grid", ["dashboard", "my-desk", "calendar"]),
  g("teaching", "Teaching", "book", [
    "courses",
    "roster",
    "lesson-builder",
    "content",
    "live",
    "lms-tools",
    "virtual-lab",
  ]),
  g("assessment", "Assessment", "check", [
    "assignments",
    "workplace-assignments",
    "quiz-builder",
    "quiz-desk",
    "gradebook",
    "rubrics",
    "exam-tools",
    "evidence",
    "portfolio-review",
    "practical-checklist",
    "simulation-review",
    "viva-review",
  ]),
  g("learners", "Learners", "users", [
    "attendance",
    "attendance-disputes",
    "at-risk",
    "analytics",
    "forums",
    "communication",
  ]),
  g("growth", "My Growth", "badge", ["performance", "cpd", "ai-assistant"]),
  g("more", "More tools", "dots", []),
];

export const STUDENT_GROUPS: NavGroupDef[] = [
  g("overview", "Overview", "grid", ["dashboard", "hub", "study-desk", "timetable", "alerts"]),
  g("learning", "Learning", "book", [
    "courses",
    "catalogue",
    "course-registration",
    "content-library",
    "library",
    "library-guides",
    "my-paths",
    "practice",
    "roadmap",
    "forums",
    "notebook",
    "research",
    "virtual-lab",
    "simulation",
    "tutor",
    "tutor-sessions",
    "advisor",
    "viva",
    "learning",
    "labs",
  ]),
  g("assessment", "Assessment & Results", "check", [
    "assignments",
    "workplace-assignments",
    "submission-help",
    "integrity-appeals",
    "exams",
    "grades",
    "learning-analytics",
    "learning-history",
    "attendance",
    "appeals",
    "achievements",
  ]),
  g("finance", "Fees", "coins", ["fees", "receipts"]),
  g("records", "Records & Certificates", "badge", [
    "record",
    "certificates",
    "letters",
    "id-card",
    "graduation",
    "credit-transfer",
    "passport",
    "portfolio",
  ]),
  g("career", "Career & Campus", "briefcase", ["career", "job-matches", "attachment", "events"]),
  g("support", "Help & Wellbeing", "chat", [
    "messages",
    "support",
    "support-wellbeing",
    "help",
    "guides",
    "wellbeing",
  ]),
  g("account", "My Account", "cog", ["profile", "account", "accessibility", "privacy"]),
  g("more", "More tools", "dots", ["f", "workspace"]),
];

export function portalOf(pathname: string): NavPortal {
  const first = pathname.split("/").filter(Boolean)[0];
  return first === "admin" || first === "trainer" || first === "student" ? first : "other";
}
export function groupsFor(portal: NavPortal): NavGroupDef[] {
  return portal === "admin"
    ? ADMIN_GROUPS
    : portal === "trainer"
      ? TRAINER_GROUPS
      : portal === "student"
        ? STUDENT_GROUPS
        : [];
}
const slug = (to: string) => to.split("/").filter(Boolean)[1] ?? "";

/** Index of the group a path belongs to (the last group when unlisted), or -1 for a portal with no groups. */
export function groupIndexFor(portal: NavPortal, to: string): number {
  const defs = groupsFor(portal);
  if (!defs.length) return -1;
  const s = slug(to);
  const i = defs.findIndex((d) => d.paths.includes(s));
  return i === -1 ? defs.length - 1 : i;
}

/** Split a flat list into labelled groups. Order inside a group follows the group's own path order; empty groups are dropped; duplicates (same path) are shown once. */
export function groupNavLinks<T extends NavEntry>(portal: NavPortal, links: T[]): NavGroup<T>[] {
  const defs = groupsFor(portal);
  if (!defs.length) return [];
  const seen = new Set<string>();
  const buckets: T[][] = defs.map(() => []);
  for (const l of links) {
    if (seen.has(l.to)) continue;
    seen.add(l.to);
    buckets[groupIndexFor(portal, l.to)].push(l);
  }
  return defs
    .map((d, i) => ({
      key: d.key,
      label: d.label,
      icon: d.icon,
      links: buckets[i].sort((a, b) => rank(d, a.to) - rank(d, b.to)),
    }))
    .filter((x) => x.links.length > 0);
}
const rank = (d: NavGroupDef, to: string) => {
  const i = d.paths.indexOf(slug(to));
  return i === -1 ? 999 : i;
};

/** "Finance & Assets › General Ledger" for the top bar, or null when the page is not in a grouped portal. */
export function locationFor<T extends NavEntry>(
  portal: NavPortal,
  pathname: string,
  links: T[],
): { group: string; page: string } | null {
  const defs = groupsFor(portal);
  if (!defs.length) return null;
  const hit = [...links]
    .sort((a, b) => b.to.length - a.to.length)
    .find((l) => pathname === l.to || pathname.startsWith(l.to + "/"));
  if (!hit) return null;
  return { group: defs[groupIndexFor(portal, hit.to)].label, page: hit.label };
}
