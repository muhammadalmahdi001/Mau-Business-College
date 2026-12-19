// B2 — Decision and appeal (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantAppealScreen from "../../components/portal/b2applicant/ApplicantAppealScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantAppealPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantAppealScreen />
    </PortalShell>
  );
}
