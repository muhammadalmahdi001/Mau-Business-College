// A65 — My reports and display (student).
import PortalShell from "../../components/portal/PortalShell";
import { UsabilityMemberDesk } from "../../components/portal/ux65/UxDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyReportsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <UsabilityMemberDesk />
    </PortalShell>
  );
}
