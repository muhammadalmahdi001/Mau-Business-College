// A51 — links from a hand-built page to the feature pages that belong with it, so nobody has to find them through the hub.
import { Link } from "react-router-dom";
import { getRole } from "../../lib/api";
import { FEATURE_INDEX } from "../../lib/features";
import { friendly } from "../../lib/features/friendly";
import type { Portal } from "../../lib/feature-kit";

export const AREAS: Record<string, string[]> = {
  study: ["student-hub", "path42", "skl42", "wellbeing", "mob43"],
  assignments: ["assignments-hub", "assignments-v2-more", "peer-review", "int45-more", "apl40"],
  quizzes: ["quiz-attempts", "quiz-attempts-more", "quizzes", "quizzes-v2-more", "question-bank"],
  exams: ["exam-ops", "exams-hub", "viva-more", "int46-more", "apl40"],
  grades: ["grade-ops", "lms-extras", "apl40", "certificates"],
  attendance: ["attendance", "attendance-ops", "attendance-ops-more"],
  live: ["live43", "live43-more", "live-ops", "cal40"],
  forums: ["col44-more", "peer-review"],
  portfolio: ["portfolio", "competency-assessment", "certificates"],
  trainer: ["trainer-self", "training", "insights", "office-hours-more"],
  trainerQuizzes: ["quizzes-v2-more", "quiz-attempts-more", "question-bank", "exams-more"],
  trainerAssignments: ["assignments-v2-more", "assignments-hub", "peer-review", "int45-more"],
  // A52
  appeals: ["apl40", "int45-more", "int46-more", "onboarding-help"],
  support: [
    "wellbeing",
    "wellbeing-more",
    "support-desk",
    "support-workflow-more",
    "onboarding-help",
  ],
  submissions: ["assignments-hub", "assignments-v2-more", "attendance", "cal40"],
  certificates: ["certificates", "certificate-ops", "credentials-more", "privacy"],
  trainerDesk: ["trainer-self", "training", "office-hours-more", "support-desk"],
  trainerExams: ["exams-hub", "exams-more", "exam-ops", "viva-more", "int45-more"],
  trainerAttendance: ["attendance", "attendance-ops", "attendance-ops-more"],
  staffCases: ["apl40", "support-workflow-more", "exam-ops", "attendance-ops", "wellbeing"],
  // A55
  qualityControl: ["tst45-more", "tst46-more", "ai45-more"],
  trainerLiveRoom: ["live43-more", "live-ops", "office-hours-more"],
  studentLiveRoom: ["live43-more", "support-desk"],
  studentGroups: ["col44-more"],
  trainerDiscussion: ["col44-more"],
  trainerLessonQuality: ["cnt43-more"],
  studentStudyAids: ["ai46-more"],
  // A56
  trainerReadingLists: ["lib"],
  studentReadingShelf: ["lib"],
  trainerLiveOps: ["live43"],
  trainerIntegrityDesk: ["int45"],
  studentIntegrityCentre: ["int45"],
  studentMobileCentre: ["mob43"],
  trainerCompetencyDesk: ["cba"],
  studentCompetencyTracker: ["cba"],
  studentPortfolioStudio: ["portfolio"],
  trainerFeedback: ["fdb"],
  studentFeedback: ["fdb"],
};

export default function RelatedTools({ area }: { area: keyof typeof AREAS | string }) {
  const r = getRole();
  const portal: Portal = r === "STUDENT" ? "student" : r === "TRAINER" ? "trainer" : "admin";
  const items = (AREAS[area] ?? [])
    .map((s) => FEATURE_INDEX.find((f) => f.slug === s))
    .filter((f): f is NonNullable<typeof f> => !!f && f.portals.includes(portal));
  if (!items.length) return null;
  return (
    <nav aria-label="Related tools" className="mt-8 border-t border-line pt-4">
      <h2 className="font-display text-base">Related tools</h2>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {items.map((f) => {
          const fr = friendly(f.slug, f.title, f.blurb);
          return (
            <li key={f.slug}>
              <Link
                to={`/${portal}/f/${f.slug}`}
                className="block border border-line bg-white p-3 text-sm hover:border-navy"
              >
                <span className="font-medium">{fr.title}</span>
                <span className="block text-xs text-ink/65">{fr.blurb}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
