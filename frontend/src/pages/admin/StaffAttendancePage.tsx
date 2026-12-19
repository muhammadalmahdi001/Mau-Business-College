// B2 — My attendance (admin).
import PortalShell from "../../components/portal/PortalShell";
import StaffAttendanceScreen from "../../components/portal/b2hr/StaffAttendanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function StaffAttendancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffAttendanceScreen />
    </PortalShell>
  );
}
