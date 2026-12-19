// A65 — Look-ups (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PeopleLookupDesk } from "../../components/portal/lku65/LkuDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPeopleLookupDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PeopleLookupDesk />
    </PortalShell>
  );
}
