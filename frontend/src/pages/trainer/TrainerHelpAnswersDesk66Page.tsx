// A66 — Answers and guides (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { HelpAnswersDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerHelpAnswersDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <HelpAnswersDesk66 />
    </PortalShell>
  );
}
