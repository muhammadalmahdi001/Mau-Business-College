// B2 — Governance desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import GovernanceHubScreen from "../../components/portal/b2governance/GovernanceHubScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function GovernanceHubPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GovernanceHubScreen />
    </PortalShell>
  );
}
