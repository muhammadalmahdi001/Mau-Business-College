// A66 — Placement matches (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PlacementMatchesDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPlacementMatchesDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PlacementMatchesDesk66 />
    </PortalShell>
  );
}
