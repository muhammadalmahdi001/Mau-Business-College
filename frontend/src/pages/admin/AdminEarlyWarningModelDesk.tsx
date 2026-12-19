// A65 — Early-warning model (admin).
import PortalShell from "../../components/portal/PortalShell";
import { EarlyWarningModelDesk } from "../../components/portal/mdl65/MdlDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminEarlyWarningModelDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <EarlyWarningModelDesk />
    </PortalShell>
  );
}
