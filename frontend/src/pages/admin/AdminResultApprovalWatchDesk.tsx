// A65 — Result approval status (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ResultApprovalWatchDesk } from "../../components/portal/lku65/LkuDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminResultApprovalWatchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ResultApprovalWatchDesk />
    </PortalShell>
  );
}
