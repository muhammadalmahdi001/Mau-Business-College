// A65 — Role dashboards (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AdminDashboardsDesk } from "../../components/portal/dsh65/DshDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminRoleDashboardsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdminDashboardsDesk />
    </PortalShell>
  );
}
