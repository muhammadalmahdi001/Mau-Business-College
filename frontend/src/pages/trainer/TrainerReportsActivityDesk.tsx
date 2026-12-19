// A65 — Reports and activity (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { ReportsAndActivityDesk } from "../../components/portal/rep65/RepDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerReportsActivityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <ReportsAndActivityDesk />
    </PortalShell>
  );
}
