// A65 — Grade boundaries (admin).
import PortalShell from "../../components/portal/PortalShell";
import { GradeBoundariesDesk } from "../../components/portal/gbd65/GbdDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminGradeBoundariesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GradeBoundariesDesk />
    </PortalShell>
  );
}
