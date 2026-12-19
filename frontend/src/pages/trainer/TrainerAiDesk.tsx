// A62 AI — the AI content and review desk for trainers (/registry-ai46).
import PortalShell from "../../components/portal/PortalShell";
import AiDesk from "../../components/portal/ai62/AiDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAiDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AiDesk />
    </PortalShell>
  );
}
