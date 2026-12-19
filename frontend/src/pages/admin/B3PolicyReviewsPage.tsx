// B3 — Policy reviews (admin).
import PortalShell from "../../components/portal/PortalShell";
import PolicyReviewsScreen from "../../components/portal/b3governance/PolicyReviewsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3PolicyReviewsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PolicyReviewsScreen />
    </PortalShell>
  );
}
