// A64 — Running Live Classes (admin).
import PortalShell from "../../components/portal/PortalShell";
import { LiveStaffDesk } from "../../components/portal/liv64/LivDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLiveClassTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <LiveStaffDesk />
    </PortalShell>
  );
}
