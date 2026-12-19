// A65 — Scans and privacy (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SecurityScansPrivacyDesk } from "../../components/portal/sca65/ScaDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSecurityScansPrivacyDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SecurityScansPrivacyDesk />
    </PortalShell>
  );
}
