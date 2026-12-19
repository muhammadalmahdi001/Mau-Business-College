// B2 — Information requested (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantInfoRequestsScreen from "../../components/portal/b2applicant/ApplicantInfoRequestsScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantInfoRequestsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantInfoRequestsScreen />
    </PortalShell>
  );
}
