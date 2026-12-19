// A61 — the trainer's quiz studio (QUIZ, /registry-quiz).
import PortalShell from "../../components/portal/PortalShell";
import QuizStudioDesk from "../../components/portal/quizstudio/QuizStudioDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQuizStudio() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <QuizStudioDesk />
    </PortalShell>
  );
}
