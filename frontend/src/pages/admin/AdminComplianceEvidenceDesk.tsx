// A65 — Compliance evidence (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ComplianceEvidenceDesk } from "../../components/portal/reg65/RegDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminComplianceEvidenceDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ComplianceEvidenceDesk />
    </PortalShell>
  );
}
