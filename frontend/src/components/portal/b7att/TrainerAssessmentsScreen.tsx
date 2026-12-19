// Trainer view of workplace assessments. Routes called via AssessmentsPanel: GET /registry-b7-att/assessments; POST /assessments/:id/record
import { PageHeader } from "../ui57";
import AssessmentsPanel from "./AssessmentsPanel";

export default function TrainerAssessmentsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My workplace assessments"
        intro="Assessments you are authorised to carry out. Record the result straight after the visit."
      />
      <AssessmentsPanel mineOnly />
    </div>
  );
}
