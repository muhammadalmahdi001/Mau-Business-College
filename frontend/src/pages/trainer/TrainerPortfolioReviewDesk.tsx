// A65 — Portfolio review (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { PortfolioTrainerDesk } from "../../components/portal/port65/PortDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPortfolioReviewDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <PortfolioTrainerDesk />
    </PortalShell>
  );
}
