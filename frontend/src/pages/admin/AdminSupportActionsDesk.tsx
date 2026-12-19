// A65 — Support cases (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SupportActionsDesk } from "../../components/portal/exd65/ExdDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSupportActionsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SupportActionsDesk />
    </PortalShell>
  );
}
