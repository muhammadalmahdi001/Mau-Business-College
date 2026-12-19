// A65 — Learner insight (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerInsightTrainerDesk } from "../../components/portal/lku65/LkuDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerInsightDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <LearnerInsightTrainerDesk />
    </PortalShell>
  );
}
