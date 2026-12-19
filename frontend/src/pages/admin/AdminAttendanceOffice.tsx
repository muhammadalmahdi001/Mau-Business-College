// A64 — Attendance Office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AttendanceOfficeDesk } from "../../components/portal/att64/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAttendanceOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AttendanceOfficeDesk />
    </PortalShell>
  );
}
