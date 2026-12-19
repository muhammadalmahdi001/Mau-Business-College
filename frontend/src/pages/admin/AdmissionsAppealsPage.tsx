// B2 — Admission appeals (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsAppealsScreen from "../../components/portal/b2applicant/AdmissionsAppealsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsAppealsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsAppealsScreen />
    </PortalShell>
  );
}
