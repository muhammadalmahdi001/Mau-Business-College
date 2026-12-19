// A66 — My learning paths (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentPathDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyPathsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentPathDesk66 />
    </PortalShell>
  );
}
