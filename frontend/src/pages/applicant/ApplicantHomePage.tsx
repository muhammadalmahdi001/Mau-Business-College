// B2 — My application (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantHomeScreen from "../../components/portal/b2applicant/ApplicantHomeScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantHomePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantHomeScreen />
    </PortalShell>
  );
}
