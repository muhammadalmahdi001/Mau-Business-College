// Allowlisted generated feature pages. Admin features fail closed unless the role has access.
import type { Portal } from "./feature-kit";
import { FEATURE_INDEX } from "./features";
import type { EffectiveRoleGrant } from "../components/portal/EffectiveRoleContext";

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

const TECH_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];

// Generated admin forms are opt-in per role; dedicated portal screens remain
// available through their separate, role-checked routes.
const ROLE_FEATURES: Record<string, Set<string>> = {
  COUNSELLOR: words(`onboarding-help support-desk support-desk-more wellbeing wellbeing-more`),
  QA_OFFICER: words(`feedback privacy governance accreditation compliance-checks external-examiners
    quality-assurance question-bank exams-hub files`),
  AUDITOR: words(`privacy governance access-control accounts-access accreditation compliance-checks
    external-examiners quality-assurance security-checks security-controls files`),
};

export function canSeeFeaturePage(
  portal: Portal,
  role: string | null,
  slug: string,
  additionalRoles: readonly string[] = [],
  scopedGrants: readonly EffectiveRoleGrant[] = [],
  deniedScreens: readonly string[] = [],
): boolean {
  const path = `/admin/f/${slug}`;
  if (deniedScreens.some((screen) => path === screen || path.startsWith(`${screen}/`))) return false;
  if (portal === "student") return role === "STUDENT" && STUDENT.has(slug);
  if (portal === "trainer") return role === "TRAINER" && TRAINER.has(slug);
  if (!role) return false;

  if (TECH_ROLES.includes(role) || ROLE_FEATURES[role]?.has(slug)) return true;
  return scopedGrants.some(
    (grant) =>
      additionalRoles.includes(grant.role) &&
      grant.screenPaths.includes(path) &&
      (TECH_ROLES.includes(grant.role) || ROLE_FEATURES[grant.role]?.has(slug)),
  );
}

export function featurePagePathsForRole(portal: Portal, role: string): string[] {
  return FEATURE_INDEX.filter(
    (feature) =>
      feature.portals.includes(portal) && canSeeFeaturePage(portal, role, feature.slug),
  ).map(({ slug }) => `/${portal}/f/${slug}`);
}
