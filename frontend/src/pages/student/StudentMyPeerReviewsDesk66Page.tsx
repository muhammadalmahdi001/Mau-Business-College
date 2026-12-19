// A66 — My peer reviews (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentPeerDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyPeerReviewsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentPeerDesk66 />
    </PortalShell>
  );
}
