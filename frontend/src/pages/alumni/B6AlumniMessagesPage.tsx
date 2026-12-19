// B6 — Messages (alumni).
import PortalShell from "../../components/portal/PortalShell";
import MessagesInbox from "../../components/portal/b6msg/MessagesInbox";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B6AlumniMessagesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <MessagesInbox />
    </PortalShell>
  );
}
