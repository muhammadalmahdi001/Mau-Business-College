// B2 — My attendance (trainer).
import PortalShell from "../../components/portal/PortalShell";
import StaffAttendanceScreen from "../../components/portal/b2hr/StaffAttendanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerStaffAttendancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffAttendanceScreen />
    </PortalShell>
  );
}
