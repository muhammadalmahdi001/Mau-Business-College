// A64 — Peer Review and Changes (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { QaTrainerDesk } from "../../components/portal/qa64/QaDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQaPeerDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <QaTrainerDesk />
    </PortalShell>
  );
}
