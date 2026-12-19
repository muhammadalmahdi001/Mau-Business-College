// A65 — Messages and alerts (admin).
import PortalShell from "../../components/portal/PortalShell";
import { MessagesAlertsAdminDesk } from "../../components/portal/com65/ComDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMessagesAlertsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MessagesAlertsAdminDesk />
    </PortalShell>
  );
}
