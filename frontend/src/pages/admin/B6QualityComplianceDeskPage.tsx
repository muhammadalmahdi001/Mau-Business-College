// B6 — Quality and compliance desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import QualityComplianceDeskScreen from "../../components/portal/b6qms/QualityComplianceDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6QualityComplianceDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QualityComplianceDeskScreen />
    </PortalShell>
  );
}
