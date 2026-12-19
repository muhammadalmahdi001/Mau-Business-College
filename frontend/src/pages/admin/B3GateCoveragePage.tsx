// B3 — HR access gate coverage (admin).
import PortalShell from "../../components/portal/PortalShell";
import GateCoverageScreen from "../../components/portal/b3hr/GateCoverageScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3GateCoveragePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GateCoverageScreen />
    </PortalShell>
  );
}
