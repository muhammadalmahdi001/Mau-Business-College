// B6 ALU-003 employer posts an opening for alumni; the career office checks it first.
import { PageHeader } from "../ui57";
import { PostOpportunityForm } from "../b6alu/AlumniOpportunitiesScreen";
const BASE = "/registry-b6-alu"; // POST /registry-b6-alu/opportunities
export default function EmployerOpportunitiesScreen() {
  return (
    <div className="space-y-4" data-base={BASE}>
      <PageHeader
        title="Post an opening for alumni"
        intro="Reach graduates of MAU Business College. The career office checks each opening before it is shown."
      />
      <PostOpportunityForm employer />
    </div>
  );
}
