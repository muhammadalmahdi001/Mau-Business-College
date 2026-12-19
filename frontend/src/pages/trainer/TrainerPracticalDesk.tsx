// A65 — Practical assessment (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { PracticalTrainerDesk } from "../../components/portal/cba65/CbaDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPracticalDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <PracticalTrainerDesk />
    </PortalShell>
  );
}
