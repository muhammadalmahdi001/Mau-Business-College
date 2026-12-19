// A65 — Scheduled reports (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SubscriptionsOnlyDesk } from "../../components/portal/rep65/RepDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminScheduledReportsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SubscriptionsOnlyDesk />
    </PortalShell>
  );
}
