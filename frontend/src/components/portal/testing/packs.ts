// A62 TST — the twenty-nine test packs the testing desk covers. Each pack lives under /registry-tst45 or /registry-tst46 and has the same
// status, self-check, run, history, findings and details routes; a few have an extra tool.
export type PackGroup =
  | "access"
  | "workflow"
  | "safety"
  | "reach"
  | "load"
  | "recovery"
  | "release";
export type Pack = {
  code: string;
  slug: string;
  base: "/registry-tst45" | "/registry-tst46";
  title: string;
  group: PackGroup;
  about: string;
  needs?: string;
  tool?:
    | "routes"
    | "scan-a11y"
    | "scan-security"
    | "load"
    | "drill"
    | "timings"
    | "acceptance"
    | "matrix"
    | "audit";
};

export const GROUPS: { id: PackGroup; label: string; blurb: string }[] = [
  { id: "access", label: "Who can do what", blurb: "Roles, privacy, exports and the audit trail." },
  {
    id: "workflow",
    label: "Everyday workflows",
    blurb: "Enrolment, publishing, submissions, grades, exams, competencies.",
  },
  {
    id: "safety",
    label: "Safety and security",
    blurb: "Uploads, AI access, vulnerabilities, error recovery.",
  },
  {
    id: "reach",
    label: "Reach and comfort",
    blurb: "Accessibility, phones, browsers and slow connections.",
  },
  {
    id: "load",
    label: "Load and speed",
    blurb: "Many users at once, exam peaks and regressions in speed.",
  },
  { id: "recovery", label: "Recovery", blurb: "Backups, disaster drills and AI provider outages." },
  {
    id: "release",
    label: "Release",
    blurb: "End-to-end journeys, user acceptance and release readiness.",
  },
];

export const PACKS: Pack[] = [
  {
    code: "TST007",
    slug: "role-permission-matrix",
    base: "/registry-tst45",
    title: "Role and permission matrix",
    group: "access",
    about: "Every route is guarded for the roles that should reach it and refused for the rest.",
    tool: "matrix",
  },
  {
    code: "TST021",
    slug: "data-privacy",
    base: "/registry-tst45",
    title: "Data privacy",
    group: "access",
    about: "Personal data stays inside the people and purposes it was collected for.",
  },
  {
    code: "TST035",
    slug: "data-export-permissions",
    base: "/registry-tst45",
    title: "Data export permissions",
    group: "access",
    about: "Only the right roles can export, and exports carry only what they should.",
  },
  {
    code: "TST032",
    slug: "audit-log-integrity",
    base: "/registry-tst45",
    title: "Audit log integrity",
    group: "access",
    about: "The audit trail is complete and its hash chain has not been broken.",
    tool: "audit",
  },
  {
    code: "TST008",
    slug: "course-enrolment",
    base: "/registry-tst45",
    title: "Course enrolment",
    group: "workflow",
    about: "Enrolment, waiting lists, withdrawals and access follow the rules.",
  },
  {
    code: "TST009",
    slug: "content-publication",
    base: "/registry-tst45",
    title: "Content publication",
    group: "workflow",
    about: "Lessons publish, schedule, expire and reach only the right learners.",
  },
  {
    code: "TST010",
    slug: "assignment-submission",
    base: "/registry-tst45",
    title: "Assignment submission",
    group: "workflow",
    about: "Submitting, late rules, resubmission and receipts behave as written.",
  },
  {
    code: "TST014",
    slug: "grade-approval",
    base: "/registry-tst45",
    title: "Grade approval",
    group: "workflow",
    about: "Grades pass through moderation and approval before release.",
  },
  {
    code: "TST034",
    slug: "data-import-validation",
    base: "/registry-tst45",
    title: "Data import validation",
    group: "workflow",
    about: "Bad rows in an import are refused with clear reasons and nothing half-applies.",
  },
  {
    code: "TST012",
    slug: "examination-workflow",
    base: "/registry-tst46",
    title: "Examination workflow",
    group: "workflow",
    about: "From scheduling to marking to results, in the right order.",
    needs: "a test database with a seeded exam",
  },
  {
    code: "TST015",
    slug: "competency-workflow",
    base: "/registry-tst46",
    title: "Competency workflow",
    group: "workflow",
    about: "Evidence, assessment and sign-off of competencies.",
  },
  {
    code: "TST016",
    slug: "file-upload-security",
    base: "/registry-tst45",
    title: "File upload security",
    group: "safety",
    about: "Dangerous types, oversize files and disguised files are refused.",
  },
  {
    code: "TST017",
    slug: "notification-delivery",
    base: "/registry-tst45",
    title: "Notification delivery",
    group: "safety",
    about: "Messages reach the right people once, by the channel they chose.",
  },
  {
    code: "TST020",
    slug: "ai-access-control",
    base: "/registry-tst45",
    title: "AI access control",
    group: "safety",
    about: "AI tools are available only to the roles, courses and quotas allowed.",
  },
  {
    code: "TST033",
    slug: "error-recovery",
    base: "/registry-tst45",
    title: "Error recovery",
    group: "safety",
    about: "Failures give a safe message, keep data intact and can be retried.",
  },
  {
    code: "TST036",
    slug: "security-vulnerability",
    base: "/registry-tst46",
    title: "Security vulnerabilities",
    group: "safety",
    about: "Source scan for known weak patterns, and a record of every finding.",
    tool: "scan-security",
  },
  {
    code: "TST023",
    slug: "accessibility",
    base: "/registry-tst46",
    title: "Accessibility",
    group: "reach",
    about: "Source scan for missing labels, contrast and keyboard problems.",
    tool: "scan-a11y",
  },
  {
    code: "TST024",
    slug: "mobile-responsiveness",
    base: "/registry-tst46",
    title: "Mobile responsiveness",
    group: "reach",
    about: "Screens fit small phones and touch targets are big enough.",
    needs: "a browser run on phone sizes",
  },
  {
    code: "TST025",
    slug: "cross-browser",
    base: "/registry-tst46",
    title: "Cross-browser",
    group: "reach",
    about: "The same journeys work in the browsers learners use.",
    needs: "browsers to run against",
  },
  {
    code: "TST026",
    slug: "low-bandwidth",
    base: "/registry-tst46",
    title: "Low bandwidth",
    group: "reach",
    about: "Pages stay usable on slow or interrupted connections.",
    needs: "network throttling in a browser run",
  },
  {
    code: "TST027",
    slug: "concurrent-user-load",
    base: "/registry-tst46",
    title: "Concurrent user load",
    group: "load",
    about: "Response times and errors with many users at once.",
    tool: "load",
    needs: "a load run against a test server",
  },
  {
    code: "TST028",
    slug: "examination-peak-load",
    base: "/registry-tst46",
    title: "Examination peak load",
    group: "load",
    about: "Everyone starting an exam in the same minute.",
    needs: "a load run against a test server",
  },
  {
    code: "TST038",
    slug: "performance-regression",
    base: "/registry-tst46",
    title: "Performance regression",
    group: "load",
    about: "Timings of key checks, compared with what was recorded before.",
    tool: "timings",
  },
  {
    code: "TST022",
    slug: "backup-restoration",
    base: "/registry-tst46",
    title: "Backup restoration",
    group: "recovery",
    about: "A backup can be restored and the data is whole.",
    needs: "a throwaway database to restore into",
  },
  {
    code: "TST037",
    slug: "disaster-recovery",
    base: "/registry-tst46",
    title: "Disaster recovery",
    group: "recovery",
    about: "A drill: how long the service was down and how much data was lost.",
    tool: "drill",
  },
  {
    code: "TST019",
    slug: "ai-provider-failure",
    base: "/registry-tst46",
    title: "AI provider failure",
    group: "recovery",
    about: "When the AI provider is down, learners still get a calm fallback.",
  },
  {
    code: "TST004",
    slug: "end-to-end",
    base: "/registry-tst46",
    title: "End-to-end journeys",
    group: "release",
    about: "Whole user journeys checked against the real route map.",
    tool: "routes",
    needs: "a running test server for the full run",
  },
  {
    code: "TST039",
    slug: "user-acceptance",
    base: "/registry-tst46",
    title: "User acceptance",
    group: "release",
    about: "Real people carry out scenarios and record whether they worked.",
    tool: "acceptance",
    needs: "real users for each role",
  },
  {
    code: "TST040",
    slug: "release-readiness",
    base: "/registry-tst45",
    title: "Release readiness",
    group: "release",
    about: "All the packs together: is this build fit to release?",
  },
];

export const packOf = (code: string) => PACKS.find((p) => p.code === code);
export const packPath = (p: Pack) => `${p.base}/${p.slug}`;
