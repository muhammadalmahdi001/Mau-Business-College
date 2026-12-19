// B2 — Correct my details (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantCorrectionsScreen from "../../components/portal/b2applicant/ApplicantCorrectionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantCorrectionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantCorrectionsScreen />
    </PortalShell>
  );
}
