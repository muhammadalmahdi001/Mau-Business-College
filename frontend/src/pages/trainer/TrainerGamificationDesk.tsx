// A63 — Points and Challenges (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { StaffGamificationDesk } from "../../components/portal/gam63/GamificationDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerGamificationDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffGamificationDesk />
    </PortalShell>
  );
}
