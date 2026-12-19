// A63 — Live Class Controls (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { LiveControlRoom } from "../../components/portal/live63/LiveDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerLiveControlDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <LiveControlRoom />
    </PortalShell>
  );
}
