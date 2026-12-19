// A66 — Peer review threads (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerPeerDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPeerThreadsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerPeerDesk66 />
    </PortalShell>
  );
}
