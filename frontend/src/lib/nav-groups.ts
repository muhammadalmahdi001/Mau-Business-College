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

// paths are the page slugs of the group, space-separated (the part after /portal/ in the link)
const g = (key: string, label: string, icon: string, paths: string | string[]): NavGroupDef => ({
  key,
  label,
  icon,
  paths: Array.isArray(paths) ? paths : paths.split(/\s+/).filter(Boolean),
});

export const ADMIN_GROUPS: NavGroupDef[] = [
  g(
    "overview",
    "Dashboard",
    "grid",
    "dashboard command-centre decision-centre institutional-analytics statistics analytics-compare insights reports regulatory-reports analytics-trust early-warning-model-desk exec-delivery exec-overview exec-risks exec-staff-performance exec-trends institutional-oversight-desk institutional-reports-desk report-hub-desk reports-hub role-dashboards-desk scheduled-reports-desk",
  ),
  g(
    "registry",
    "Admissions & Registry",
    "users",
    "admissions enrolment-requests enrolment-ops students registry registry-ops semesters credit-transfer rpl graduation qualifications certificate-ops kuccps record-exchange admission-statistics admissions-appeals admissions-capacity admissions-corrections admissions-info-requests admissions-journey-desk admissions-offers admissions-overview admissions-retention admissions-support applicant-audit-trail applicant-comms applicant-duplicates applicant-notice capacity-watch certificate-office certificate-office-desk credentials-desk department-desk doc-checklist eligibility-check enrolment-desk finance-access-desk kuccps-codes-desk programme-desk registrar-actions-desk registry-control service-requests",
  ),
  g(
    "academics",
    "Academics",
    "book",
    "curriculum courses departments timetable-admin academic-calendar attendance-ops competency-map learning-paths programme-accreditation attendance-cases-desk attendance-office calendar-desk competency-catalogue-desk competency-curriculum course-lifecycle-desk official-timetable-desk path-desk path-rules-desk path-viewer-desk portfolio-review-desk research-office-desk simulation-labs skills-practice",
  ),
  g(
    "exams",
    "Examinations & Results",
    "check",
    "exams exam-ops exam-security results-approval grade-ops assignment-moderation similarity-checking integrity appeals examiners examiner examiner-desk appeals-office assessment-evidence assessment-snapshots-desk assignments-desk exam-bank-desk exam-day-office-desk exam-office exam-security-desk examiner-evidence examiner-export-desk examiner-office examiner-trail-desk grade-boundaries-desk grading-office integrity-desk oral-review-desk practical-office proctoring-desk question-bank question-quality-desk result-approval-watch-desk workplace-assignments",
  ),
  g(
    "elearning",
    "E-Learning & Content",
    "play",
    "content-catalogue library library-admin knowledge-base virtual-lab a42-console a43-console a44-console a45-console a46-console ai-desk authoring-studio badge-studio-desk business-lab content-review-desk discussion-desk files-library gamification-desk library-desk library-staff-desk library-workbench live-class-tools live-control media-library-desk",
  ),
  g(
    "finance",
    "Finance & Assets",
    "coins",
    "finance fee-structure installments receivable-payable ledger budgets financial-planning inventory procurement books-of-account-desk exec-budget exec-department-spend stores-refunds-desk",
  ),
  g(
    "people",
    "People & HR",
    "badge",
    "staff trainers development-needs grievance-routing hr-appraisal-desk hr-attendance-desk hr-contracts hr-desk hr-doc-access hr-gate-coverage hr-grievances hr-leave-desk hr-minimisation hr-offboarding hr-personnel hr-recruitment hr-reports hr-retention hr-roster hr-workforce lifecycle-desk record-corrections trainer-oversight-desk training-office",
  ),
  g(
    "quality",
    "Quality & Compliance",
    "shield",
    "compliance compliance-mapping qa-governance quality-reviews course-evaluations internal-audits corrective-actions audit-packs complaints governance assessment-bodies-desk audit-desk board-access board-library board-reports breach-notification-assessment command-injection-review compliance-evidence compliance-evidence-desk control-testing data-protection-desk equality-monitoring feedback-office feedback-quality-desk governance-attendance governance-capabilities governance-committees governance-conflicts governance-dashboard governance-desk governance-library governance-objectives governance-packs governance-record-gate governance-security ict-security-desk inspection-desk inspection-findings odel-standards-desk performance-targets policy-approvals policy-compliance-desk policy-reviews privacy-office privacy-register-desk processor-contract-checks programme-resource-requests qa-peer-review quality-assurance-desk quality-compliance-desk quality-control quality-desk quality-review-cases-desk regulator-returns-desk regulatory-deadlines regulatory-register restricted-reports retention-exceptions root-cause-analysis",
  ),
  g(
    "support",
    "Student Support & Communication",
    "chat",
    "communication notifications support-tickets support-workflow support-analytics casework counsellor-queue accessibility-ops accessibility-desk campus-events-desk counselling-casework-desk delivery-desk help-office learner-support-desk message-studio messages-alerts-desk onboarding-desk support-actions-desk support-desk support-queue-desk wellbeing-desk wellbeing-reporting-desk",
  ),
  g(
    "system",
    "System & Security",
    "cog",
    "users role-permissions access-review access-scope access-ops permission-audit security audit-log settings institution-config integrations data-import data-export documents operations workflows admin-assistant ai-governance research access-desk access-operations-desk administration-desk ai-operations ai-oversight-desk ai-trust-desk audit-permissions-desk backup-schedules-desk continuity-desk customise-desk data-desk data-governance data-governance-desk data-ownership-desk developer-desk export-desk export-jobs-desk extension-tools-desk extensions-desk file-governance file-operations-desk identity-controls identity-desk knowledge-sources-desk migration-check-desk mobile-ops people-lookup-desk performance-desk platform-assurance platform-desk release-desk reliability-desk search-desk security-desk security-privacy-desk security-resilience-desk security-scans-privacy-desk service-assurance testing-desk usability-desk",
  ),
  g(
    "workflow",
    "Workflow & Approvals",
    "check",
    "approval-thresholds chain-integrity delegation-limits reversal-follow-up threshold-history workflow-approvals workflow-case workflow-delegations workflow-designer workflow-desk workflow-overdue workflow-performance workflow-returned workflow-versions",
  ),
  g(
    "engage",
    "Careers, Alumni & Attachment",
    "briefcase",
    "alumni-desk attachment-agreements-desk attachment-assurance-desk attachment-desk career-appointments career-desk communications-desk data-sharing-desk employer-feedback placement-completion-review placement-matches-desk retention-desk scholarship-committee survey-studio",
  ),
  g(
    "account",
    "My Account",
    "cog",
    "help-centre my-appraisal my-attendance my-files my-grievance my-leave my-notifications my-privacy my-record-correction my-security my-settings staff-notices",
  ),
  g("more", "More tools", "dots", "f"),
];

export const TRAINER_GROUPS: NavGroupDef[] = [
  g(
    "overview",
    "Overview",
    "grid",
    "desk dashboard my-desk calendar calendar-desk notices role-dashboards-desk my-reports reports-activity-desk",
  ),
  g(
    "teaching",
    "Teaching",
    "book",
    "courses course-structure course-care course-workbench course-extras-desk build-kit roster lesson-builder authoring-studio lesson-quality content course-files reading-lists my-reading-desk library-workbench media-library-desk embeds-desk live live-room live-ops live-control live-class-tools lms-tools virtual-lab business-lab simulation-labs skills-practice practice-desk path-desk path-viewer-desk competency-desk competency-curriculum competency-records-desk mobile-tools",
  ),
  g(
    "assessment",
    "Assessment",
    "check",
    "assignments assignments-desk assignment-release-desk workplace-assignments workplace-assessments quiz-builder quiz-studio quiz-desk quiz-question-tools-desk question-bank exam-bank-desk question-quality-desk gradebook grading-desk grading-tools grade-boundaries-desk rubrics exam-tools exam-office exam-day-tools exam-day-office-desk evidence portfolio-review portfolio-review-desk portfolio-desk practical-checklist practical-assessment simulation-review viva-review oral-review-desk reassessments assessment-snapshots-desk honest-assessment integrity-desk integrity-cases-desk appeals-help certificate-tools badge-award-desk observations teaching-checks-desk",
  ),
  g(
    "learners",
    "Learners",
    "users",
    "attendance attendance-tools attendance-disputes attendance-cases-desk at-risk early-warning-scores-desk learner-insight-desk learner-support-desk referrals-desk analytics analytics-desk forums discussion-desk peer-threads-desk communication message-studio messages-alerts-desk survey-studio report-incident",
  ),
  g(
    "growth",
    "My Growth",
    "badge",
    "performance cpd teaching-practice-desk feedback-desk my-research-desk my-leave my-attendance my-appraisal my-grievance quality-desk qa-peer-review",
  ),
  g(
    "ai",
    "AI Tools",
    "dots",
    "ai-assistant ai-studio ai-desk ai-controls ai-trust-desk ai-oversight-desk knowledge-sources-desk search-desk",
  ),
  g(
    "account",
    "My Account",
    "cog",
    "my-settings security privacy notification-settings files files-library file-operations-desk accessibility-desk onboarding-desk help-centre help-answers-desk gamification-desk",
  ),
  g("more", "More tools", "dots", "f"),
];

export const STUDENT_GROUPS: NavGroupDef[] = [
  g(
    "overview",
    "Overview",
    "grid",
    "dashboard hub study-desk timetable alerts study-planner my-reports",
  ),
  g(
    "learning",
    "Learning",
    "book",
    "courses catalogue course-registration course-files course-documents course-extras-desk content-library library library-guides reading my-reading-desk study-aids study-groups hand-in-groups-desk my-paths my-paths-desk my-path-help-desk path-coach practice skills-practice roadmap forums discussion-desk notebook research my-research-desk virtual-lab business-lab simulation simulation-labs labs tutor tutor-sessions advisor ai-companion viva learning my-learning-desk study-record-desk live-room live-companion live-class-help coursework-desk my-peer-reviews-desk my-competence competency-tracker enrolment-desk mobile-centre mobile-desk",
  ),
  g(
    "assessment",
    "Assessment & Results",
    "check",
    "assignments assignment-hand-in-desk workplace-assignments submission-help integrity-centre integrity-desk integrity-appeals exams sit-exam proctored-exam-desk my-exam-day-desk my-review-rules-desk reassessments grades special-consideration learning-analytics learning-history my-learning-record-desk attendance my-attendance attendance-disputes-desk appeals appeals-help achievements gamification-desk",
  ),
  g("finance", "Fees", "coins", "fees receipts scholarships"),
  g(
    "records",
    "Records & Certificates",
    "badge",
    "record certificates my-certificates letters id-card registration-slip graduation credit-transfer rpl-track-desk passport portfolio portfolio-studio portfolio-care-desk my-documents-desk files files-library my-data data-responses",
  ),
  g(
    "career",
    "Career & Campus",
    "briefcase",
    "career career-appointments job-matches attachment attachment-agreement events campus-events-desk surveys",
  ),
  g(
    "support",
    "Help & Wellbeing",
    "chat",
    "messages messages-help-desk requests support help-and-support-desk support-wellbeing support-plan help help-answers-desk guides onboarding-desk wellbeing feedback give-feedback equality search-desk",
  ),
  g("account", "My Account", "cog", [
    "profile",
    "account",
    "accessibility",
    "accessibility-desk",
    "privacy",
    "ai-privacy-desk",
    "ai-trust-desk",
    "security",
    "notification-settings",
    "contact-preferences",
    "my-settings",
  ]),
  g("more", "More tools", "dots", "f"),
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

export function restoreOpenNavGroups(value: string | null, portal: NavPortal): Record<string, boolean> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const saved = parsed as Record<string, unknown>;
    return Object.fromEntries(groupsFor(portal).map(({ key }) => [key, saved[key] === true]));
  } catch {
    return {};
  }
}

export function openActiveNavGroup(
  open: Record<string, boolean>,
  activeKey: string | undefined,
): Record<string, boolean> {
  return activeKey && open[activeKey] !== true ? { ...open, [activeKey]: true } : open;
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
