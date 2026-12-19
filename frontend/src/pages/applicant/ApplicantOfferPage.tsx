// B2 — My offer (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantOfferScreen from "../../components/portal/b2applicant/ApplicantOfferScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantOfferPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantOfferScreen />
    </PortalShell>
  );
}
