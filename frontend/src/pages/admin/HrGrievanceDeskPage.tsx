// B2 — Grievance desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrGrievanceDeskScreen from "../../components/portal/b2hr/HrGrievanceDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrGrievanceDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrGrievanceDeskScreen />
    </PortalShell>
  );
}
