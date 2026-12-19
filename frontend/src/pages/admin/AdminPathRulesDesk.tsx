// A65 — Path rules (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PathRulesDesk } from "../../components/portal/pth65/PthDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPathRulesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PathRulesDesk />
    </PortalShell>
  );
}
