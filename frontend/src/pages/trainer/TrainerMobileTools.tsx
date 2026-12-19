// A64 — Mobile Tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { StaffMobileTools } from "../../components/portal/mob64/MobileDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMobileTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffMobileTools />
    </PortalShell>
  );
}
