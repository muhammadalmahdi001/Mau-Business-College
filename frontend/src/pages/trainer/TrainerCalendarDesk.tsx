// A65 — Revision and calendar (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { CalendarTrainerDesk } from "../../components/portal/cal65/CalDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCalendarDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <CalendarTrainerDesk />
    </PortalShell>
  );
}
