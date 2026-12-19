// A66 — Campus events (admin).
import PortalShell from "../../components/portal/PortalShell";
import { EventsPublishDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminEventsPublishDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <EventsPublishDesk66 />
    </PortalShell>
  );
}
