// A65 — Sit an assessment (student).
import PortalShell from "../../components/portal/PortalShell";
import { SitExamLearnerDesk } from "../../components/portal/qbk65/QbkDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSitExamDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <SitExamLearnerDesk />
    </PortalShell>
  );
}
