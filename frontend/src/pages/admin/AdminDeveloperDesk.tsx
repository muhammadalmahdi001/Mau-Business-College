// A62 DEV — the developer and operations desk (/registry-dev44). Rollback is limited to SUPER_ADMIN and ICT_ADMIN by the server; the screen only hides the button.
import PortalShell from "../../components/portal/PortalShell";
import DeveloperDesk from "../../components/portal/dev62/DeveloperDesk";
import { useCurrentRole } from "../../components/portal/ui62";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminDeveloperDesk() {
  const userName = useCurrentUserName();
  const role = useCurrentRole();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DeveloperDesk canRollback={role === "SUPER_ADMIN" || role === "ICT_ADMIN"} />
    </PortalShell>
  );
}
