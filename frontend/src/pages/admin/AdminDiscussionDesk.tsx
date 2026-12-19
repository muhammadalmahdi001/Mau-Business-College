// A62 COL — discussions, groups and moderation for administrators (/registry-col44).
import PortalShell from "../../components/portal/PortalShell";
import { TeacherForumDesk } from "../../components/portal/forum62/ForumDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminDiscussionDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <TeacherForumDesk admin={true} />
    </PortalShell>
  );
}
