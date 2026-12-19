// B2 — Principal and Deputy powers (admin).
import PortalShell from "../../components/portal/PortalShell";
import CapabilityMatrixScreen from "../../components/portal/b2governance/CapabilityMatrixScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function CapabilityMatrixPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CapabilityMatrixScreen />
    </PortalShell>
  );
}
