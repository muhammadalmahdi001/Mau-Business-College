// A63 — Points and Badges (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffGamificationDesk } from "../../components/portal/gam63/GamificationDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminGamificationDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffGamificationDesk />
    </PortalShell>
  );
}
