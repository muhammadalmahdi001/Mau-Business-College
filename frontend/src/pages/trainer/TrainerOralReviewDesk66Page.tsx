// A66 — Viva and simulation review (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { OralReviewDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerOralReviewDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <OralReviewDesk66 />
    </PortalShell>
  );
}
