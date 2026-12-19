// A65 — My reports and display (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { UsabilityMemberDesk } from "../../components/portal/ux65/UxDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMyReportsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <UsabilityMemberDesk />
    </PortalShell>
  );
}
