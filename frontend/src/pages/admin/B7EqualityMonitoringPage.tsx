// B7 — Equality monitoring (admin).
import PortalShell from "../../components/portal/PortalShell";
import EqualityMonitoringScreen from "../../components/portal/b7qa/EqualityMonitoringScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7EqualityMonitoringPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <EqualityMonitoringScreen />
    </PortalShell>
  );
}
