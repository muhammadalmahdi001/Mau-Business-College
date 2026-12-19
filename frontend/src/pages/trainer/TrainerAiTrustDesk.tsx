// A63 — Trusting the AI (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerAiDesk } from "../../components/portal/ait63/AiTrustDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAiTrustDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerAiDesk />
    </PortalShell>
  );
}
