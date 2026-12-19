// A65 — Proctored exam (student).
import PortalShell from "../../components/portal/PortalShell";
import { ProctoringLearnerDesk } from "../../components/portal/int65/IntDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentProctoredExamDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <ProctoringLearnerDesk />
    </PortalShell>
  );
}
