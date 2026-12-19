// B2 — Admissions journey desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsJourneyHubScreen from "../../components/portal/b2applicant/AdmissionsJourneyHubScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsJourneyHubPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsJourneyHubScreen />
    </PortalShell>
  );
}
