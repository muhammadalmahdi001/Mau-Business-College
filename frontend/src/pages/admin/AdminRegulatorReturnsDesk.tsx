// A65 — Returns and records (admin).
import PortalShell from "../../components/portal/PortalShell";
import { RegulatorReturnsDesk } from "../../components/portal/rep65/RepDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminRegulatorReturnsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RegulatorReturnsDesk />
    </PortalShell>
  );
}
