// A65 — Assistant knowledge (admin).
import PortalShell from "../../components/portal/PortalShell";
import { KnowledgeSourcesDeskAdmin } from "../../components/portal/cdk65/CdkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminKnowledgeSourcesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <KnowledgeSourcesDeskAdmin />
    </PortalShell>
  );
}
