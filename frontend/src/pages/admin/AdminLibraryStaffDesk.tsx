// A65 — Library management (admin).
import PortalShell from "../../components/portal/PortalShell";
import { LibraryStaffDesk } from "../../components/portal/lbx65/LbxDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLibraryStaffDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <LibraryStaffDesk />
    </PortalShell>
  );
}
