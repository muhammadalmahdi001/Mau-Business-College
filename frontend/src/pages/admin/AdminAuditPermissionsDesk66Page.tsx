// A66 — Audit and permissions (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AuditDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAuditPermissionsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AuditDesk66 />
    </PortalShell>
  );
}
