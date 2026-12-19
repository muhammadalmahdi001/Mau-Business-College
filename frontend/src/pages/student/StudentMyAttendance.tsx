// A64 — My Attendance (student).
import PortalShell from "../../components/portal/PortalShell";
import { AttendanceLearnerDesk } from "../../components/portal/att64/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyAttendance() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <AttendanceLearnerDesk />
    </PortalShell>
  );
}
