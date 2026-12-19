// A65 — Attendance disputes (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AttendanceCasesDesk } from "../../components/portal/att65/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAttendanceCasesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AttendanceCasesDesk />
    </PortalShell>
  );
}
