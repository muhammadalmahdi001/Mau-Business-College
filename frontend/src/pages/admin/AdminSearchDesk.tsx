// A63 — Search Operations (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffSearchDesk } from "../../components/portal/srch63/SearchDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSearchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffSearchDesk />
    </PortalShell>
  );
}
