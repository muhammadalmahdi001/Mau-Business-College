// A64 — Running Live Classes (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { LiveStaffDesk } from "../../components/portal/liv64/LivDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerLiveClassTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <LiveStaffDesk />
    </PortalShell>
  );
}
