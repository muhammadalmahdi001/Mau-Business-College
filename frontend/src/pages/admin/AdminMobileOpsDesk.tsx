// A64 — Mobile App Operations (admin).
import PortalShell from "../../components/portal/PortalShell";
import { MobileOpsDesk } from "../../components/portal/mob64/MobileDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMobileOpsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MobileOpsDesk />
    </PortalShell>
  );
}
