// B3 — Delegation limits (admin).
import PortalShell from "../../components/portal/PortalShell";
import DelegationLimitsScreen from "../../components/portal/b3workflow/DelegationLimitsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3DelegationLimitsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DelegationLimitsScreen />
    </PortalShell>
  );
}
