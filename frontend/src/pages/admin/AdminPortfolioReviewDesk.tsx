// A65 — Portfolio review (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PortfolioAdminDesk } from "../../components/portal/port65/PortDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPortfolioReviewDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PortfolioAdminDesk />
    </PortalShell>
  );
}
