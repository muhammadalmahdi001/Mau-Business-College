// B3 — Restricted reports (admin).
import PortalShell from "../../components/portal/PortalShell";
import RestrictedReportsScreen from "../../components/portal/b3governance/RestrictedReportsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3RestrictedReportsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RestrictedReportsScreen />
    </PortalShell>
  );
}
