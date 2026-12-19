// A65 — Analytics and early intervention (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AnalyticsAdminDesk } from "../../components/portal/ana65/AnaDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAnalyticsTrustDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AnalyticsAdminDesk />
    </PortalShell>
  );
}
