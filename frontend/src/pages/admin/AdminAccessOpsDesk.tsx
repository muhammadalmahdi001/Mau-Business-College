// A65 — Access operations (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AccessOpsDesk } from "../../components/portal/acl65/AclDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAccessOpsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AccessOpsDesk />
    </PortalShell>
  );
}
