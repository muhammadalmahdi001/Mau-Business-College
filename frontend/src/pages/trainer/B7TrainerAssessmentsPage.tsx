// B7 — Workplace assessments (trainer).
import PortalShell from "../../components/portal/PortalShell";
import TrainerAssessmentsScreen from "../../components/portal/b7att/TrainerAssessmentsScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function B7TrainerAssessmentsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerAssessmentsScreen />
    </PortalShell>
  );
}
