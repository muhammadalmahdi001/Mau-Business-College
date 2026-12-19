// B3 — Staff performance (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecStaffPerformanceScreen from "../../components/portal/b3executive/ExecStaffPerformanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecStaffPerformancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecStaffPerformanceScreen />
    </PortalShell>
  );
}
