// B12 — B12AssessmentEvidencePage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b12/AssessmentEvidenceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "../admin/adminLinks";

export default function B12AssessmentEvidencePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
