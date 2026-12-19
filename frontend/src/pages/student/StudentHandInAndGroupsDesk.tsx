// A65 — Hand in and study groups (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentCourseworkDesk } from "../../components/portal/cnt65/CntDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentHandInAndGroupsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentCourseworkDesk />
    </PortalShell>
  );
}
