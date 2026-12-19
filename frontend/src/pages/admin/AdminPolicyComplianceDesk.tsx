// A65 — Policies and risks (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PolicyComplianceDesk } from "../../components/portal/pol65/PolDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPolicyComplianceDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PolicyComplianceDesk />
    </PortalShell>
  );
}
