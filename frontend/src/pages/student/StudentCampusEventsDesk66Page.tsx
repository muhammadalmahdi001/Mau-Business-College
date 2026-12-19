// A66 — Campus events (student).
import PortalShell from "../../components/portal/PortalShell";
import { EventsReadDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentCampusEventsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <EventsReadDesk66 />
    </PortalShell>
  );
}
