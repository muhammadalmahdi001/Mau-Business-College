// A66 — Integrity cases (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { IntegrityDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerIntegrityCasesDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <IntegrityDesk66 />
    </PortalShell>
  );
}
