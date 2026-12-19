// A65 — Assistant knowledge (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { KnowledgeSourcesDesk } from "../../components/portal/cdk65/CdkDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerKnowledgeSourcesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <KnowledgeSourcesDesk />
    </PortalShell>
  );
}
