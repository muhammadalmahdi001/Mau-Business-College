// A65 — Security and privacy (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SecurityPrivacyDesk } from "../../components/portal/sec65/SecDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSecurityPrivacyDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SecurityPrivacyDesk />
    </PortalShell>
  );
}
