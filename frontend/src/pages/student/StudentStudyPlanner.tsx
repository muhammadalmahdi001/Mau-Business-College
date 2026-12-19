// A65 — Study planner (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudyCalendarLearnerDesk } from "../../components/portal/cal65/CalDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentStudyPlanner() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudyCalendarLearnerDesk />
    </PortalShell>
  );
}
