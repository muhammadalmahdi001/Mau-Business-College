// B2 — Staff attendance (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrAttendanceDeskScreen from "../../components/portal/b2hr/HrAttendanceDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrAttendanceDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrAttendanceDeskScreen />
    </PortalShell>
  );
}
