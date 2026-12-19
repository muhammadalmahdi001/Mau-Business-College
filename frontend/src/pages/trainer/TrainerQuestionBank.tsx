// A61 — the trainer's question bank desk (QBN, /registry-qbn).
import PortalShell from "../../components/portal/PortalShell";
import QuestionBankDesk from "../../components/portal/qbank/QuestionBankDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQuestionBank() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <QuestionBankDesk storeKey="trainer" />
    </PortalShell>
  );
}
