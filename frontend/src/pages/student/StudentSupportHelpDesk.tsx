// A65 — Help and support (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentSupportDesk } from "../../components/portal/wel65/WelDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSupportHelpDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentSupportDesk />
    </PortalShell>
  );
}
