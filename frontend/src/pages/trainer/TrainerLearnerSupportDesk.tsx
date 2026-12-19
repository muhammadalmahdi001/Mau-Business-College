// A65 — Learner support (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { SupportTeamDesk } from "../../components/portal/wel65/WelDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerLearnerSupportDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <SupportTeamDesk />
    </PortalShell>
  );
}
