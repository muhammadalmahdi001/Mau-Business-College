// B6 — Opportunity board (alumni).
import PortalShell from "../../components/portal/PortalShell";
import AlumniOpportunitiesScreen from "../../components/portal/b6alu/AlumniOpportunitiesScreen";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B6AlumniBoardPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <AlumniOpportunitiesScreen />
    </PortalShell>
  );
}
