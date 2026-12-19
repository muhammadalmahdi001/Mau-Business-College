// B10 — Events and engagement (alumni).
import PortalShell from "../../components/portal/PortalShell";
import EventsEngagementScreen from "../../components/portal/b10/EventsEngagementScreen";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B10EventsEngagementPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <EventsEngagementScreen />
    </PortalShell>
  );
}
