// A65 — My learning (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentHubDesk } from "../../components/portal/stu65/StuDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyLearningDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentHubDesk />
    </PortalShell>
  );
}
