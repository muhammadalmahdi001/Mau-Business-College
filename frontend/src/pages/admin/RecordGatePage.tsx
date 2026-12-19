// B2 — Record access gate (admin).
import PortalShell from "../../components/portal/PortalShell";
import RecordGateScreen from "../../components/portal/b2governance/RecordGateScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function RecordGatePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RecordGateScreen />
    </PortalShell>
  );
}
