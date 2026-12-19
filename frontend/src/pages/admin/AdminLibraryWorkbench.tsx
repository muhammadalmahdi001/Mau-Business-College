// A65 — Library workbench (admin).
import PortalShell from "../../components/portal/PortalShell";
import { LibraryAdminDesk } from "../../components/portal/lib65/LibDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLibraryWorkbench() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <LibraryAdminDesk />
    </PortalShell>
  );
}
