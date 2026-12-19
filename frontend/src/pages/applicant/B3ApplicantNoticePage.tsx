// B3 — Privacy notice (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantNoticeScreen from "../../components/portal/b3applicant/ApplicantNoticeScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function B3ApplicantNoticePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantNoticeScreen />
    </PortalShell>
  );
}
