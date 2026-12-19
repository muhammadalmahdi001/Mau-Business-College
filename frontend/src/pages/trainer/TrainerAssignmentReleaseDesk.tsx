// A65 — Assignment release (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AssignmentReleaseDesk } from "../../components/portal/asg65/AsgDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAssignmentReleaseDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AssignmentReleaseDesk />
    </PortalShell>
  );
}
