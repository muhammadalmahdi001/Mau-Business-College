// A65 — Calendar and sync (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CalendarAdminDesk } from "../../components/portal/cal65/CalDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCalendarDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CalendarAdminDesk />
    </PortalShell>
  );
}
