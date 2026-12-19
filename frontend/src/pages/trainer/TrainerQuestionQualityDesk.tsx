// A65 — Question quality (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { QuestionQualityDesk } from "../../components/portal/qbn65/QbnDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQuestionQualityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <QuestionQualityDesk />
    </PortalShell>
  );
}
