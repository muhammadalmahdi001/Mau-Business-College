// B2 — Recruitment (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrRecruitmentScreen from "../../components/portal/b2hr/HrRecruitmentScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrRecruitmentPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrRecruitmentScreen />
    </PortalShell>
  );
}
