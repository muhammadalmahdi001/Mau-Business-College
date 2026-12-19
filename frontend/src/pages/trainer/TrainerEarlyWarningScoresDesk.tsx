// A65 — Early-warning scores (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerScoresDesk } from "../../components/portal/mdl65/MdlDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerEarlyWarningScoresDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerScoresDesk />
    </PortalShell>
  );
}
