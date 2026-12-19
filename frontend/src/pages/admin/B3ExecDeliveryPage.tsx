// B3 — Delivery and outcomes (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecDeliveryScreen from "../../components/portal/b3executive/ExecDeliveryScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecDeliveryPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecDeliveryScreen />
    </PortalShell>
  );
}
