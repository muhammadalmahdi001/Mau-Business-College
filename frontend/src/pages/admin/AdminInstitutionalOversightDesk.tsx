// A65 — Oversight (admin).
import PortalShell from "../../components/portal/PortalShell";
import { InstitutionalOversightDesk } from "../../components/portal/ovr65/OvrDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminInstitutionalOversightDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <InstitutionalOversightDesk />
    </PortalShell>
  );
}
