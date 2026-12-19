// A65 — My dashboards (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerDashboardsDesk } from "../../components/portal/dsh65/DshDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerRoleDashboardsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerDashboardsDesk />
    </PortalShell>
  );
}
