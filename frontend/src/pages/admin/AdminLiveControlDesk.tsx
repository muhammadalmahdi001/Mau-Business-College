// A63 — Live Class Control Room (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AdminLiveControlRoom } from "../../components/portal/live63/LiveDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLiveControlDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdminLiveControlRoom />
    </PortalShell>
  );
}
