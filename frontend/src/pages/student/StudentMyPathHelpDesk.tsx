// A65 — My path help (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyPathHelpDesk } from "../../components/portal/pth65/PthDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyPathHelpDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyPathHelpDesk />
    </PortalShell>
  );
}
