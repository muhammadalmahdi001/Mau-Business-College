// B2 — Governance dashboard (admin).
import PortalShell from "../../components/portal/PortalShell";
import GovernanceDashboardScreen from "../../components/portal/b2governance/GovernanceDashboardScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function GovernanceDashboardPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GovernanceDashboardScreen />
    </PortalShell>
  );
}
