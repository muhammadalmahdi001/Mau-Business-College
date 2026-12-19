// B3 — Applicant audit trail (admin).
import PortalShell from "../../components/portal/PortalShell";
import AuditTrailScreen from "../../components/portal/b3applicant/AuditTrailScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3AuditTrailPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AuditTrailScreen />
    </PortalShell>
  );
}
