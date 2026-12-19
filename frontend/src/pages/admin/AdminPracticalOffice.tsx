// A65 — Practical assessment office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PracticalOfficeDesk } from "../../components/portal/cba65/CbaDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPracticalOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PracticalOfficeDesk />
    </PortalShell>
  );
}
