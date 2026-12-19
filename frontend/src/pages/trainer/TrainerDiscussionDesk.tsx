// A62 COL — a trainer's discussions, groups and moderation (/registry-col44).
import PortalShell from "../../components/portal/PortalShell";
import { TeacherForumDesk } from "../../components/portal/forum62/ForumDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerDiscussionDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TeacherForumDesk admin={false} />
    </PortalShell>
  );
}
