// A65 — Usability and UX (admin).
import PortalShell from "../../components/portal/PortalShell";
import { UsabilityAdminDesk } from "../../components/portal/ux65/UxDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminUsabilityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <UsabilityAdminDesk />
    </PortalShell>
  );
}
