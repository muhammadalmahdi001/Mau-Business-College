// A63 — Find Anything (student).
import PortalShell from "../../components/portal/PortalShell";
import { FindDesk } from "../../components/portal/srch63/SearchDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSearchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <FindDesk />
    </PortalShell>
  );
}
