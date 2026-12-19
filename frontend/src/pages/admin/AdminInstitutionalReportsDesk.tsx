// A65 — Institutional reports (admin).
import PortalShell from "../../components/portal/PortalShell";
import { InstitutionalReportsDesk } from "../../components/portal/ins65/InsDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminInstitutionalReportsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <InstitutionalReportsDesk />
    </PortalShell>
  );
}
