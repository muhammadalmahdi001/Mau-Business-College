// B3 — Performance targets (admin).
import PortalShell from "../../components/portal/PortalShell";
import PerformanceTargetsScreen from "../../components/portal/b3governance/PerformanceTargetsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3PerformanceTargetsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PerformanceTargetsScreen />
    </PortalShell>
  );
}
