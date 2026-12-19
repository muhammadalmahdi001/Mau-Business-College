// B2 — My documents (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantDocumentsScreen from "../../components/portal/b2applicant/ApplicantDocumentsScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantDocumentsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantDocumentsScreen />
    </PortalShell>
  );
}
