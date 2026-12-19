// A64 — Files and Library (admin).
import PortalShell from "../../components/portal/PortalShell";
import { FilAdminDesk } from "../../components/portal/fil64/FilDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminFilesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FilAdminDesk />
    </PortalShell>
  );
}
