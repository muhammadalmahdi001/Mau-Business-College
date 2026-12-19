// A65 GBD — grade boundaries (trainers) and review rules (learners).
import { PageHeader } from "../ui57";
import { GradeBoundariesPanel, ReviewRulesPanel } from "./GbdPanels";

export function GradeBoundariesDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Grade boundaries"
        intro="Decide which percentages earn which grade, for a course or for a single quiz."
      />
      <GradeBoundariesPanel />
    </div>
  );
}
export function MyReviewRulesDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="When can I see my answers?"
        intro="See what a quiz shows you after you submit, and why something may be hidden."
      />
      <ReviewRulesPanel />
    </div>
  );
}
