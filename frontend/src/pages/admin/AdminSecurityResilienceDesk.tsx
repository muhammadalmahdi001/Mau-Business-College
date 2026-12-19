// A65 — Security resilience (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SecurityResilienceDesk } from "../../components/portal/sre65/SreDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSecurityResilienceDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SecurityResilienceDesk />
    </PortalShell>
  );
}
