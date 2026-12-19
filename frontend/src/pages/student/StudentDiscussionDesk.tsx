// A62 COL — a student's discussions and group work (/registry-col44).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerForumDesk } from "../../components/portal/forum62/ForumDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentDiscussionDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerForumDesk />
    </PortalShell>
  );
}
