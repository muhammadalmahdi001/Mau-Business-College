// B7 — Quality assurance desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import QualityAssuranceDeskScreen from "../../components/portal/b7qa/QualityAssuranceDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7QualityAssuranceDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QualityAssuranceDeskScreen />
    </PortalShell>
  );
}
