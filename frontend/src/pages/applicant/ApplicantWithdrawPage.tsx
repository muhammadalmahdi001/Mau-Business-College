// B2 — Withdraw (applicant).
import PortalShell from "../../components/portal/PortalShell";
import ApplicantWithdrawScreen from "../../components/portal/b2applicant/ApplicantWithdrawScreen";
import { useCurrentUserName } from "../../lib/api";
import { applicantLinks as links } from "./applicantLinks";

export default function ApplicantWithdrawPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Applicant" links={links} userName={userName}>
      <ApplicantWithdrawScreen />
    </PortalShell>
  );
}
