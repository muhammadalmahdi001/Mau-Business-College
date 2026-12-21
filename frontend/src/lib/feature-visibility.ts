// Which "More tools" pages each portal and role may list. Anything not named for students or trainers is hidden;
// admin pages that are purely technical show only to ICT and super administrators.
import type { Portal } from "./feature-kit";

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const STUDENT = words(`onboarding-help library feedback privacy ana41 apl40 attendance-ops attendance
  assignments-hub gamification cal40 certificates rpl peer-review competency-assessment dash40 dex enrolment-ops
  content exam-ops fdb grade-ops live43 mob43 path42 portfolio quiz-attempts quizzes research sim37 skl42
  security-checks student-hub support-desk ux40 wellbeing int45-more int46-more aitrust45-more self-service-more
  attendance-ops-more cal40-more learning-paths-more competency-map-more skl42-more col44-more documents-more
  path42-more live43-more mob43-more mob44-more quiz-attempts-more simulation-more student-hub-more viva-more`);

const TRAINER = words(`onboarding-help library feedback training communications privacy files ana41 ana42
  ana42-more apl40 attendance-ops attendance assignments-hub gamification cal40 certificates rpl peer-review
  competency competency-assessment dash40 content exam-ops exams fdb grade-ops live-ops live43 mob43 path42
  portfolio quiz-attempts question-bank quizzes research sim37 skl42 support-desk insights trainer-self ux40
  wellbeing course-lifecycle knowledge-base cnt43-more ai45-more ai46-more aitrust45-more int45-more int46-more
  self-service-more attendance-ops-more cal40-more course-lifecycle-more learning-paths-more competency-map-more
  competency-more exams-more grade-ops-more lms-extras lms-extras-more insights-more path42-more live43-more
  live-ops-more office-hours-more mob43-more quiz-attempts-more quizzes-v2-more assignments-v2-more content-more
  courses-more scorm-more media media-more badges-more simulation-more skl42-more col44-more viva-more
  documents-more results-approval-more support-workflow-more enrolment-ops-more`);

const TECHNICAL = words(`platform backups dev44 dev44-more developer-docs releases releases-more tst45-more
  tst46-more extn44-more performance-ops performance-checks security-ops security-controls security-events-more
  access-control access-control-more access-ops access-ops-more access-review-more role-permissions
  role-permissions-more auth-more accounts-access file-controls search-arch integration-vbl integration-vbl-more
  xapi admin-overview admin-overview-more ops ops-more mob44 data37 data37-more data-export-more gov38 governance
  governance-more audit-more mob44-more`);

const TECH_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];

// The admin feature catalogue is shared by staff, so these roles need explicit
// feature lists instead of inheriting every non-technical admin page.
const ROLE_FEATURES: Record<string, Set<string>> = {
  COUNSELLOR: words(`onboarding-help support-desk support-desk-more wellbeing wellbeing-more`),
  QA_OFFICER: words(`feedback privacy governance accreditation compliance-checks external-examiners
    quality-assurance question-bank exams-hub files`),
  AUDITOR: words(`privacy governance access-control accounts-access accreditation compliance-checks
    external-examiners quality-assurance security-checks security-controls files`),
};

export function canSeeFeaturePage(portal: Portal, role: string | null, slug: string): boolean {
  if (portal === "student") return STUDENT.has(slug);
  if (portal === "trainer") return TRAINER.has(slug);
  if (role && ROLE_FEATURES[role]) return ROLE_FEATURES[role].has(slug);
  return !TECHNICAL.has(slug) || (role !== null && TECH_ROLES.includes(role));
}
