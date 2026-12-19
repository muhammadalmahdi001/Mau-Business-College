// B2 — Help (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantSupportScreen from "../../components/portal/b2applicant/ApplicantSupportScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantSupportPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantSupportScreen />
    </PortalShell>
  );
}
