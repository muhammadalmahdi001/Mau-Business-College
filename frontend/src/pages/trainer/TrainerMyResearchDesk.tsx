// A65 — My research (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { ResearcherDesk } from "../../components/portal/rsh65/RshDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMyResearchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <ResearcherDesk />
    </PortalShell>
  );
}
