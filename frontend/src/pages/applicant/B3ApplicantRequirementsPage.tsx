// B3 — What to submit (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantRequirementsScreen from "../../components/portal/b3applicant/ApplicantRequirementsScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function B3ApplicantRequirementsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantRequirementsScreen />
    </PortalShell>
  );
}
