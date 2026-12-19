// A65 — My teaching (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerPracticeDesk } from "../../components/portal/trn65/TrnDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerTeachingPracticeDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerPracticeDesk />
    </PortalShell>
  );
}
