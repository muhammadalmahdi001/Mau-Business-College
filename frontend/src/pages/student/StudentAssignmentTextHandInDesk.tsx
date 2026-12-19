// A65 — Hand in an assignment (student).
import PortalShell from "../../components/portal/PortalShell";
import { AssignmentHandInDesk } from "../../components/portal/asg65/AsgDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAssignmentTextHandInDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <AssignmentHandInDesk />
    </PortalShell>
  );
}
