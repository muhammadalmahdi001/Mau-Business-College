// Trainer view of lesson observations shared with them. Routes called via ObservationsPanel: GET /registry-b7-qa/observations; POST /observations/:id/respond, /observation-actions/:id/done
import { PageHeader } from "../ui57";
import ObservationsPanel from "./ObservationsPanel";

export default function TrainerObservationsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Observations of my teaching"
        intro="Read what the observer saw, reply in your own words, and tick off the actions you agreed."
      />
      <ObservationsPanel mine />
    </div>
  );
}
