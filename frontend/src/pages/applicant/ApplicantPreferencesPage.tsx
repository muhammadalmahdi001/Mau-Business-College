// B2 — How we contact me (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantPreferencesScreen from "../../components/portal/b2applicant/ApplicantPreferencesScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantPreferencesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantPreferencesScreen />
    </PortalShell>
  );
}
