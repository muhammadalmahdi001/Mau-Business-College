// B2 — Meeting attendance (admin).
import PortalShell from "../../components/portal/PortalShell";
import MeetingAttendanceScreen from "../../components/portal/b2governance/MeetingAttendanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function MeetingAttendancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MeetingAttendanceScreen />
    </PortalShell>
  );
}
