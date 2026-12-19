// A65 — Grade boundaries (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { GradeBoundariesDesk } from "../../components/portal/gbd65/GbdDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerGradeBoundariesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <GradeBoundariesDesk />
    </PortalShell>
  );
}
