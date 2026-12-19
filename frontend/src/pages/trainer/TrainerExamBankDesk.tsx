// A65 — Question bank and exams (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { QuestionBankTrainerDesk } from "../../components/portal/qbk65/QbkDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerExamBankDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <QuestionBankTrainerDesk />
    </PortalShell>
  );
}
