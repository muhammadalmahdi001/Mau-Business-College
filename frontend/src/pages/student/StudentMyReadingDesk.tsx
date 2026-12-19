// A65 — My reading (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyReadingDesk } from "../../components/portal/lbx65/LbxDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyReadingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyReadingDesk />
    </PortalShell>
  );
}
