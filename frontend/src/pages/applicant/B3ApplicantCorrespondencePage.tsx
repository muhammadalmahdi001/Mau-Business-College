// B3 — What we sent you (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantCorrespondenceScreen from "../../components/portal/b3applicant/ApplicantCorrespondenceScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function B3ApplicantCorrespondencePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantCorrespondenceScreen />
    </PortalShell>
  );
}
