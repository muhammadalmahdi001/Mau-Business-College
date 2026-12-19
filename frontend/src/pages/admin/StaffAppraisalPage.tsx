// B2 — My appraisal (admin).
import PortalShell from "../../components/portal/PortalShell";
import StaffAppraisalScreen from "../../components/portal/b2hr/StaffAppraisalScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function StaffAppraisalPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffAppraisalScreen />
    </PortalShell>
  );
}
