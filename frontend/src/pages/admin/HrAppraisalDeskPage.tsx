// B2 — Appraisal desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrAppraisalDeskScreen from "../../components/portal/b2hr/HrAppraisalDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrAppraisalDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrAppraisalDeskScreen />
    </PortalShell>
  );
}
