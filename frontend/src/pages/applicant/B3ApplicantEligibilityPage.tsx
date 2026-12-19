// B3 — Am I eligible (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantEligibilityScreen from "../../components/portal/b3applicant/ApplicantEligibilityScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function B3ApplicantEligibilityPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantEligibilityScreen />
    </PortalShell>
  );
}
