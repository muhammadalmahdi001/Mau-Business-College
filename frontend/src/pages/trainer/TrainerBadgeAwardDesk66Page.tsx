// A66 — Award badges (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { BadgeAwardDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerBadgeAwardDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <BadgeAwardDesk66 />
    </PortalShell>
  );
}
