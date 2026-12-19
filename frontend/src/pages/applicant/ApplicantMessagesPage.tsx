// B2 — Messages (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantMessagesScreen from "../../components/portal/b2applicant/ApplicantMessagesScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantMessagesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantMessagesScreen />
    </PortalShell>
  );
}
