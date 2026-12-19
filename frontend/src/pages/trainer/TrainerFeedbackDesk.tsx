// A65 — Feedback on my teaching (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { FeedbackTrainerDesk } from "../../components/portal/fdb65/FdbDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerFeedbackDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <FeedbackTrainerDesk />
    </PortalShell>
  );
}
