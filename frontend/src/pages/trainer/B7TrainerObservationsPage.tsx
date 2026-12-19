// B7 — My observations (trainer).
import PortalShell from "../../components/portal/PortalShell";
import TrainerObservationsScreen from "../../components/portal/b7qa/TrainerObservationsScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function B7TrainerObservationsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerObservationsScreen />
    </PortalShell>
  );
}
