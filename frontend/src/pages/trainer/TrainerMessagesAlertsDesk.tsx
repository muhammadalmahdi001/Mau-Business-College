// A65 — Messages and alerts (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { MessagesAlertsTrainerDesk } from "../../components/portal/com65/ComDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMessagesAlertsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <MessagesAlertsTrainerDesk />
    </PortalShell>
  );
}
