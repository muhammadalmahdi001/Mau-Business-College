// A66 — Track my RPL application (student).
import PortalShell from "../../components/portal/PortalShell";
import { RplTrackDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentRplTrackDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <RplTrackDesk66 />
    </PortalShell>
  );
}
