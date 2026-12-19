// B2 — Raise a grievance (admin).
import PortalShell from "../../components/portal/PortalShell";
import StaffGrievanceScreen from "../../components/portal/b2hr/StaffGrievanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function StaffGrievancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffGrievanceScreen />
    </PortalShell>
  );
}
