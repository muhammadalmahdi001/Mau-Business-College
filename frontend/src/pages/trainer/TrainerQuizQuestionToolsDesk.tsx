// A65 — Quiz question tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { QuizQuestionToolsDesk } from "../../components/portal/quz65/QuzDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQuizQuestionToolsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <QuizQuestionToolsDesk />
    </PortalShell>
  );
}
