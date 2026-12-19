// A65 — Attendance disputes (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyAttendanceDisputesDesk } from "../../components/portal/att65/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAttendanceDisputesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyAttendanceDisputesDesk />
    </PortalShell>
  );
}
