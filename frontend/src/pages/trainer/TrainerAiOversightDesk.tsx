// A65 — AI oversight (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AiTrainerDesk } from "../../components/portal/ai65/AiDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAiOversightDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AiTrainerDesk />
    </PortalShell>
  );
}
